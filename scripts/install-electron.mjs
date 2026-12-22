import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { version } = require('electron/package.json')
const env = { ...process.env }

// pnpm 新版本不再自动传递 .npmrc 中的自定义镜像配置。
env.ELECTRON_MIRROR ||= 'https://npmmirror.com/mirrors/electron/'
env.DEBUG = [env.DEBUG, '@electron/get*'].filter(Boolean).join(',')

console.log(`Installing Electron ${version} (mirror: ${env.ELECTRON_MIRROR})`)
const result = spawnSync(process.execPath, [require.resolve('electron/install.js')], {
  env,
  stdio: 'inherit'
})

if (result.error) {
  console.error(result.error)
}
process.exit(result.status ?? 1)
