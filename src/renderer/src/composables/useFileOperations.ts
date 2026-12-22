import { ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { APP_MESSAGES, getErrorMessage } from '@renderer/constants'
import { useFlowStore } from '@renderer/stores/flowStore'
import { useLocalStore } from '@renderer/stores/localStore'
import { useRecentStore } from '@renderer/stores/recentStore'
import { useEditorUiStore } from '@renderer/stores/editorUiStore'
import {
  createNewBtFileResult,
  loadBtFileResult,
  saveCurrentBtFile,
  saveCurrentBtFileAs,
  waitForPendingSaves
} from '@renderer/utils/btActions'
import { isBtFileConflictError, showSaveError } from '@renderer/utils/saveError'

export function useFileOperations() {
  const flowStore = useFlowStore()
  const localStore = useLocalStore()
  const recentStore = useRecentStore()
  const editorUiStore = useEditorUiStore()

  type Decision = Awaited<ReturnType<typeof window.api.confirmSaveBeforeClose>>
  const savePromptVisible = ref(false)
  let resolvePrompt: ((decision: Decision) => void) | undefined
  let confirming = false

  function finishSavePrompt(decision: Decision) {
    savePromptVisible.value = false
    resolvePrompt?.(decision)
    resolvePrompt = undefined
  }

  function askToSave() {
    if (!window.api.customWindowChrome) return window.api.confirmSaveBeforeClose()
    return new Promise<Decision>((resolve) => {
      resolvePrompt = resolve
      savePromptVisible.value = true
    })
  }

  async function confirmUnsavedChanges() {
    if (confirming) return false
    confirming = true
    try {
      await waitForPendingSaves()
      if (!flowStore.hasUnsavedChanges) return true

      const decision = await askToSave()
      if (decision !== 'save') return decision === 'discard'
      const result = await saveCurrentBtFile(flowStore, localStore, recentStore)
      return Boolean(result && !result.exportError && !flowStore.hasUnsavedChanges)
    } catch (error) {
      if (isBtFileConflictError(error)) return await handleSaveConflict()
      await showSaveError(error)
      return false
    } finally {
      confirming = false
    }
  }

  const newBtFile = async () => {
    try {
      if (!(await confirmUnsavedChanges())) return
      if (!(await window.api.closeDocumentation())) return

      const created = await createNewBtFileResult(
        await window.api.selectNewBtFile(),
        flowStore,
        localStore,
        recentStore
      )
      if (created) {
        editorUiStore.clearEditorSelection()
        ElMessage.success(APP_MESSAGES.newSuccess)
      }
    } catch (error) {
      ElMessage.error(getErrorMessage(error, APP_MESSAGES.newFailed))
    }
  }

  const openBtFile = async () => {
    try {
      if (!(await confirmUnsavedChanges())) return
      if (!(await window.api.closeDocumentation())) return

      const opened = await loadBtFileResult(
        await window.api.openBtFile(),
        flowStore,
        localStore,
        recentStore
      )
      if (opened) {
        editorUiStore.clearEditorSelection()
        ElMessage.success(APP_MESSAGES.openSuccess)
      }
    } catch (error) {
      ElMessage.error(getErrorMessage(error, APP_MESSAGES.openFailed))
    }
  }

  const saveBtFile = async () => {
    try {
      const result = await saveCurrentBtFile(flowStore, localStore, recentStore)
      if (!result) return

      if (!result.exportError) ElMessage.success(APP_MESSAGES.saveSuccess)
    } catch (error) {
      if (isBtFileConflictError(error)) await handleSaveConflict()
      else await showSaveError(error)
    }
  }

  const saveBtFileAs = async () => {
    try {
      const result = await saveCurrentBtFileAs(flowStore, localStore, recentStore)
      if (!result) return

      if (!result.exportError) ElMessage.success(APP_MESSAGES.saveSuccess)
    } catch (error) {
      if (isBtFileConflictError(error)) await handleSaveConflict()
      else await showSaveError(error)
    }
  }

  const reloadFromDisk = async (confirmDiscard = true) => {
    const filePath = localStore.btFilePath
    if (!filePath) return false
    if (confirmDiscard && flowStore.hasUnsavedChanges) {
      try {
        await ElMessageBox.confirm(
          '从磁盘重新加载会替换当前内容，并丢弃所有未保存修改。',
          '从磁盘重新加载',
          {
            confirmButtonText: '放弃修改并重载',
            cancelButtonText: '取消',
            type: 'warning',
            distinguishCancelAndClose: true
          }
        )
      } catch {
        return false
      }
    }

    try {
      const loaded = await loadBtFileResult(
        await window.api.openRecentBtFile(filePath),
        flowStore,
        localStore,
        recentStore
      )
      if (!loaded) return false
      editorUiStore.clearEditorSelection()
      ElMessage.success('已从磁盘重新加载')
      return true
    } catch (error) {
      ElMessage.error(getErrorMessage(error, APP_MESSAGES.openFailed))
      return false
    }
  }

  const handleSaveConflict = async () => {
    try {
      await ElMessageBox.confirm(
        '此行为树文件已在外部修改或删除。可以从磁盘重新加载，或将当前编辑内容另存为其他文件。',
        '文件已在外部更改',
        {
          confirmButtonText: '从磁盘重新加载',
          cancelButtonText: '另存为其他文件',
          showCancelButton: true,
          distinguishCancelAndClose: true,
          closeOnClickModal: false,
          type: 'warning'
        }
      )
      return await reloadFromDisk(false)
    } catch (action) {
      if (action !== 'cancel') return false
      try {
        const result = await saveCurrentBtFileAs(flowStore, localStore, recentStore)
        if (!result) return false
        if (!result.exportError) ElMessage.success(APP_MESSAGES.saveSuccess)
        return !result.exportError && !flowStore.hasUnsavedChanges
      } catch (error) {
        await showSaveError(error)
        return false
      }
    }
  }

  return {
    flowStore,
    localStore,
    recentStore,
    editorUiStore,
    savePromptVisible,
    finishSavePrompt,
    confirmUnsavedChanges,
    newBtFile,
    openBtFile,
    saveBtFile,
    saveBtFileAs,
    reloadFromDisk
  }
}
