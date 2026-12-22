import { ref, watch } from 'vue'
import { defineStore } from 'pinia'

export interface EditorSettings {
  /** 是否允许编辑节点文档 */
  developerMode: boolean
  /** 保存时自动整理布局 */
  autoLayoutOnSave: boolean
  /** 显示右下角缩略图 */
  showMinimap: boolean
  /** 显示左下角视图控件 */
  showControls: boolean
  /** 未选中节点时自动隐藏右侧属性面板 */
  autoHideDetails: boolean
}

const STORAGE_KEY = 'bt-editor-settings'

const defaults: EditorSettings = {
  developerMode: false,
  autoLayoutOnSave: true,
  showMinimap: true,
  showControls: false,
  autoHideDetails: false
}

function loadSettings(): EditorSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...defaults }
    return { ...defaults, ...JSON.parse(raw) }
  } catch {
    return { ...defaults }
  }
}

function saveSettings(settings: EditorSettings) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
}

export const useEditorSettingsStore = defineStore('editorSettings', () => {
  const loaded = loadSettings()

  const autoLayoutOnSave = ref(loaded.autoLayoutOnSave)
  const developerMode = ref(loaded.developerMode)
  const showMinimap = ref(loaded.showMinimap)
  const showControls = ref(loaded.showControls)
  const autoHideDetails = ref(loaded.autoHideDetails)

  function persist() {
    saveSettings({
      autoLayoutOnSave: autoLayoutOnSave.value,
    developerMode: developerMode.value,
      showMinimap: showMinimap.value,
      showControls: showControls.value,
      autoHideDetails: autoHideDetails.value
    })
  }

  watch([developerMode, autoLayoutOnSave, showMinimap, showControls, autoHideDetails], persist, {
    deep: false
  })

  function resetToDefaults() {
    autoLayoutOnSave.value = defaults.autoLayoutOnSave
    developerMode.value = defaults.developerMode
    showMinimap.value = defaults.showMinimap
    showControls.value = defaults.showControls
    autoHideDetails.value = defaults.autoHideDetails
  }

  return {
    autoLayoutOnSave,
    developerMode,
    showMinimap,
    showControls,
    autoHideDetails,
    resetToDefaults
  }
})
