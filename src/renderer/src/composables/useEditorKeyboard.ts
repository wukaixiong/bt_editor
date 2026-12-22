import { onBeforeUnmount, onMounted } from 'vue'

interface EditorKeyboardOptions {
  onSave: () => Promise<void>
  onArrangeLayout: () => void
  onUndo: () => void
  onRedo: () => void
  onCopy: () => boolean
  onPaste: () => boolean
  onDelete: () => boolean
  onToggleHelp: () => void
  isModalOpen?: () => boolean
}

function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  return Boolean(target.closest('input, textarea, [contenteditable="true"]'))
}

export function useEditorKeyboard(options: EditorKeyboardOptions) {
  const handleKeyDown = (e: KeyboardEvent) => {
    if (options.isModalOpen?.()) return
    if (e.key === 'Delete') {
      e.preventDefault()
      options.onDelete()
      return
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key === 'z') {
      e.preventDefault()
      options.onUndo()
      return
    }
    if ((e.ctrlKey && e.shiftKey && e.key === 'Z') || (e.ctrlKey && e.key === 'y')) {
      e.preventDefault()
      options.onRedo()
    }
  }

  const handleGlobalKeyDown = async (e: KeyboardEvent) => {
    if (options.isModalOpen?.()) return
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'c') {
      if (isEditableTarget(e.target)) return
      e.preventDefault()
      options.onCopy()
      return
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'v') {
      if (isEditableTarget(e.target)) return
      e.preventDefault()
      options.onPaste()
      return
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 's') {
      e.preventDefault()
      await options.onSave()
      return
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'l') {
      e.preventDefault()
      options.onArrangeLayout()
      return
    }
    if (e.key === '?') {
      if (isEditableTarget(e.target)) return
      e.preventDefault()
      options.onToggleHelp()
    }
  }

  onMounted(() => {
    window.addEventListener('keydown', handleGlobalKeyDown)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('keydown', handleGlobalKeyDown)
  })

  return {
    handleKeyDown
  }
}
