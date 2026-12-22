import { ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { ElMessage } from 'element-plus'
import { useSelectionStore, type NodePartTarget } from './selectionStore'
import { useLocalStore } from './localStore'
import { useEditorSettingsStore } from './editorSettingsStore'
import type { DocumentationKind } from '../../../shared/nodeConfig'
import {
  getTreeSaveValidationDetails,
  type TreeSaveValidationDetail
} from '@renderer/domain/treeExport'
import { useFlowStore } from './flowStore'

export const useEditorUiStore = defineStore('editorUi', () => {
  const selectionStore = useSelectionStore()
  const localStore = useLocalStore()
  const editorSettings = useEditorSettingsStore()
  const flowStore = useFlowStore()

  const contextMenuVisible = ref(false)
  const contextMenuPosition = ref({ x: 0, y: 0 })
  const contextTarget = ref<NodePartTarget>({ type: 'node' })
  const canvasMenuVisible = ref(false)
  const canvasMenuPosition = ref({ x: 0, y: 0 })
  const decoratorDialogVisible = ref(false)
  const serviceDialogVisible = ref(false)
  const shortcutHelpVisible = ref(false)
  const settingsDialogVisible = ref(false)
  const saveValidationIssues = ref<TreeSaveValidationDetail[]>([])
  const saveValidationActive = ref(false)
  const saveValidationFocusRequest = ref<{
    nodeId: string
    targetType?: 'node' | 'decorator' | 'service'
    itemIndex?: number
    requestId: number
  } | null>(null)
  let saveValidationFocusRequestId = 0

  const setSaveValidationIssues = (issues: TreeSaveValidationDetail[]) => {
    saveValidationIssues.value = issues
    saveValidationActive.value = issues.length > 0
  }
  const clearSaveValidationIssues = () => {
    saveValidationIssues.value = []
    saveValidationActive.value = false
  }
  const focusSaveValidationNode = (
    nodeId: string,
    target?: { type?: 'node' | 'decorator' | 'service'; itemIndex?: number }
  ) => {
    saveValidationFocusRequest.value = {
      nodeId,
      targetType: target?.type,
      itemIndex: target?.itemIndex,
      requestId: ++saveValidationFocusRequestId
    }
  }

  watch(
    [() => flowStore.nodes, () => flowStore.edges],
    () => {
      if (!saveValidationActive.value) return
      const issues = getTreeSaveValidationDetails(flowStore.exportTree())
      saveValidationIssues.value = issues
      if (!issues.length) saveValidationActive.value = false
    },
    { deep: true }
  )
  const openDocumentation = async (kind: DocumentationKind, name = '') => {
    if (kind === 'property-types' && !editorSettings.developerMode) return
    try {
      await window.api.openDocumentation({ workspace: localStore.workSpace, kind, name })
    } catch (error) {
      ElMessage.error(`打开节点文档失败：${String(error)}`)
    }
  }

  const setContextTarget = (target: NodePartTarget) => {
    contextTarget.value = target
  }

  const showContextMenuAt = (x: number, y: number) => {
    hideCanvasMenu()
    contextMenuPosition.value = { x, y }
    contextMenuVisible.value = true
  }

  const hideContextMenu = () => {
    contextMenuVisible.value = false
  }

  const showCanvasMenuAt = (x: number, y: number) => {
    hideContextMenu()
    canvasMenuPosition.value = { x, y }
    canvasMenuVisible.value = true
  }

  const hideCanvasMenu = () => {
    canvasMenuVisible.value = false
  }

  const openDecoratorDialog = () => {
    decoratorDialogVisible.value = true
  }

  const openServiceDialog = () => {
    serviceDialogVisible.value = true
  }

  const closeDialogs = () => {
    decoratorDialogVisible.value = false
    serviceDialogVisible.value = false
  }

  const clearTransientUi = () => {
    hideContextMenu()
    hideCanvasMenu()
    closeDialogs()
    contextTarget.value = { type: 'node' }
  }

  const toggleShortcutHelp = () => {
    shortcutHelpVisible.value = !shortcutHelpVisible.value
  }

  const clearEditorSelection = () => {
    selectionStore.clearSelection()
    clearTransientUi()
  }

  return {
    openDocumentation,
    shortcutHelpVisible,
    settingsDialogVisible,
    saveValidationIssues,
    setSaveValidationIssues,
    saveValidationFocusRequest,
    focusSaveValidationNode,
    clearSaveValidationIssues,
    contextMenuVisible,
    contextMenuPosition,
    contextTarget,
    canvasMenuVisible,
    canvasMenuPosition,
    decoratorDialogVisible,
    serviceDialogVisible,
    setContextTarget,
    showContextMenuAt,
    hideContextMenu,
    showCanvasMenuAt,
    hideCanvasMenu,
    openDecoratorDialog,
    openServiceDialog,
    closeDialogs,
    clearTransientUi,
    clearEditorSelection,
    toggleShortcutHelp
  }
})
