import { spawnSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const production = process.argv.includes('--production')
const config = JSON.parse(
  await readFile(new URL('../capacitor.config.json', import.meta.url), 'utf8'),
)
const run = (binary, ...args) => {
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL(binary, import.meta.url)), ...args],
    {
      cwd: fileURLToPath(new URL('../', import.meta.url)),
      stdio: 'inherit',
    },
  )
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}

run('./prepare-ocr.mjs')
run(
  '../node_modules/vite/bin/vite.js',
  'build',
  '--mode',
  production ? 'android-production' : 'native',
  '--outDir',
  config.webDir,
)
run('../node_modules/@capacitor/cli/bin/capacitor', 'sync', 'android')

if (!production) {
  const output = new URL('../android/app/src/main/assets/capacitor.config.json', import.meta.url)
  config.server = { url: 'http://localhost:5173', cleartext: true }
  config.android.webContentsDebuggingEnabled = true
  config.android.loggingBehavior = 'debug'
  await writeFile(output, JSON.stringify(config, null, 2) + '\n')
}
