import { ElMessage } from 'element-plus'
import { APP_MESSAGES, getErrorMessage } from '@renderer/constants'
import { isBtSaveValidationError } from '@renderer/domain/treeExport'
import { useEditorUiStore } from '@renderer/stores/editorUiStore'
import { useSelectionStore } from '@renderer/stores/selectionStore'

export function isBtFileConflictError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  return message.includes('BT_FILE_CONFLICT:')
}

export async function showSaveError(error: unknown) {
  if (isBtSaveValidationError(error)) {
    const editorUiStore = useEditorUiStore()
    editorUiStore.setSaveValidationIssues(error.details)
    const firstIssue = error.details.find((issue) => issue.nodeId)
    if (firstIssue?.nodeId) {
      useSelectionStore().selectTarget({
        nodeId: firstIssue.nodeId,
        type: firstIssue.targetType ?? 'node',
        itemIndex: firstIssue.itemIndex
      })
      editorUiStore.focusSaveValidationNode(firstIssue.nodeId, {
        type: firstIssue.targetType ?? 'node',
        itemIndex: firstIssue.itemIndex
      })
      ElMessage.warning(`保存未完成，共 ${error.details.length} 项问题，已定位到首个问题节点。`)
    } else {
      ElMessage.warning(`保存未完成，共 ${error.issues.length} 项问题，请检查画布节点。`)
    }
    return
  }

  ElMessage.error(getErrorMessage(error, APP_MESSAGES.saveFailed))
}
