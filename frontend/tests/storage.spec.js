import { cloudMode, deviceMode, showCopies } from '../test-support/storageUi.js'
import { allowEmployee, expect, test } from '../test-support/authFixture.js'
import { createHash } from 'node:crypto'
import { emptyValues } from '../src/features/documents/catalog.js'
import { confirmDocument } from '../src/features/documents/model.js'
import { readPdf } from '../test-support/readPdf.js'
import { editField, image, records } from '../test-support/uxFixtures.js'

test.use({ serviceWorkers: 'block' })

const settings = '/#/settings'
const sessionPath = '/sessions/storage-session'
const collectionPath = '/collections/storage-set'
const documents = '/#/documents'
const savedDocument = '/#/document/storage-doc?draft=storage-session'
const collectionDocument = '/#/document/storage-set:storage-doc?collection=storage-set'

async function fixture(page, draftTitle) {
  const files = await Promise.all([image(0), image(1)])
  const now = Date.now()
  const pages = files.map((file, i) => ({
    id: 'storage-page-' + i,
    name: file.name,
    mime: file.mimeType,
    size: file.buffer.length,
    width: 600 + i * 100,
    height: 800,
  }))
  const draft = {
    id: 'storage-session',
    status: 'draft',
    schemaVersion: 2,
    createdAt: now,
    updatedAt: now,
    revision: 4,
    pageIds: pages.map((page) => page.id),
    workflow: {},
  }
  draft.documents = confirmDocument(
    {
      ...draft,
      pages,
      documents: [
        {
          id: 'storage-doc',
          sessionId: draft.id,
          pageIds: draft.pageIds,
          values: { ...emptyValues(), document_title: 'Sintētisks arhīva dokuments' },
          createdAt: now,
          updatedAt: now,
          confirmation: null,
          customFields: [],
        },
      ],
    },
    'storage-doc',
  ).documents
  const collection = {
    id: 'storage-set',
    name: 'Sintētisks arhīva komplekts',
    schemaVersion: 1,
    revision: 2,
    createdAt: now,
    updatedAt: now,
    documentIds: ['storage-set:storage-doc'],
  }
  await page.goto('/icon.svg')
  await page.evaluate(
    ({ draft, pages, collection, files, draftTitle }) =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open('gaso-document-ai:account:000000000000000000000001', 2)
        request.onupgradeneeded = () => {
          const db = request.result
          for (const name of ['drafts', 'pages', 'images', 'collections', 'savedDocuments'])
            db.createObjectStore(name, { keyPath: 'id' })
        }
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction([...db.objectStoreNames], 'readwrite')
          const withThumb = pages.map((page, i) => {
            const blob = new Blob([Uint8Array.from(atob(files[i]), (c) => c.charCodeAt(0))], {
              type: page.mime,
            })
            const imageRecordId = page.id + ':saved:original'
            tx.objectStore('images').add({ id: imageRecordId, blob })
            tx.objectStore('images').add({ id: page.id, reference: imageRecordId })
            const result = { ...page, thumbnail: blob }
            tx.objectStore('pages').add(result)
            return { ...result, imageRecordId }
          })
          const documents = draftTitle
            ? draft.documents.map((doc) => ({
                ...doc,
                values: { ...doc.values, document_title: draftTitle },
              }))
            : draft.documents
          tx.objectStore('drafts').add({ ...draft, documents, cover: withThumb[0].thumbnail })
          tx.objectStore('collections').add(collection)
          tx.objectStore('savedDocuments').add({
            ...draft.documents[0],
            id: collection.documentIds[0],
            originalDocumentId: draft.documents[0].id,
            savedAt: draft.updatedAt,
            confirmed: true,
            pages: withThumb,
          })
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onabort = () => reject(tx.error)
        }
      }),
    {
      draft,
      pages,
      collection,
      draftTitle,
      files: files.map((file) => file.buffer.toString('base64')),
    },
  )
  return files
}

