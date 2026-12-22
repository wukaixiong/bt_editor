import { build } from 'vite'
import { resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const outDir = resolve('node_modules/.cache/bt-editor-tests')
await build({
  configFile: false,
  ssr: { noExternal: ['element-plus', 'electron'] },
  resolve: { alias: { '@renderer': resolve('src/renderer/src') } },
  plugins: [
    {
      name: 'test-messages',
      enforce: 'pre',
      resolveId(id) {
        if (id === 'electron') return resolve('tests/electronMock.ts').replaceAll('\\', '/')
        if (id === 'element-plus') return '\0test-messages'
      },
      load(id) {
        if (id === '\0test-messages')
          return 'export const ElMessage = { warning() {} }; export const ElMessageBox = { alert: async () => {} };'
      }
    }
  ],
  build: {
    ssr: true,
    outDir,
    emptyOutDir: false,
    rollupOptions: {
      input: resolve('tests/regression.test.ts'),
      external: ['vue', 'pinia', 'lodash-es'],
      output: { entryFileNames: 'regression.test.mjs' }
    }
  }
})
const result = spawnSync(process.execPath, ['--test', resolve(outDir, 'regression.test.mjs')], {
  stdio: 'inherit'
})
process.exitCode = result.status ?? 1
