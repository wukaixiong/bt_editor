import { build } from 'vite'
import { resolve } from 'node:path'
import { runElectronScript } from './run-electron-script.mjs'
const outDir = resolve('node_modules/.cache/bt-editor-tests')
await build({
  configFile: false,
  build: {
    ssr: true,
    outDir,
    emptyOutDir: false,
    rollupOptions: {
      input: resolve('tests/documentation-smoke.ts'),
      external: ['electron'],
      output: { entryFileNames: 'documentation-smoke.mjs' }
    }
  }
})
runElectronScript(resolve(outDir, 'documentation-smoke.mjs'), { timeout: 90000 })