async function mockStorage(
  context,
  files,
  { dropFirstCommit = false, beforeUpload, beforeCommit } = {},
) {
  const originals = new Map(
    files.map((file, i) => {
      const sha256 = createHash('sha256').update(file.buffer).digest('hex')
      return [
        sha256,
        {
          file,
          descriptor: {
            sha256,
            size: file.buffer.length,
            mime: file.mimeType,
            width: 600 + i * 100,
            height: 800,
          },
        },
      ]
    }),
  )
  const roots = new Map()
  const assets = new Map()
  const calls = { uploads: 0, commits: 0, downloads: 0, checks: 0, offline: false }
  await context.route('**/api/storage/v1/**', async (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname.slice('/api/storage/v1'.length)
    const method = route.request().method()
    const ok = (json) => route.fulfill({ json })
    const err = (status, code) => route.fulfill({ status, json: { error: { code } } })
    if (calls.offline) return err(503, 'storage_unavailable')
    if (path === '/status') return ok({ status: 'connected', driver: 'mongodb' })
    if (path === '/assets/check') {
      calls.checks++
      const { hashes } = route.request().postDataJSON()
      return ok({ assets: hashes.map((hash) => assets.get(hash)).filter(Boolean), invalid: [] })
    }
    const hash = path.split('/').at(-1)
    if (path.startsWith('/assets/')) {
      if (method === 'POST') {
        const { file, descriptor } = originals.get(hash)
        expect(route.request().headers()['content-type']).toMatch(/^multipart\/form-data/)
        expect(route.request().postDataBuffer().includes(file.buffer)).toBe(true)
        calls.uploads++
        await beforeUpload?.(hash)
        assets.set(hash, descriptor)
      }
      return assets.has(hash) ? ok(assets.get(hash)) : err(404, 'image_missing')
    }
    if (path.startsWith('/images/')) {
      const { file } = originals.get(hash)
      calls.downloads++
      return route.fulfill({
        body: file.buffer,
        contentType: file.mimeType,
        headers: { 'X-Content-SHA256': hash },
      })
    }
    if (['/sessions', '/collections'].includes(path))
      return ok({
        items: [...roots]
          .filter(([key]) => key.startsWith(path + '/'))
          .map(([, { payload, ...head }]) => head),
        next: null,
      })
    const previous = roots.get(path)
    if (method === 'GET') return previous ? ok(previous) : err(404, 'not_found')
    const { expectedRevision, mutationId, payload } = route.request().postDataJSON()
    await beforeCommit?.(path)
    if (expectedRevision !== (previous?.revision || 0)) return err(409, 'revision_conflict')
    const hydrate = (pages) => {
      for (const page of pages)
        for (const key of ['original', 'processed', 'thumbnail']) {
          if (!page[key]) continue
          expect(assets.get(page[key].sha256)?.size).toBe(page[key].size)
          page[key] = assets.get(page[key].sha256)
        }
    }
    if (payload?.pages) hydrate(payload.pages)
    if (path === collectionPath && payload) payload.documents.forEach((doc) => hydrate(doc.pages))
    const value = {
      id: path.split('/').at(-1),
      revision: expectedRevision + 1,
      deleted: method === 'DELETE',
      mutationId,
      updatedAt: Date.now(),
      payload,
    }
    roots.set(path, value)
    calls.commits++
    if (dropFirstCommit && path === sessionPath) {
      dropFirstCommit = false
      return route.abort('connectionreset')
    }
    return ok(value)
  })
  return { roots, calls }
}

async function ensureSynced(page, count) {
  await expect
    .poll(
      async () =>
        (await records(page, 'storageSync')).filter((row) => row.status === 'synced').length,
    )
    .toBe(count)
}

