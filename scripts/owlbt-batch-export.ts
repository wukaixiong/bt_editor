import fs from 'node:fs'
import { createRequire } from 'node:module'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadWorkspaceConfigs } from '@renderer/infrastructure/configLoader'
import { hydrateBtFileData, parseBtFile } from '@renderer/infrastructure/btFile'
import { createExportTree } from '@renderer/domain/treeExport'
import { validateSavePayload } from '../src/main/ipcValidation'
import { createTraceManifest } from '../src/shared/trace'

export async function exportWorkspace(workspace: string, files: string[]) {
  // The editor reads workspace definitions through IPC. The batch process reads the same files directly.
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      api: {
        readNodeConfig(directory: string, kind: string) {
          const file = kind === 'property-types' ? 'property_types.json' : `${kind}.json`
          return fs.promises.readFile(join(directory, 'node_config', file), 'utf8')
        }
      }
    }
  })

  try {
    const configs = await loadWorkspaceConfigs(workspace)
    const require = createRequire(pathToFileURL(join(workspace, 'export.js')))
    const { onTreeSave } = require('./export.js')
    for (const file of files) {
      const path = join(workspace, file)
      try {
        const content = fs.readFileSync(path, 'utf8')
        const tree = createExportTree(hydrateBtFileData(parseBtFile(content), configs))
        validateSavePayload(content, tree)
        if (!tree) throw new Error('缺少可导出的根节点')
        const result = await onTreeSave({
          tree,
          path,
          project: basename(workspace),
          projectPath: workspace,
          fs,
          trace: await createTraceManifest(basename(path), tree)
        })
        if (result === false || typeof result === 'string') throw new Error(String(result))
        fs.accessSync(path.replace(/\.bt$/, '.erl'))
      } catch (error) {
        throw new Error(`${file} Erlang 导出失败`, { cause: error })
      }
    }
  } finally {
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow)
    else Reflect.deleteProperty(globalThis, 'window')
  }
}
