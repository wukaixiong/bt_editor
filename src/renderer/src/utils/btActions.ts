import type { useFlowStore } from '@renderer/stores/flowStore'
import type { useLocalStore } from '@renderer/stores/localStore'
import type { useRecentStore } from '@renderer/stores/recentStore'
import { APP_MESSAGES, BtNodeType } from '@renderer/constants'
import { createBtNodeData } from '@renderer/models'
import type { NodeCfg } from '@renderer/models'
import type { BtNode } from '@renderer/types'
import { hydrateBtFileData, parseBtFile, stringifyBtFile } from '@renderer/infrastructure/btFile'
import type { BtFileData } from '@renderer/infrastructure/btFile'
import {
  BtSaveValidationError,
  createExportTree,
  getTreeSaveValidationDetails,
  validateTreeForSave
} from '@renderer/domain/treeExport'
import { useEditorSettingsStore } from '@renderer/stores/editorSettingsStore'
import { cloneEdges, cloneNodes } from '@renderer/utils/util'
import { ElMessage, ElMessageBox } from 'element-plus'

type FlowStore = ReturnType<typeof useFlowStore>
type LocalStore = ReturnType<typeof useLocalStore>
type RecentStore = ReturnType<typeof useRecentStore>
let saveQueue: Promise<unknown> = Promise.resolve()

export async function waitForPendingSaves() {
  let pending: Promise<unknown>
  do {
    pending = saveQueue
    await pending
  } while (pending !== saveQueue)
}

export async function loadBtFileResult(
  file: Awaited<ReturnType<typeof window.api.openBtFile>>,
  flowStore: FlowStore,
  localStore: LocalStore,
  recentStore?: RecentStore
) {
  if (!file) return false
  await waitForPendingSaves()
  const parsedBtFile = parseBtFile(file.content)
  const configs = await localStore.loadWorkspaceConfigs(file.workSpace)
  const warnings: string[] = []
  const btFile = hydrateBtFileData(parsedBtFile, configs, warnings)
  localStore.applyWorkspaceConfigs(file.workSpace, configs)
  flowStore.loadTree(btFile.nodes, btFile.edges)
  localStore.setBtFilePath(file.filePath, file.contentHash)
  await updateRecent(recentStore, file.filePath)
  if (warnings.length) {
    void ElMessageBox.alert(warnings.join('\n'), '配置兼容提示', { type: 'warning' }).catch(
      () => {}
    )
  }
  return true
}

export async function createNewBtFileResult(
  file: Awaited<ReturnType<typeof window.api.selectNewBtFile>>,
  flowStore: FlowStore,
  localStore: LocalStore,
  recentStore?: RecentStore
) {
  if (!file) return null
  await waitForPendingSaves()

  const configs = await localStore.loadWorkspaceConfigs(file.workSpace)
  const rootNodeCfg = getFirstLeafConfig(configs.compositeCfgs)
  if (!rootNodeCfg) {
    throw new Error(APP_MESSAGES.noCompositeConfig)
  }

  const newTree = createInitialBtFileData(rootNodeCfg)
  const content = stringifyBtFile(newTree)
  const result = await window.api.saveBtFile(file.filePath, content)

  localStore.applyWorkspaceConfigs(file.workSpace, configs)
  flowStore.resetData({ resetVueFlow: false })
  flowStore.loadTree(newTree.nodes, newTree.edges)
  localStore.setBtFilePath(result.filePath, result.contentHash)
  await updateRecent(recentStore, result.filePath)
  return result
}

export function saveCurrentBtFile(
  flowStore: FlowStore,
  localStore: LocalStore,
  recentStore?: RecentStore
) {
  return queueSave(flowStore, localStore, recentStore, false)
}

export function saveCurrentBtFileAs(
  flowStore: FlowStore,
  localStore: LocalStore,
  recentStore?: RecentStore
) {
  return queueSave(flowStore, localStore, recentStore, true)
}