test('PDF generation syncs before download and survives reload and cloud restore', async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  const files = await fixture(page)
  const storage = await mockStorage(context, files)
  page.on('dialog', (dialog) => dialog.accept())
  await page.goto(settings)
  await cloudMode(page).click()
  await showCopies(page)
  await page.getByRole('button', { name: 'Sinhronizēt esošos dokumentus' }).click()
  await ensureSynced(page, 2)

  await page.goto(documents)
  const card = page.getByTestId('document-card')
  await page.getByRole('button', { name: 'Iesāktie', exact: true }).click()
  await expect(card).toHaveCount(1)
  await page.getByRole('button', { name: 'PDF', exact: true }).click()
  await expect(page.getByText('Nav atbilstošu dokumentu')).toBeVisible()
  await page.getByRole('button', { name: 'Visi', exact: true }).click()
  await card.getByRole('button', { name: /Apskatīt dokumentu/ }).click()
  await page.getByRole('button', { name: 'Izveidot PDF', exact: true }).click()
  await expect
    .poll(() => storage.roots.get(sessionPath).payload.metadata.pdfGenerations?.[0])
    .toMatchObject({ documentId: 'storage-doc', signature: expect.any(String) })
  expect(storage.roots.get(sessionPath).payload.metadata.workflow.exports).toBeUndefined()
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Lejupielādēt PDF' }).click()
  const saved = await download
  await expect
    .poll(() => storage.roots.get(sessionPath).payload.metadata.workflow.exports?.[0])
    .toMatchObject({ documentId: 'storage-doc', filename: saved.suggestedFilename() })
  await page.getByRole('button', { name: 'Aizvērt PDF' }).click()
  await page.goBack()
  await page.getByRole('button', { name: 'PDF', exact: true }).click()
  await expect(card).toContainText('PDF sagatavots')
  await page.reload()
  await page.getByRole('button', { name: 'PDF', exact: true }).click()
  await expect(card).toHaveCount(1)
  await page.getByRole('button', { name: 'Iesāktie', exact: true }).click()
  await expect(page.getByText('Nav atbilstošu dokumentu')).toBeVisible()

  await page.goto('/#/collections?collection=storage-set')
  await page.getByRole('button', { name: 'Izveidot komplekta PDF' }).click()
  await expect
    .poll(() => storage.roots.get(collectionPath).payload.metadata.pdfGenerations?.[0])
    .toMatchObject({ documentId: 'storage-set:storage-doc', signature: expect.any(String) })
  expect(storage.roots.get(collectionPath).payload.metadata.pdfExports).toBeUndefined()
  expect(storage.calls.uploads).toBe(2)

  const fresh = await browser.newContext({ baseURL, serviceWorkers: 'block' })
  try {
    await allowEmployee(fresh)
    const restoredStorage = await mockStorage(fresh, files)
    for (const [path, data] of storage.roots) restoredStorage.roots.set(path, data)
    // Restore only the collection to exercise the independently stored snapshot.
    restoredStorage.roots.delete(sessionPath)
    const restored = await fresh.newPage()
    await restored.goto(settings)
    await showCopies(restored)
    await restored.getByRole('button', { name: 'Atjaunot sinhronizētos dokumentus' }).click()
    await expect(restored.getByText('Dokumenti atjaunoti.')).toBeVisible()
    await restored.goto(documents)
    await restored.getByRole('button', { name: 'PDF', exact: true }).click()
    const restoredCard = restored.getByTestId('document-card')
    await expect(restoredCard).toContainText('PDF sagatavots')
    await restoredCard.getByRole('button', { name: /Apskatīt dokumentu/ }).click()
    await expect(restored).toHaveURL((url) => url.hash === collectionDocument.slice(1))
  } finally {
    await fresh.close()
  }
})

