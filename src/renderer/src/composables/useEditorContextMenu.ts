import { computed } from 'vue'
import { BtNodeType } from '@renderer/constants'
import { useFlowStore } from '@renderer/stores/flowStore'
import { useEditorUiStore } from '@renderer/stores/editorUiStore'
import { useSelectionStore, type SelectionTargetType } from '@renderer/stores/selectionStore'

export function useEditorContextMenu() {
  const flowStore = useFlowStore()
  const editorUiStore = useEditorUiStore()
  const selectionStore = useSelectionStore()

  const showCopyContextNode = computed(() => {
    return (
      editorUiStore.contextTarget.type === 'node' &&
      selectionStore.selectedNode?.type === BtNodeType.composite
    )
  })

  const showSelectContextSubtree = computed(() => {
    return (
      editorUiStore.contextTarget.type === 'node' &&
      selectionStore.selectedNode?.type === BtNodeType.composite
    )
  })

  const showDeleteContextSubtree = computed(() => {
    return (
      editorUiStore.contextTarget.type === 'node' &&
      selectionStore.selectedNode?.type === BtNodeType.composite
    )
  })

  const canDeleteContextSubtree = computed(() => {
    return editorUiStore.contextTarget.type === 'node' && selectionStore.selectedNode?.id !== '0'
  })

  const handleShowContextMenu = (payload: {
    nodeId: string
    targetType: SelectionTargetType
    itemIndex?: number
    x: number
    y: number
  }) => {
    const node = flowStore.getNodeById(payload.nodeId)
    if (!node) return

    selectionStore.selectNodePart(payload.nodeId, {
      type: payload.targetType,
      itemIndex: payload.itemIndex
    })
    editorUiStore.setContextTarget({
      type: payload.targetType,
      itemIndex: payload.itemIndex
    })
    editorUiStore.showContextMenuAt(payload.x, payload.y)
  }

  const handleSelectTarget = (payload: {
    nodeId: string
    targetType: SelectionTargetType
    itemIndex?: number
  }) => {
    selectionStore.selectNodePart(payload.nodeId, {
      type: payload.targetType,
      itemIndex: payload.itemIndex
    })
    editorUiStore.setContextTarget({
      type: payload.targetType,
      itemIndex: payload.itemIndex
    })
  }

  const handleNodeClick = (nodeId: string, target: EventTarget | null) => {
    if (target instanceof Element && target.closest('.decorator-node, .service-node')) {
      return
    }

    const node = flowStore.getNodeById(nodeId)
    if (!node) return

    selectionStore.selectNodePart(node.id, { type: 'node' })
    editorUiStore.setContextTarget({ type: 'node' })
  }

  return {
    contextMenuVisible: editorUiStore.contextMenuVisible,
    contextMenuPosition: editorUiStore.contextMenuPosition,
    contextTarget: editorUiStore.contextTarget,
    showCopyContextNode,
    showSelectContextSubtree,
    showDeleteContextSubtree,
    canDeleteContextSubtree,
    handleShowContextMenu,
    handleSelectTarget,
    handleNodeClick
  }
}
