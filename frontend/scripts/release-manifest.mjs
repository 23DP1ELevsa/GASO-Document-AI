import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'

const apkName = 'gaso-document-ai.apk'
const appId = 'lv.gaso.documentai.prototype'
const releaseBase = 'https://github.com/23DP1ELevsa/GASO-Document-AI/releases/download/'
// Public certificate fingerprint for the gaso-release-v2.p12 signing key.
const signingCertificate = '5d45f49d86909bf263630d8e23520ffc78a77689731c7ac86018059afe9a9f5c'
const version = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const maxSize = 512 * 1024 * 1024

function validate(manifest) {
  const { versionCode, versionName, apkUrl, sha256, size, changelog } = manifest
  if (
    !Number.isInteger(versionCode) ||
    versionCode < 1 ||
    versionCode > 2_100_000_000 ||
    typeof versionName !== 'string' ||
    versionName.length > 40 ||
    !version.test(versionName) ||
    apkUrl !== `${releaseBase}v${versionName}/${apkName}` ||
    typeof sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(sha256) ||
    !Number.isInteger(size) ||
    size < 1 ||
    size > maxSize ||
    typeof changelog !== 'string' ||
    !changelog.trim() ||
    changelog.length > 12_000
  )
    throw new Error('Invalid update.json')
  return manifest
}

async function readManifest(file) {
  return validate(JSON.parse(await readFile(file, 'utf8')))
}

async function inspect(apk, changelog) {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT
  const tools = process.env.ANDROID_BUILD_TOOLS || (sdk && join(sdk, 'build-tools', '36.0.0'))
  if (!tools) throw new Error('Set ANDROID_HOME or ANDROID_BUILD_TOOLS.')
  const exe = process.platform === 'win32' ? '.exe' : ''
  const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', 'java' + exe) : 'java'
  const run = (binary, args) => execFileSync(binary, args, { encoding: 'utf8' })
  const { size } = await stat(apk)
  if (size < 1 || size > maxSize) throw new Error('APK size is out of bounds.')
  const badging = run(join(tools, 'aapt2' + exe), ['dump', 'badging', apk])
  const [, id, code, name] =
    badging.match(/^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/m) || []
  if (id !== appId || /^application-debuggable\b/m.test(badging)) {
    throw new Error('Expected the non-debuggable GASO Document AI APK.')
  }
  run(join(tools, 'zipalign' + exe), ['-c', '-P', '16', '4', apk])
  const signature = run(java, [
    '-jar',
    join(tools, 'lib', 'apksigner.jar'),
    'verify',
    '--print-certs',
    apk,
  ])
  const digests = [
    ...signature.matchAll(/^Signer #\d+ certificate SHA-256 digest: ([a-f0-9]+)\s*$/gm),
  ]
  if (digests.length !== 1 || digests[0][1] !== signingCertificate) {
    throw new Error('APK must use the GASO Document AI release signing certificate.')
  }
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(apk)) hash.update(chunk)
  return validate({
    versionCode: Number(code),
    versionName: name,
    apkUrl: `${releaseBase}v${name}/${apkName}`,
    sha256: hash.digest('hex'),
    size,
    changelog,
  })
}

async function main([command, ...args]) {
  if (command === 'prepare' && args.length === 3) {
    const [signedApk, dir, changelogFile] = args
    const changelog = (await readFile(changelogFile, 'utf8')).replace(/^\uFEFF/, '').trim()
    const manifest = await inspect(signedApk, changelog)
    await mkdir(dir, { recursive: true })
    const apk = join(dir, apkName)
    if (resolve(signedApk) !== resolve(apk)) await copyFile(signedApk, apk)
    await writeFile(join(dir, 'update.json'), JSON.stringify(manifest, null, 2) + '\n')
    console.log(`Prepared v${manifest.versionName} (versionCode ${manifest.versionCode}).`)
  } else if (command === 'verify' && args.length === 2) {
    const [apk, file] = args
    if (basename(apk) !== apkName || basename(file) !== 'update.json')
      throw new Error('Wrong release filenames.')
    const manifest = await readManifest(file)
    const expected = await inspect(apk, manifest.changelog)
    if (Object.keys(expected).some((field) => expected[field] !== manifest[field])) {
      throw new Error('update.json does not match the signed APK.')
    }
    console.log(`Verified v${manifest.versionName} (versionCode ${manifest.versionCode}).`)
  } else if (command === 'newer' && args.length === 3) {
    const [nextFile, previousFile, previousTag] = args
    const next = await readManifest(nextFile)
    const previous = await readManifest(previousFile)
    if (previousTag !== `v${previous.versionName}` || next.versionCode <= previous.versionCode) {
      throw new Error(
        `The new versionCode must exceed the published versionCode for ${previousTag}.`,
      )
    }
  } else {
    throw new Error(
      'Usage: release-manifest.mjs prepare APK DIR CHANGELOG | verify APK MANIFEST | newer MANIFEST PREVIOUS_MANIFEST PREVIOUS_TAG',
    )
  }
}

try {
  await main(process.argv.slice(2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