test('a server revision conflict leaves the local PDF export visible', async ({
  page,
  context,
}) => {
  const files = await fixture(page)
  const storage = await mockStorage(context, files)
  page.on('dialog', (dialog) => dialog.accept())
  await page.goto(settings)
  await cloudMode(page).click()
  await showCopies(page)
  await page.getByRole('button', { name: 'Sinhronizēt esošos dokumentus' }).click()
  await ensureSynced(page, 2)

  storage.roots.get(sessionPath).revision++
  await page.goto(savedDocument)
  await page.getByRole('button', { name: 'Izveidot PDF', exact: true }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Lejupielādēt PDF' }).click()
  const saved = await download
  await expect
    .poll(
      async () =>
        (await records(page, 'storageSync')).find((row) => row.id === sessionPath.slice(1))?.status,
    )
    .toBe('conflict')
  expect((await records(page, 'drafts'))[0].workflow.exports).toEqual([
    expect.objectContaining({ documentId: 'storage-doc', filename: saved.suggestedFilename() }),
  ])
  await page.getByRole('button', { name: 'Aizvērt PDF' }).click()
  await page.goto(documents)
  await page.getByRole('button', { name: 'PDF', exact: true }).click()
  await expect(page.getByTestId('document-card')).toContainText('PDF sagatavots')
})

async function mockAndroidPdf(page) {
  await page.addInitScript(() => {
    window.CapacitorCustomPlatform = { name: 'android' }
    window.Capacitor = {
      PluginHeaders: [
        {
          name: 'PdfFiles',
          methods: ['stage', 'save', 'discard', 'getSaveResult', 'ackSaveResult'].map((name) => ({
            name,
            rtype: 'promise',
          })),
        },
      ],
      async nativePromise(plugin, method, { id } = {}) {
        if (plugin !== 'PdfFiles') return {}
        const key = 'test:receipt:' + id
        if (method === 'getSaveResult') return JSON.parse(sessionStorage.getItem(key) || '{}')
        if (method === 'ackSaveResult') sessionStorage.removeItem(key)
        if (method !== 'save') return {}
        const mode = sessionStorage.getItem('test:android-save')
        const outcome = mode
          ? { status: 'saved', name: 'No Android dokumentiem.pdf', downloadedAt: Date.now() }
          : { status: 'cancelled' }
        sessionStorage.setItem(key, JSON.stringify(outcome))
        if (mode === 'restart') {
          sessionStorage.setItem('test:receipt-id', id)
          return new Promise(() => {})
        }
        return outcome
      },
    }
  })
}

for (const changed of [false, true]) {
  test(`recovery of an Android save after a WebView restart ${changed ? 'rejects changed source content' : 'merges into the newer draft revision'}`, async ({
    page,
  }) => {
    await fixture(page)
    await mockAndroidPdf(page)
    await page.goto(savedDocument)
    await page.evaluate(() => sessionStorage.setItem('test:android-save', 'restart'))
    await page.getByRole('button', { name: 'Izveidot PDF', exact: true }).click()
    await page.getByRole('button', { name: 'Saglabāt PDF', exact: true }).click()
    await expect
      .poll(() => page.evaluate(() => sessionStorage.getItem('test:receipt-id')))
      .toBeTruthy()
    await page.evaluate(
      (changed) =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open('gaso-document-ai:account:000000000000000000000001')
          open.onerror = () => reject(open.error)
          open.onsuccess = () => {
            const db = open.result
            const tx = db.transaction('drafts', 'readwrite')
            const drafts = tx.objectStore('drafts')
            drafts.get('storage-session').onsuccess = ({ target }) => {
              const draft = target.result
              draft.revision++
              draft.workflow.step = 3
              if (changed) draft.documents[0].values.document_title = 'Labots pēc PDF izveides'
              drafts.put(draft)
            }
            tx.oncomplete = () => {
              db.close()
              resolve()
            }
            tx.onabort = () => reject(tx.error)
          }
        }),
      changed,
    )
    await page.reload()
    await expect
      .poll(() =>
        page.evaluate(() =>
          Boolean(
            sessionStorage.getItem('test:receipt:' + sessionStorage.getItem('test:receipt-id')),
          ),
        ),
      )
      .toBe(false)
    const [stored] = await records(page, 'drafts')
    expect(stored.workflow.step).toBe(3)
    expect(stored.revision).toBe(changed ? 6 : 7)
    if (changed) expect(stored.workflow.exports).toBeUndefined()
    else
      expect(stored.workflow.exports).toEqual([
        expect.objectContaining({
          documentId: 'storage-doc',
          filename: 'No Android dokumentiem.pdf',
        }),
      ])
    await page.goto(documents)
    await page.getByRole('button', { name: 'PDF', exact: true }).click()
    await expect(page.getByTestId('document-card')).toHaveCount(changed ? 0 : 1)
    await page.reload()
    await page.getByRole('button', { name: 'PDF', exact: true }).click()
    await expect(page.getByTestId('document-card')).toHaveCount(changed ? 0 : 1)
    expect((await records(page, 'drafts'))[0].revision).toBe(stored.revision)
  })
}

