import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { basename, dirname, join } from 'node:path'
import type { ExportTreeNode } from '../../shared/bt'
import type { BtFileResult, BtFileSaveResult } from '../../shared/ipc'
import { atomicWriteFile } from '../atomicWrite'
import { validateSavePayload } from '../ipcValidation'
import { createTraceManifest, type TraceManifest } from '../../shared/trace'

const nodeRequire = createRequire(import.meta.url)

export async function readBtFile(filePath: string): Promise<BtFileResult> {
  const original = await fs.promises.readFile(filePath)
  let content = original.toString('utf8').replace(/^\uFEFF/, '')
  const tree = JSON.parse(content)
  // 只对旧的嵌套树调用工程转换器；新版和损坏的新版文件交给正常解析流程。
  if (
    tree &&
    typeof tree === 'object' &&
    !Array.isArray(tree) &&
    !('nodes' in tree) &&
    !('edges' in tree) &&
    typeof tree.type === 'string'
  ) {
    const projectPath = dirname(filePath)
    const scriptPath = join(projectPath, 'import.js')
    try {
      const stat = await fs.promises.lstat(scriptPath)
      if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('import.js 必须是普通文件')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new Error('旧版 BT 需要在工程目录提供 import.js 转换脚本')
      }
      throw error
    }
    const resolved = nodeRequire.resolve(scriptPath)
    delete nodeRequire.cache[resolved]
    const importer = nodeRequire(resolved) as {
      onTreeLoad?: (context: { tree: unknown; path: string; projectPath: string }) => unknown
    }
    if (typeof importer.onTreeLoad !== 'function') throw new Error('import.js 缺少 onTreeLoad 函数')
    const converted = await importer.onTreeLoad({ tree, path: filePath, projectPath })
    const result = JSON.stringify(converted)
    validateSavePayload(result, undefined)
    content = result
  }
  // 打开流程不写入文件；转换结果在用户主动保存时才落盘。
  return {
    filePath,
    workSpace: dirname(filePath),
    content,
    contentHash: hashContent(original)
  }
}

export async function saveBtFile(
  filePath: string,
  content: string,
  tree: ExportTreeNode | undefined,
  expectedHash?: string
): Promise<BtFileSaveResult> {
  if (expectedHash !== undefined) {
    let currentHash: string
    try {
      currentHash = hashContent(await fs.promises.readFile(filePath))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new Error(externalModificationMessage)
      }
      throw error
    }
    if (currentHash !== expectedHash) throw new Error(externalModificationMessage)
  }
  await atomicWriteFile(filePath, content)
  let exportError: string | undefined
  try {
    if (tree) await runProjectExport(filePath, tree)
  } catch (error) {
    exportError = error instanceof Error ? error.message : String(error)
  }
  return {
    filePath,
    workSpace: dirname(filePath),
    contentHash: hashContent(Buffer.from(content, 'utf8')),
    exportError
  }
}

const externalModificationMessage =
  'BT_FILE_CONFLICT:行为树文件已被外部修改或删除，保存已取消以避免覆盖。'

function hashContent(content: Buffer) {
  return createHash('sha256').update(content).digest('hex')
}

async function runProjectExport(filePath: string, tree: ExportTreeNode) {
  const projectPath = dirname(filePath)
  const scriptPath = join(projectPath, 'export.js')
  try {
    await fs.promises.access(scriptPath)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw error
  }
  const resolved = nodeRequire.resolve(scriptPath)
  delete nodeRequire.cache[resolved]
  const exporter = nodeRequire(resolved) as {
    onTreeSave?: (context: {
      tree: ExportTreeNode
      path: string
      project: string
      projectPath: string
      fs: typeof fs
      trace: TraceManifest
    }) => unknown
  }
  if (typeof exporter.onTreeSave !== 'function') throw new Error('export.js 缺少 onTreeSave 函数')
  const result = await exporter.onTreeSave({
    tree,
    path: filePath,
    project: basename(projectPath),
    projectPath,
    fs,
    trace: await createTraceManifest(basename(filePath), tree)
  })
  if (result === false) throw new Error('onTreeSave 返回 false')
}
