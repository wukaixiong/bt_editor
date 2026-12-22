import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'

const require = createRequire(import.meta.url)
const SANDBOX_STARTUP_EXIT_CODES = new Set([0x80000003, 0x80000003 - 0x100000000])

export function runElectronScript(script, options = {}) {
  const timeout = options.timeout ?? 90000
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const result = spawnSync(require('electron'), [script], {
    env,
    stdio: 'inherit',
    windowsHide: true,
    timeout
  })

  if (result.error) console.error(result.error)
  else if (SANDBOX_STARTUP_EXIT_CODES.has(result.status)) {
    console.error(
      'Electron 在运行测试前退出（0x80000003）。请确认当前工作区和 Electron 安装目录没有 Low 完整性标签；该标签会使 Chromium 沙箱无法启动，不能用长期关闭沙箱来掩盖。'
    )
  }
  process.exitCode = result.status ?? 1
}