test('Android PDF is ready without a save and stays ready after cancelling the picker', async ({
  page,
}) => {
  await fixture(page)
  await mockAndroidPdf(page)
  const openActions = async () => {
    await page.goto(savedDocument)
    await page.getByRole('button', { name: 'Izveidot PDF', exact: true }).click()
    const save = page.getByRole('button', { name: 'Saglabāt PDF', exact: true })
    await expect(save).toBeVisible()
    return save
  }
  await openActions()
  expect((await records(page, 'drafts'))[0].pdfGenerations).toHaveLength(1)
  expect((await records(page, 'drafts'))[0].workflow.exports).toBeUndefined()
  await page.reload()
  await page.goto(documents)
  await page.getByRole('button', { name: 'PDF', exact: true }).click()
  await expect(page.getByTestId('document-card')).toContainText('PDF sagatavots')

  await (await openActions()).click()
  await expect(page.getByRole('dialog').getByText('Darbība atcelta.')).toBeVisible()
  expect((await records(page, 'drafts'))[0].workflow.exports).toBeUndefined()
  await page.getByRole('button', { name: 'Aizvērt PDF' }).click()
  await page.goto(documents)
  await page.getByRole('button', { name: 'PDF', exact: true }).click()
  await expect(page.getByTestId('document-card')).toHaveCount(1)

  await page.evaluate(() => sessionStorage.setItem('test:android-save', 'saved'))
  await (await openActions()).click()
  await expect
    .poll(async () => (await records(page, 'drafts'))[0].workflow.exports?.[0]?.filename)
    .toBe('No Android dokumentiem.pdf')
})

test('generating a PDF for an older collection snapshot leaves the current draft in Iesāktie', async ({
  page,
}) => {
  await fixture(page, 'Jaunāka melnraksta versija')
  await page.goto(collectionDocument)
  await page.getByRole('button', { name: 'Izveidot PDF', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Lejupielādēt PDF' })).toBeVisible()
  expect((await records(page, 'collections'))[0].pdfGenerations).toHaveLength(1)
  await page.getByRole('button', { name: 'Aizvērt PDF' }).click()
  await page.goto(documents)
  await page.getByRole('button', { name: 'Iesāktie', exact: true }).click()
  await expect(page.getByTestId('document-card')).toContainText('Jaunāka melnraksta versija')
  await page.getByRole('button', { name: 'PDF', exact: true }).click()
  await expect(page.getByText('Nav atbilstošu dokumentu')).toBeVisible()
})

test('v2 migration retries a lost commit, preserves originals and restores PDF images', async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  const files = await fixture(page)
  const storage = await mockStorage(context, files, { dropFirstCommit: true })
  page.on('dialog', (dialog) => dialog.accept())
  await page.goto(settings)
  await expect(deviceMode(page)).toHaveAttribute('aria-pressed', 'true')
  const download = page.waitForEvent('download')
  await showCopies(page)
  await page.getByRole('button', { name: 'Lejupielādēt rezerves kopiju' }).click()
  expect((await download).suggestedFilename()).toMatch(/\.gaso-backup$/)
  expect(storage.calls.commits).toBe(0)
  await cloudMode(page).click()
  await showCopies(page)
  await page.getByRole('button', { name: 'Sinhronizēt esošos dokumentus' }).click()
  await expect(page.locator('.storage-status')).toContainText('Neizdevās sinhronizēt dokumentus')
  await page.reload()
  await ensureSynced(page, 2)
  expect(storage.calls.uploads).toBe(2)
  expect(storage.calls.commits).toBe(2)
  expect((await records(page, 'drafts'))[0].revision).toBe(4)
  expect(storage.roots.get(sessionPath).payload.documents[0].confirmation).toBeTruthy()

  // Share the same fixture transport with a clean browser profile.
  const fresh = await browser.newContext({
    baseURL,
    serviceWorkers: 'block',
  })
  await allowEmployee(fresh)
  await fresh.route('**/api/storage/v1/**', (route) =>
    route.fulfill({
      json: { status: 'connected', driver: 'mongodb' },
    }),
  )
  await fresh.route('**/api/storage/v1/{sessions,collections}*', (route) => {
    const kind = new URL(route.request().url()).pathname.split('/').at(-1)
    const item = storage.roots.get(kind === 'sessions' ? sessionPath : collectionPath)
    return route.fulfill({ json: { items: [item], next: null } })
  })
  for (const [path, data] of storage.roots)
    await fresh.route('**/api/storage/v1' + path, (route) => route.fulfill({ json: data }))
  await fresh.route('**/api/storage/v1/images/*', (route) => {
    const hash = route.request().url().split('/').at(-1)
    const file = files.find(
      (file) => createHash('sha256').update(file.buffer).digest('hex') === hash,
    )
    storage.calls.downloads++
    return route.fulfill({
      body: file.buffer,
      contentType: file.mimeType,
      headers: { 'X-Content-SHA256': hash },
    })
  })
  try {
    const restored = await fresh.newPage()
    await restored.goto(settings)
    await showCopies(restored)
    await restored.getByRole('button', { name: 'Atjaunot sinhronizētos dokumentus' }).click()
    await expect(restored.getByText('Dokumenti atjaunoti.')).toBeVisible()
    expect(storage.calls.downloads).toBe(2)
    await restored.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const request = indexedDB.open('gaso-document-ai:account:000000000000000000000001')
          request.onerror = () => reject(request.error)
          request.onsuccess = () => {
            const db = request.result
            const tx = db.transaction('images', 'readwrite')
            const images = tx.objectStore('images')
            images.get('storage-page-0').onsuccess = ({ target }) => {
              const { blob, ...record } = target.result
              images.put(record)
            }
            tx.oncomplete = () => {
              db.close()
              resolve()
            }
            tx.onabort = () => reject(tx.error)
          }
        }),
    )
    const beforeFallback = storage.calls.downloads
    await restored.goto(savedDocument)
    await restored.getByRole('button', { name: 'Izveidot PDF', exact: true }).click()
    await expect(restored.getByRole('link', { name: 'Lejupielādēt PDF' })).toBeVisible()
    expect(storage.calls.downloads).toBe(beforeFallback + 1)

    await restored.getByRole('button', { name: 'Aizvērt PDF' }).click()
    await restored.getByRole('link', { name: 'Sintētisks arhīva komplekts' }).click()
    await expect(
      restored.getByRole('heading', { name: 'Sintētisks arhīva komplekts' }),
    ).toBeVisible()
    const requests = storage.calls.downloads
    // The HTTP mock can now fail while the restored images remain available in IndexedDB.
    await fresh.route('**/api/storage/v1/**', (route) => route.abort())
    await restored.getByRole('button', { name: 'Izveidot komplekta PDF' }).click()
    const link = restored.getByRole('link', { name: 'Lejupielādēt PDF' })
    const bytes = await link.evaluate(async (el) =>
      Array.from(new Uint8Array(await (await fetch(el.href)).arrayBuffer())),
    )
    const pdf = await readPdf(bytes)
    expect(pdf.pageCount).toBe(3)
    expect(pdf.pages[0].text).toContain('Sintētisks arhīva dokuments')
    expect(pdf.pages.slice(1).map((item) => item.images[0].width)).toEqual([600, 700])
    expect(storage.calls.downloads).toBe(requests)
  } finally {
    await fresh.close()
  }
})

