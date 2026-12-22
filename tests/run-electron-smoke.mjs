import { runElectronScript } from './run-electron-script.mjs'

runElectronScript('tests/electron-smoke.mjs', { timeout: 40000 })
