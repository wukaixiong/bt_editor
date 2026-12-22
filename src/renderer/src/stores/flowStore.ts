import { computed, ref, type Ref } from 'vue'
import { defineStore } from 'pinia'
import type { Connection, Edge, VueFlowStore } from '@vue-flow/core'
import { cloneDeep } from 'lodash-es'
import { createBtNodeData, type NodeCfg } from '@renderer/models'
import type { BtNode } from '@renderer/types'
import { BtNodeType } from '@renderer/constants'
import { validateTreeStructure } from '@renderer/domain/treeValidation'
import { ElMessage } from 'element-plus'
import { cloneEdges, cloneNodes, historySnapshotKey } from '@renderer/utils/util'
import { createHistoryManager, type HistoryPatch } from '@renderer/utils/historyManager'
import { createFlowLayoutController } from '@renderer/composables/flowLayoutController'
import { createNodeChangeHandler } from '@renderer/composables/nodeChangeHandler'
import { syncNodesWithConfigs } from '@renderer/infrastructure/configSync'
import type { BtConfigCollections } from '@renderer/infrastructure/btFile'
import { useLocalStore } from './localStore'
import {
  buildPriorityMaps,
  getDecoratorPriorityKey,
  getServicePriorityKey
} from '@renderer/domain/priority'
import {
  collectSubtreeNodeIds,
  createSubtreeSnapshot as createTreeSubtreeSnapshot,
  getNodeById as findNodeById,
  type BtSubtreeSnapshot
} from '@renderer/domain/treeQuery'
import {
  applyConnection,
  duplicateNode as duplicateTreeNode,
  duplicateSubtree as duplicateTreeSubtree,
  removeNode as removeTreeNode,
  removeSubtree as removeTreeSubtree
} from '@renderer/domain/treeMutations'

interface FlowSnapshot {
  nodes: BtNode[]
  edges: Edge[]
}