test('storage outage leaves the local data intact and remote revisions require a choice', async ({
  page,
  context,
}) => {
  const files = await fixture(page)
  const storage = await mockStorage(context, files)
  page.on('dialog', (dialog) => dialog.accept())
  storage.calls.offline = true
  await page.goto(settings)
  await cloudMode(page).click()
  await showCopies(page)
  await page.getByRole('button', { name: 'Sinhronizēt esošos dokumentus' }).click()
  await expect(page.locator('.storage-status')).toContainText('Neizdevās sinhronizēt dokumentus')
  expect((await records(page, 'images')).length).toBe(4)
  const draftsBefore = await records(page, 'drafts')
  const imagesBefore = (await records(page, 'images')).map(({ id }) => id)
  await deviceMode(page).click()
  await expect(deviceMode(page)).toHaveAttribute('aria-pressed', 'true')
  await cloudMode(page).click()
  await expect(cloudMode(page)).toHaveAttribute('aria-pressed', 'true')
  expect(await records(page, 'drafts')).toEqual(draftsBefore)
  expect((await records(page, 'images')).map(({ id }) => id)).toEqual(imagesBefore)
  storage.calls.offline = false
  await page.getByRole('button', { name: 'Sinhronizēt tagad' }).click()
  await ensureSynced(page, 2)

  const current = storage.roots.get(collectionPath)
  current.revision++
  current.mutationId = 'remote-collection-edit'
  current.payload.metadata.name = 'Serverī pārdēvēts komplekts'
  await showCopies(page)
  await page.getByRole('button', { name: 'Atjaunot sinhronizētos dokumentus' }).click()
  await expect(page.getByRole('heading', { name: 'Atšķirīgas dokumentu versijas' })).toBeVisible()
  expect((await records(page, 'collections'))[0].name).toBe('Sintētisks arhīva komplekts')
  await page.getByRole('button', { name: 'Ielādēt sinhronizēto versiju' }).click()
  await expect(page.getByRole('heading', { name: 'Atšķirīgas dokumentu versijas' })).toHaveCount(0)
  expect((await records(page, 'collections'))[0].name).toBe('Serverī pārdēvēts komplekts')
  expect(storage.calls.commits).toBe(2)
  expect(storage.calls.downloads).toBe(0)
})

