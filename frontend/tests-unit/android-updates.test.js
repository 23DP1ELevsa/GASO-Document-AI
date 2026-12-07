import assert from 'node:assert/strict'
import test from 'node:test'
import { automaticInterval, createUpdateChecker } from '../src/features/updates/checker.js'

const release = { versionCode: 3, versionName: '0.1.2' }
const installed = { versionCode: 2, versionName: '0.1.1' }

test('only an Android versionCode above the installed version is offered', async () => {
  for (const manifest of [undefined, { versionCode: 1 }, { versionCode: 2 }, release]) {
    const checker = createUpdateChecker({ loadLatest: async () => ({ manifest }) })
    checker.setInstalled(installed)
    const expected = manifest === release ? 'available' : 'current'
    assert.equal((await checker.check()).status, expected)
    assert.deepEqual(checker.state.available, manifest === release ? release : null)
  }
})

test('startup and resume share an in-flight check and persist the six-hour interval', async () => {
  let time = 10
  let requests = 0
  const cached = new Map()
  const storage = {
    getItem: (key) => cached.get(key) ?? null,
    setItem: (key, value) => cached.set(key, value),
  }
  const options = {
    storage,
    now: () => time,
    loadLatest: async () => {
      requests++
      return { manifest: release }
    },
  }
  const first = createUpdateChecker(options)
  first.setInstalled(installed)
  const starting = first.check()
  assert.equal(first.check(), starting)
  assert.equal(first.check({ manual: true }), starting)
  assert.equal(first.state.checking, true)
  await starting
  assert.equal(requests, 1)

  const restarted = createUpdateChecker(options)
  restarted.setInstalled(installed)
  time += automaticInterval - 1
  await restarted.check()
  assert.equal(requests, 1)
  time += 1
  await restarted.check()
  assert.equal(requests, 2)
  await restarted.check({ manual: true })
  assert.equal(requests, 3)
})

test('offline, API and manifest errors allow a manual retry and retain a known release', async () => {
  let response = { manifest: release }
  const checker = createUpdateChecker({
    loadLatest: async () => {
      if (response instanceof Error) throw response
      return response
    },
  })
  checker.setInstalled(installed)
  await checker.check()
  for (const message of ['offline', 'timeout', 'GitHub unavailable', 'invalid manifest']) {
    response = new Error(message)
    assert.equal((await checker.check({ manual: true })).status, 'failed')
    assert.deepEqual(checker.state.available, release)
    assert.equal(checker.state.checking, false)
  }
  response = {}
  assert.equal((await checker.check({ manual: true })).status, 'current')
  assert.equal(checker.state.available, null)
})

test('deferral survives a reload and the installed update clears the cached offer', async () => {
  let cache
  const options = {
    storage: { getItem: () => cache, setItem: (_, value) => (cache = value) },
    loadLatest: async () => ({ manifest: release }),
  }
  const first = createUpdateChecker(options)
  first.setInstalled(installed)
  await first.check()
  first.defer(release.versionCode)

  const second = createUpdateChecker(options)
  assert.equal(second.state.deferredVersion, release.versionCode)
  assert.deepEqual(second.state.available, release)
  second.setInstalled(release)
  assert.equal(second.state.available, null)
  assert.equal(second.state.lastResult.status, 'current')
})