export const useFlowStore = defineStore('flow', () => {
  const localStore = useLocalStore()
  const nextId = ref(0)
  const documentVersion = ref(0)
  const isLoadingLayout = ref(false)
  let vueFlow: VueFlowStore | null = null

  const nodes: Ref<BtNode[]> = ref([])
  const edges: Ref<Edge[]> = ref([])
  const selectNode: Ref<BtNode | null> = ref(null)

  const priorityMaps = computed(() => buildPriorityMaps(nodes.value, edges.value))
  let appliedConfigs: BtConfigCollections | null = null

  const captureWorkspaceConfigs = (): BtConfigCollections =>
    cloneDeep({
      compositeCfgs: localStore.compositeCfgs,
      taskCfgs: localStore.taskCfgs,
      decoratorCfgs: localStore.decoratorCfgs,
      serviceCfgs: localStore.serviceCfgs
    })

  const normalizeNodesForActiveConfig = () => {
    if (!appliedConfigs) return
    const configs = appliedConfigs
    const hasDefinitions = Object.values(configs).some((items) => items.length > 0)
    if (!hasDefinitions) return
    const normalized = syncNodesWithConfigs(nodes.value, configs)
    nodes.value = normalized
    if (selectNode.value) {
      selectNode.value = findNodeById(normalized, selectNode.value.id) ?? null
    }
  }

  const consumeNextNodeId = () => {
    const nodeId = String(nextId.value)
    nextId.value += 1
    return nodeId
  }

  const layoutController = createFlowLayoutController({
    nodes,
    edges,
    getVueFlow: () => vueFlow
  })

  const historyManager = createHistoryManager<FlowSnapshot>({
    takeSnapshot: () => ({
      nodes: cloneNodes(nodes.value),
      edges: cloneEdges(edges.value)
    }),
    applySnapshot: (snapshot) => {
      nodes.value = cloneNodes(snapshot.nodes)
      edges.value = cloneEdges(snapshot.edges)
      selectNode.value = null
    },
    getSnapshotKey: historySnapshotKey,
    afterReplay: normalizeNodesForActiveConfig
  })

  // NOTE: nodeChangeHandler depends on historyManager — must be created after it.
  const nodeChangeHandler = createNodeChangeHandler({
    nodes,
    selectNode,
    recordPatch: (patch) => historyManager.recordPatch(patch)
  })

  const canUndo = historyManager.canUndo
  const canRedo = historyManager.canRedo
  const undoLabel = historyManager.undoLabel
  const redoLabel = historyManager.redoLabel
  const hasUnsavedChanges = historyManager.hasUnsavedChanges
  const historyVersion = historyManager.version

  const getNodePriorityId = (nodeId: string) => {
    return priorityMaps.value.nodes.get(nodeId)
  }

  const getDecoratorPriorityId = (nodeId: string, itemIndex: number) => {
    return priorityMaps.value.decorators.get(getDecoratorPriorityKey(nodeId, itemIndex))
  }

  const getServicePriorityId = (nodeId: string, itemIndex: number) => {
    return priorityMaps.value.services.get(getServicePriorityKey(nodeId, itemIndex))
  }

  const setVueFlow = (flow: VueFlowStore) => {
    vueFlow = flow
    vueFlow.onConnect(addEdge)
    vueFlow.onNodesChange(nodeChangeHandler.handleNodesChange)
  }

  const resetData = (options: { resetVueFlow?: boolean } = {}) => {
    documentVersion.value++
    isLoadingLayout.value = false
    const { resetVueFlow = true } = options
    layoutController.cancelScheduledLayout()
    nodeChangeHandler.clearDraggingState()
    nodes.value = []
    edges.value = []
    selectNode.value = null
    nextId.value = 0
    appliedConfigs = null
    historyManager.reset()
    if (resetVueFlow && vueFlow) {
      vueFlow.$reset()
    }
  }

  const addRootNode = (nodeCfg: NodeCfg) => {
    nextId.value = 1
    const node: BtNode = {
      id: '0',
      type: BtNodeType.composite,
      position: { x: 100, y: 100 },
      data: createBtNodeData(nodeCfg, true)
    }
    nodes.value = [node]
    historyManager.saveSnapshot()
  }

  const addNode = (nodeType: BtNodeType, nodeCfg: NodeCfg) => {
    // project 接收画板内的像素坐标，并还原当前平移、缩放后的流程坐标。
    const position =
      vueFlow && vueFlow.dimensions.value.width > 0 && vueFlow.dimensions.value.height > 0
        ? vueFlow.project({
            x: vueFlow.dimensions.value.width / 2,
            y: vueFlow.dimensions.value.height / 2
          })
        : { x: 0, y: 0 }
    const node: BtNode = {
      id: consumeNextNodeId(),
      type: nodeType,
      position,
      data: createBtNodeData(nodeCfg)
    }
    nodes.value.push(node)
    historyManager.saveSnapshot()
  }

  const duplicateNode = (sourceNode: BtNode, anchorPosition = sourceNode.position) => {
    const result = duplicateTreeNode(sourceNode, nextId.value, anchorPosition)
    nextId.value = result.nextId
    nodes.value.push(result.node)
    historyManager.saveSnapshot()
    return result.node
  }

  const createSubtreeSnapshot = (rootNodeId: string): BtSubtreeSnapshot | null => {
    return createTreeSubtreeSnapshot(rootNodeId, nodes.value, edges.value)
  }

  const selectSubtree = (rootNodeId: string) => {
    if (!vueFlow || !getNodeById(rootNodeId)) return false

    const nodeIds = collectSubtreeNodeIds(rootNodeId, edges.value)
    const subtreeNodes = vueFlow.nodes.value.filter((node) => nodeIds.has(node.id))
    if (subtreeNodes.length === 0) return false

    vueFlow.removeSelectedElements()
    vueFlow.addSelectedNodes(subtreeNodes)
    return true
  }

  const removeSubtree = (rootNodeId: string) => {
    const result = removeTreeSubtree(rootNodeId, nodes.value, edges.value)
    if (!result) return false

    const nodeIds = collectSubtreeNodeIds(rootNodeId, edges.value)
    nodes.value = result.nodes
    edges.value = result.edges
    if (selectNode.value && nodeIds.has(selectNode.value.id)) {
      selectNode.value = null
    }
    historyManager.saveSnapshot()
    return true
  }

  const removeNode = (nodeId: string) => {
    const result = removeTreeNode(nodeId, nodes.value, edges.value)
    if (!result) return false

    nodes.value = result.nodes
    edges.value = result.edges
    if (selectNode.value?.id === nodeId) {
      selectNode.value = null
    }
    historyManager.saveSnapshot()
    return true
  }

  const duplicateSubtree = (snapshot: BtSubtreeSnapshot, anchorPosition?: BtNode['position']) => {
    const result = duplicateTreeSubtree(snapshot, nextId.value, anchorPosition)
    if (!result) return null

    nextId.value = result.nextId
    nodes.value.push(...result.nodes)
    edges.value.push(...result.edges)
    historyManager.saveSnapshot()
    return result
  }

  const addEdge = (param: Connection) => {
    const beforeEdges = cloneEdges(edges.value)
    const nextEdges = applyConnection(edges.value, param)
    if (!nextEdges) return
    const issues = validateTreeStructure(nodes.value, nextEdges)
    if (issues.length) {
      ElMessage.warning(issues[0])
      return
    }

    edges.value = nextEdges
    recordEdgesPatch(beforeEdges, cloneEdges(edges.value), '连接节点')
  }

  const removeSelectElements = () => {
    let needCommit = false
    const beforeEdges = cloneEdges(edges.value)

    const nodeIds: string[] =
      vueFlow?.getSelectedNodes.value.map((node) => node.id).filter((id) => id !== '0') || []
    if (nodeIds.length > 0) {
      nodes.value = nodes.value.filter((node) => !nodeIds.includes(node.id))
      edges.value = edges.value.filter(
        (edge) => !nodeIds.includes(edge.source) && !nodeIds.includes(edge.target)
      )
      needCommit = true
    }

    const edgeIds: string[] = vueFlow?.getSelectedEdges.value.map((edge) => edge.id) || []
    if (edgeIds.length > 0) {
      edges.value = edges.value.filter((edge) => !edgeIds.includes(edge.id))
      needCommit = true
    }
    if (!needCommit) return

    if (nodeIds.length > 0) {
      historyManager.saveSnapshot()
      return
    }

    recordEdgesPatch(beforeEdges, cloneEdges(edges.value), '删除连线')
  }

  const recordEdgesPatch = (beforeEdges: Edge[], afterEdges: Edge[], label: string) => {
    historyManager.recordPatch({
      label,
      undo: () => {
        edges.value = cloneEdges(beforeEdges)
      },
      redo: () => {
        edges.value = cloneEdges(afterEdges)
      }
    })
  }

  const commitDataChange = () => {
    historyManager.commitChange()
  }

  const commitDataChangeImmediately = () => {
    historyManager.commitChangeImmediately()
  }

  const markSaved = (snapshot?: FlowSnapshot) => {
    historyManager.markSaved(snapshot)
  }

  const resetHistoryToCurrentState = () => {
    historyManager.resetToCurrentState()
  }

  const recordHistoryPatch = (patch: HistoryPatch) => {
    historyManager.recordPatch(patch)
  }

  const undo = () => {
    historyManager.undo()
  }

  const redo = () => {
    historyManager.redo()
  }

  const loadTree = (loadedNodes: BtNode[], loadedEdges: Edge[]) => {
    documentVersion.value++
    isLoadingLayout.value = true
    appliedConfigs = captureWorkspaceConfigs()
    nodes.value = cloneNodes(loadedNodes)
    edges.value = cloneEdges(loadedEdges)
    selectNode.value = null
    historyManager.reset()

    const maxId = nodes.value.reduce((max, node) => {
      const numericId = Number(node.id)
      return Number.isFinite(numericId) ? Math.max(max, numericId) : max
    }, -1)
    nextId.value = maxId + 1

    resetHistoryToCurrentState()
    arrangeLayoutAfterRender(true)
  }

  const applyConfigSync = (updatedNodes: BtNode[], configs: BtConfigCollections) => {
    // 先把防抖中的普通编辑落为历史项，再切换到新的参数结构。
    historyManager.commitChangeImmediately()
    appliedConfigs = cloneDeep(configs)
    nodes.value = cloneNodes(updatedNodes)
    if (selectNode.value) {
      selectNode.value = findNodeById(nodes.value, selectNode.value.id) ?? null
    }
    historyManager.refreshCurrentState()
  }

  const exportTree = () => {
    return {
      version: 1,
      nodes: cloneNodes(nodes.value),
      edges: cloneEdges(edges.value)
    }
  }

  const arrangeLayout = (shouldSaveSnapshot = true) => {
    const arranged = layoutController.arrangeLayout()
    if (!arranged) return

    if (shouldSaveSnapshot) historyManager.saveSnapshot()
  }

  const arrangeLayoutAfterRender = async (markLayoutAsSaved = false) => {
    await layoutController.arrangeLayoutAfterRender(async () => {
      if (markLayoutAsSaved) {
        resetHistoryToCurrentState()
      }
      await new Promise((resolve) => setTimeout(resolve, 500))
      isLoadingLayout.value = false
    })
  }

  const fitView = () => {
    layoutController.fitView()
  }

  const getNodeById = (nodeID: string): BtNode | undefined => {
    return findNodeById(nodes.value, nodeID)
  }

  return {
    documentVersion,
    isLoadingLayout,
    nodes,
    edges,
    selectNode,
    canUndo,
    canRedo,
    undoLabel,
    redoLabel,
    hasUnsavedChanges,
    historyVersion,
    setVueFlow,
    resetData,
    addRootNode,
    addNode,
    duplicateNode,
    createSubtreeSnapshot,
    selectSubtree,
    duplicateSubtree,
    removeSubtree,
    removeNode,
    removeSelectElements,
    commitDataChange,
    commitDataChangeImmediately,
    markSaved,
    recordHistoryPatch,
    resetHistoryToCurrentState,
    redo,
    undo,
    loadTree,
    applyConfigSync,
    exportTree,
    arrangeLayout,
    fitView,
    getNodeById,
    getNodePriorityId,
    getDecoratorPriorityId,
    getServicePriorityId
  }
})
