import { shallowRef } from 'vue'
import { ElMessage } from 'element-plus'
import { cloneDeep } from 'lodash-es'
import { BtNodeType, CLIPBOARD_MESSAGES, TREE_EDIT_MESSAGES } from '@renderer/constants'
import {
  createBtNodeData,
  createDecorator,
  createService,
  type DecoratorCfg,
  type NodeCfg,
  type ServiceCfg
} from '@renderer/models'
import { useFlowStore } from '@renderer/stores/flowStore'
import { useSelectionStore, type NodePartTarget } from '@renderer/stores/selectionStore'
import type { BtNode } from '@renderer/types'
import type { BtSubtreeSnapshot } from '@renderer/domain/treeQuery'

export type MoveDirection = 'up' | 'down'
type AttachmentType = 'decorator' | 'service'

type EditorClipboard =
  | { type: 'node'; subtree: BtSubtreeSnapshot }
  | { type: 'decorator'; item: BtNode['data']['decorators'][number] }
  | { type: 'service'; item: BtNode['data']['services'][number] }

interface EditorCommandOptions {
  clearTransientUi?: () => void
}

export function useEditorCommands(options: EditorCommandOptions = {}) {
  const flowStore = useFlowStore()
  const selectionStore = useSelectionStore()
  const clipboard = shallowRef<EditorClipboard | null>(null)

  const clearTransientUi = () => {
    options.clearTransientUi?.()
  }

  const addDecorator = (item: DecoratorCfg) => {
    const node = selectionStore.selectedNode
    if (!node) return false

    const beforeItems = cloneDeep(node.data.decorators)
    const decorator = createDecorator(item, node.data.decorators.length + 1)
    node.data.decorators.push(decorator)
    const afterItems = cloneDeep(node.data.decorators)
    selectionStore.selectNodePart(node.id, {
      type: 'decorator',
      itemIndex: decorator.index
    })
    recordAttachmentItemsPatch(
      flowStore,
      node.id,
      'decorator',
      beforeItems,
      afterItems,
      '添加装饰器'
    )
    return true
  }

  const addService = (item: ServiceCfg) => {
    const node = selectionStore.selectedNode
    if (!node) return false

    const beforeItems = cloneDeep(node.data.services)
    const service = createService(item, node.data.services.length + 1)
    node.data.services.push(service)
    const afterItems = cloneDeep(node.data.services)
    selectionStore.selectNodePart(node.id, {
      type: 'service',
      itemIndex: service.index
    })
    recordAttachmentItemsPatch(flowStore, node.id, 'service', beforeItems, afterItems, '添加服务')
    return true
  }

  const deleteItem = (node: BtNode, target: NodePartTarget) => {
    if (target.itemIndex == null) return false

    if (target.type === 'decorator') {
      const beforeItems = cloneDeep(node.data.decorators)
      node.data.decorators = node.data.decorators.filter((item) => item.index !== target.itemIndex)
      updateItemIndexes(node.data.decorators)
      if (node.data.decorators.length !== beforeItems.length) {
        const afterItems = cloneDeep(node.data.decorators)
        selectionStore.selectNodePart(node.id, { type: 'node' })
        recordAttachmentItemsPatch(
          flowStore,
          node.id,
          'decorator',
          beforeItems,
          afterItems,
          '删除装饰器'
        )
        return true
      }
    }

    if (target.type === 'service') {
      const beforeItems = cloneDeep(node.data.services)
      node.data.services = node.data.services.filter((item) => item.index !== target.itemIndex)
      updateItemIndexes(node.data.services)
      if (node.data.services.length !== beforeItems.length) {
        const afterItems = cloneDeep(node.data.services)
        selectionStore.selectNodePart(node.id, { type: 'node' })
        recordAttachmentItemsPatch(
          flowStore,
          node.id,
          'service',
          beforeItems,
          afterItems,
          '删除服务'
        )
        return true
      }
    }

    return false
  }

  const moveItem = (node: BtNode, target: NodePartTarget, direction: MoveDirection) => {
    if (target.itemIndex == null || target.type === 'node') return false

    const items = target.type === 'decorator' ? node.data.decorators : node.data.services
    const beforeItems = cloneDeep(items)
    const currentIndex = items.findIndex((item) => item.index === target.itemIndex)
    if (currentIndex < 0) return false

    const nextIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1
    if (nextIndex < 0 || nextIndex >= items.length) return false

    const [movedItem] = items.splice(currentIndex, 1)
    items.splice(nextIndex, 0, movedItem)
    updateItemIndexes(items)
    const afterItems = cloneDeep(items)

    selectionStore.selectNodePart(node.id, {
      type: target.type,
      itemIndex: movedItem.index
    })
    recordAttachmentItemsPatch(
      flowStore,
      node.id,
      target.type,
      beforeItems,
      afterItems,
      target.type === 'decorator' ? '调整装饰器顺序' : '调整服务顺序'
    )
    return movedItem.index
  }

  const deleteSelectedItem = () => {
    const selectedTarget = selectionStore.selectedTarget
    if (selectedTarget == null || selectedTarget.type === 'node') return false

    const node = flowStore.getNodeById(selectedTarget.nodeId)
    if (!node) return false

    return deleteItem(node, selectedTarget)
  }

  const deleteSelectedNode = () => {
    const selectedTarget = selectionStore.selectedTarget
    if (selectedTarget == null || selectedTarget.type !== 'node') return false
    return deleteNode(selectedTarget.nodeId)
  }

  const deleteNode = (nodeId: string) => {
    const removed = flowStore.removeNode(nodeId)
    if (!removed) return false

    clearTransientUi()
    return true
  }

  const deleteSubtree = (node: BtNode) => {
    if (node.id === '0') {
      ElMessage.warning(TREE_EDIT_MESSAGES.cannotDeleteRoot)
      return true
    }

    const removed = flowStore.removeSubtree(node.id)
    if (!removed) return false

    clearTransientUi()
    ElMessage.success(TREE_EDIT_MESSAGES.deletedSubtree)
    return true
  }

  const selectSubtree = (node: BtNode) => {
    const selected = flowStore.selectSubtree(node.id)
    if (!selected) return false

    selectionStore.selectNodePart(node.id, { type: 'node' })
    ElMessage.success(TREE_EDIT_MESSAGES.selectedSubtree)
    return true
  }

  const copySelectedTarget = () => {
    const selectedTarget = selectionStore.selectedTarget
    if (selectedTarget == null) {
      ElMessage.warning(CLIPBOARD_MESSAGES.noSelectionToCopy)
      return false
    }

    const node = flowStore.getNodeById(selectedTarget.nodeId)
    if (!node) {
      ElMessage.warning(CLIPBOARD_MESSAGES.noSelectionToCopy)
      return false
    }

    return copyTarget(node, selectedTarget)
  }

  const copyTarget = (node: BtNode, target: NodePartTarget) => {
    if (target.type === 'node') {
      const subtree = flowStore.createSubtreeSnapshot(node.id)
      if (!subtree) return false

      clipboard.value = {
        type: 'node',
        subtree
      }
      ElMessage.success(
        node.type === BtNodeType.composite
          ? CLIPBOARD_MESSAGES.copiedSubtree
          : CLIPBOARD_MESSAGES.copiedNode
      )
      return true
    }

    if (target.type === 'decorator') {
      const item = node.data.decorators.find((decorator) => decorator.index === target.itemIndex)
      if (!item) return false

      clipboard.value = {
        type: 'decorator',
        item: cloneDeep(item)
      }
      ElMessage.success(CLIPBOARD_MESSAGES.copiedDecorator)
      return true
    }

    if (target.type === 'service') {
      const item = node.data.services.find((service) => service.index === target.itemIndex)
      if (!item) return false

      clipboard.value = {
        type: 'service',
        item: cloneDeep(item)
      }
      ElMessage.success(CLIPBOARD_MESSAGES.copiedService)
      return true
    }

    return false
  }

  const copyNodeOnly = (node: BtNode) => {
    clipboard.value = {
      type: 'node',
      subtree: {
        rootNodeId: node.id,
        nodes: [cloneDeep(node)],
        edges: []
      }
    }
    ElMessage.success(CLIPBOARD_MESSAGES.copiedNode)
    return true
  }

  const pasteClipboard = (anchorNode?: BtNode) => {
    if (clipboard.value == null) {
      ElMessage.warning(CLIPBOARD_MESSAGES.noClipboardToPaste)
      return false
    }

    if (clipboard.value.type === 'node') {
      const isSubtree = isCompositeSubtree(clipboard.value.subtree)
      const selectedNode =
        anchorNode ??
        (selectionStore.selectedTarget?.type === 'node' ? selectionStore.selectedNode : null)
      const result = flowStore.duplicateSubtree(clipboard.value.subtree, selectedNode?.position)
      if (!result?.rootNode) return false

      const subtree = flowStore.createSubtreeSnapshot(result.rootNode.id)
      if (!subtree) return false

      clipboard.value = {
        type: 'node',
        subtree
      }
      selectionStore.selectNodePart(result.rootNode.id, { type: 'node' })
      ElMessage.success(
        isSubtree ? CLIPBOARD_MESSAGES.pastedSubtree : CLIPBOARD_MESSAGES.pastedNode
      )
      return true
    }

    const targetNode =
      anchorNode ??
      (selectionStore.selectedTarget?.type === 'node' ? selectionStore.selectedNode : null)
    if (!targetNode) {
      ElMessage.warning(CLIPBOARD_MESSAGES.selectNodeToPasteAttachment)
      return false
    }

    if (clipboard.value.type === 'decorator') {
      const beforeItems = cloneDeep(targetNode.data.decorators)
      const item = cloneDeep(clipboard.value.item)
      item.index = targetNode.data.decorators.length + 1
      targetNode.data.decorators.push(item)
      const afterItems = cloneDeep(targetNode.data.decorators)
      selectionStore.selectNodePart(targetNode.id, {
        type: 'decorator',
        itemIndex: item.index
      })
      recordAttachmentItemsPatch(
        flowStore,
        targetNode.id,
        'decorator',
        beforeItems,
        afterItems,
        '粘贴装饰器'
      )
      ElMessage.success(CLIPBOARD_MESSAGES.pastedDecorator)
      return true
    }

    const beforeItems = cloneDeep(targetNode.data.services)
    const item = cloneDeep(clipboard.value.item)
    item.index = targetNode.data.services.length + 1
    targetNode.data.services.push(item)
    const afterItems = cloneDeep(targetNode.data.services)
    selectionStore.selectNodePart(targetNode.id, {
      type: 'service',
      itemIndex: item.index
    })
    recordAttachmentItemsPatch(
      flowStore,
      targetNode.id,
      'service',
      beforeItems,
      afterItems,
      '粘贴服务'
    )
    ElMessage.success(CLIPBOARD_MESSAGES.pastedService)
    return true
  }

  const undo = () => {
    const target = selectionStore.selectedTarget
    flowStore.undo()
    if (target && flowStore.getNodeById(target.nodeId)) selectionStore.selectTarget(target)
    else if (target) selectionStore.clearSelection()
  }

  const redo = () => {
    const target = selectionStore.selectedTarget
    flowStore.redo()
    if (target && flowStore.getNodeById(target.nodeId)) selectionStore.selectTarget(target)
    else if (target) selectionStore.clearSelection()
  }

  const changeNodeType = (node: BtNode, newCfg: { name: string; label: string; icon: string }) => {
    const oldData = cloneDeep(node.data)
    const newBase = createBtNodeData(newCfg as NodeCfg, node.data.root as boolean)

    // preserve property values by name
    const oldValueByName = new Map((oldData.properties || []).map((p: any) => [p.name, p.value]))
    const mergedProperties = (newBase.properties || []).map((p: any) => ({
      ...p,
      value: oldValueByName.has(p.name) ? oldValueByName.get(p.name) : p.value
    }))

    const newData = {
      ...newBase,
      title: oldData.title,
      comment: oldData.comment,
      nodeLoop: oldData.nodeLoop,
      cannotAbort: oldData.cannotAbort,
      finishOnce: oldData.finishOnce,
      forceResult: oldData.forceResult,
      decorators: cloneDeep(oldData.decorators),
      services: cloneDeep(oldData.services),
      properties: mergedProperties,
      root: oldData.root
    }

    node.data = newData as typeof node.data

    flowStore.recordHistoryPatch({
      label: `更改节点类型为 ${newCfg.label}`,
      undo: () => {
        const target = flowStore.getNodeById(node.id)
        if (target) Object.assign(target.data, oldData)
      },
      redo: () => {
        const target = flowStore.getNodeById(node.id)
        if (target) Object.assign(target.data, newData)
      }
    })
  }

  return {
    clipboard,
    addDecorator,
    addService,
    deleteItem,
    moveItem,
    deleteSelectedItem,
    deleteSelectedNode,
    deleteNode,
    deleteSubtree,
    selectSubtree,
    copySelectedTarget,
    copyTarget,
    copyNodeOnly,
    pasteClipboard,
    undo,
    redo,
    changeNodeType
  }
}

function updateItemIndexes(items: Array<{ index: number }>) {
  items.forEach((item, index) => {
    item.index = index + 1
  })
}

function recordAttachmentItemsPatch(
  flowStore: ReturnType<typeof useFlowStore>,
  nodeId: string,
  attachmentType: AttachmentType,
  beforeItems: BtNode['data']['decorators'] | BtNode['data']['services'],
  afterItems: BtNode['data']['decorators'] | BtNode['data']['services'],
  label: string
) {
  const applyItems = (items: typeof beforeItems) => {
    const node = flowStore.getNodeById(nodeId)
    if (!node) return

    if (attachmentType === 'decorator') {
      node.data.decorators = cloneDeep(items) as BtNode['data']['decorators']
      return
    }

    node.data.services = cloneDeep(items) as BtNode['data']['services']
  }

  flowStore.recordHistoryPatch({
    label,
    undo: () => applyItems(beforeItems),
    redo: () => applyItems(afterItems)
  })
}

function isCompositeSubtree(subtree: BtSubtreeSnapshot) {
  return subtree.nodes.find((node) => node.id === subtree.rootNodeId)?.type === BtNodeType.composite
}