test('pause persists through reload and resume only sends missing images', async ({
  page,
  context,
}) => {
  const files = await fixture(page)
  let releaseUpload
  const gate = new Promise((resolve) => {
    releaseUpload = resolve
  })
  const hash = createHash('sha256').update(files[0].buffer).digest('hex')
  const storage = await mockStorage(context, files, {
    beforeUpload: (candidate) => (candidate === hash ? gate : undefined),
  })
  page.on('dialog', (dialog) => dialog.accept())
  await page.goto(settings)
  await cloudMode(page).click()
  await showCopies(page)
  await page.getByRole('button', { name: 'Sinhronizēt esošos dokumentus' }).click()
  try {
    await expect(page.getByRole('progressbar', { name: 'Sinhronizācijas progress' })).toBeVisible()
    await expect.poll(() => storage.calls.uploads).toBeGreaterThan(0)
    await page.getByRole('button', { name: 'Apturēt sinhronizāciju' }).click()
    await expect(page.getByRole('button', { name: 'Turpināt sinhronizāciju' })).toBeEnabled()
    await page.reload()
    await expect(page.getByRole('button', { name: 'Turpināt sinhronizāciju' })).toBeEnabled()
    expect((await records(page, 'storageSync')).every((row) => row.status === 'pending')).toBe(true)
    expect(storage.calls.commits).toBe(0)
  } finally {
    releaseUpload()
  }
  // The first request may finish on the server after the browser aborted it.
  await page.getByRole('button', { name: 'Turpināt sinhronizāciju' }).click()
  await ensureSynced(page, 2)
  expect(storage.calls.uploads).toBe(2)
  await expect(page.locator('.storage-status')).toContainText('Sinhronizācija pabeigta.')
})

test('an edit during a commit remains queued and uses the acknowledged revision', async ({
  page,
  context,
}) => {
  const files = await fixture(page)
  let releaseCommit
  let signalCommit
  const gate = new Promise((resolve) => {
    releaseCommit = resolve
  })
  const started = new Promise((resolve) => {
    signalCommit = resolve
  })
  const storage = await mockStorage(context, files, {
    beforeCommit(path) {
      if (path !== sessionPath) return
      signalCommit()
      return gate
    },
  })
  page.on('dialog', (dialog) => dialog.accept())
  await page.goto(settings)
  await cloudMode(page).click()
  await showCopies(page)
  await page.getByRole('button', { name: 'Sinhronizēt esošos dokumentus' }).click()
  try {
    await started
    await page.goto('/#/document/storage-doc?draft=storage-session')
    await page.getByRole('button', { name: 'Rediģēt', exact: true }).click()
    await editField(page, 'Dokumenta nosaukums', 'Labots sinhronizācijas laikā')
    await page.getByRole('button', { name: 'Saglabāt melnrakstu' }).click()
    await expect
      .poll(async () => (await records(page, 'drafts'))[0].documents[0].values.document_title)
      .toBe('Labots sinhronizācijas laikā')
  } finally {
    releaseCommit()
  }
  await page.goto(settings)
  await ensureSynced(page, 2)
  expect(storage.roots.get(sessionPath).revision).toBe(2)
  expect(storage.roots.get(sessionPath).payload.documents[0].values.document_title).toBe(
    'Labots sinhronizācijas laikā',
  )
  expect(
    storage.roots.get(collectionPath).payload.documents[0].metadata.values.document_title,
  ).toBe('Sintētisks arhīva dokuments')
  expect(storage.calls.uploads).toBe(2)
})
