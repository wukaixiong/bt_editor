import { build } from 'vite'
import { resolve } from 'node:path'
import { runElectronScript } from './run-electron-script.mjs'
const outDir = resolve('node_modules/.cache/bt-editor-tests')
await build({
  configFile: false,
  resolve: { alias: { '@renderer': resolve('src/renderer/src') } },
  build: {
    ssr: true,
    outDir,
    emptyOutDir: false,
    rollupOptions: {
      input: resolve('tests/trace-smoke.ts'),
      external: ['electron'],
      output: { entryFileNames: 'trace-smoke.mjs' }
    }
  }
})
runElectronScript(resolve(outDir, 'trace-smoke.mjs'), { timeout: 90000 })