function queueSave(
  flowStore: FlowStore,
  localStore: LocalStore,
  recentStore: RecentStore | undefined,
  forceSaveAs: boolean
) {
  const documentVersion = flowStore.documentVersion
  const task = saveQueue.then(() => {
    if (documentVersion !== flowStore.documentVersion) return null
    return performSave(flowStore, localStore, recentStore, forceSaveAs)
  })
  saveQueue = task.catch(() => {})
  return task
}

async function performSave(
  flowStore: FlowStore,
  localStore: LocalStore,
  recentStore: RecentStore | undefined,
  forceSaveAs: boolean
) {
  const documentVersion = flowStore.documentVersion
  const tree = flowStore.exportTree()
  const validationIssues = validateTreeForSave(tree)
  if (validationIssues.length > 0) {
    throw new BtSaveValidationError(validationIssues, getTreeSaveValidationDetails(tree))
  }

  const settings = useEditorSettingsStore()

  // 保存前快照，布局失败时恢复
  const beforeLayoutNodes = cloneNodes(flowStore.nodes)
  const beforeLayoutEdges = cloneEdges(flowStore.edges)

  // 只回滚同步布局失败。进入异步写入后，不能再覆盖用户的新编辑。
  try {
    if (settings.autoLayoutOnSave) {
      flowStore.arrangeLayout(false)
    }
  } catch (error) {
    flowStore.nodes = beforeLayoutNodes
    flowStore.edges = beforeLayoutEdges
    throw error
  }
  const savedTree = flowStore.exportTree()
  const content = stringifyBtFile(savedTree)
  const exportTree = createExportTree(savedTree)
  const result =
    localStore.btFilePath && !forceSaveAs
      ? await window.api.saveBtFile(
          localStore.btFilePath,
          content,
          exportTree,
          localStore.btFileHash
        )
      : await window.api.saveBtFileAs(
          content,
          exportTree,
          forceSaveAs ? suggestCopyPath(localStore.btFilePath) : undefined,
          localStore.btFilePath || undefined,
          localStore.btFileHash || undefined
        )

  if (!result) {
    return null
  }
  if (documentVersion !== flowStore.documentVersion) return result
  localStore.setBtFilePath(result.filePath, result.contentHash)
  flowStore.markSaved({ nodes: savedTree.nodes, edges: savedTree.edges })
  try {
    await localStore.setWorkSpace(result.workSpace)
  } catch (error) {
    ElMessage.warning(`文件已保存，但工作目录配置加载失败：${String(error)}`)
  }
  await updateRecent(recentStore, result.filePath)
  if (result.exportError) ElMessage.warning(`BT 文件已保存，但导出失败：${result.exportError}`)
  return result
}

function suggestCopyPath(filePath: string) {
  if (!filePath) return undefined
  const separator = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'))
  const extension = filePath.lastIndexOf('.')
  const split = extension > separator ? extension : filePath.length
  return `${filePath.slice(0, split)}-副本${filePath.slice(split)}`
}

async function updateRecent(recentStore: RecentStore | undefined, filePath: string) {
  try {
    await recentStore?.add(filePath)
  } catch (error) {
    ElMessage.warning(`文件操作已完成，但最近记录更新失败：${String(error)}`)
  }
}

function getFirstLeafConfig(configs: NodeCfg[]): NodeCfg | undefined {
  for (const cfg of configs) {
    if (cfg.subItem !== undefined) {
      const leafCfg = getFirstLeafConfig(cfg.subItem)
      if (leafCfg) return leafCfg
      continue
    }

    return cfg
  }

  return undefined
}

function createInitialBtFileData(rootNodeCfg: NodeCfg): BtFileData {
  const rootNode: BtNode = {
    id: '0',
    type: BtNodeType.composite,
    position: { x: 100, y: 100 },
    data: createBtNodeData(rootNodeCfg, true)
  }

  return {
    version: 1,
    nodes: [rootNode],
    edges: []
  }
}
