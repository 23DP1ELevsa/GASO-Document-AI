import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const windows = process.platform === 'win32'
const task = process.argv.includes('--production') ? 'assembleRelease' : 'assembleDebug'
const result = spawnSync(
  windows ? 'cmd.exe' : './gradlew',
  windows ? ['/d', '/c', 'gradlew.bat ' + task] : [task],
  {
    cwd: fileURLToPath(new URL('../android/', import.meta.url)),
    stdio: 'inherit',
  },
)
if (result.error) console.error(result.error.message)
process.exit(result.status ?? 1)
