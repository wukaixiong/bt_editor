<template>
  <teleport to="body">
    <div v-if="visible" class="settings-overlay" @click.self="$emit('close')">
      <div class="settings-panel">
        <div class="panel-header">
          <span class="panel-title">编辑器设置</span>
          <button class="panel-close" @click="$emit('close')">&times;</button>
        </div>

        <div class="panel-body">
          <div class="setting-group">
            <div class="group-title">保存</div>

            <div class="setting-row">
              <div class="setting-info">
                <span class="setting-label">保存时自动整理布局</span>
                <span class="setting-desc">执行保存操作前先自动排列节点位置</span>
              </div>
              <el-switch
                :model-value="settings.autoLayoutOnSave"
                size="small"
                @update:model-value="settings.autoLayoutOnSave = $event"
              />
            </div>
          </div>

          <div class="setting-group">
            <div class="group-title">画布</div>

            <div class="setting-row">
              <div class="setting-info">
                <span class="setting-label">显示缩略图</span>
                <span class="setting-desc">在右下角显示画布缩略导航</span>
              </div>
              <el-switch
                :model-value="settings.showMinimap"
                size="small"
                @update:model-value="settings.showMinimap = $event"
              />
            </div>

            <div class="setting-row">
              <div class="setting-info">
                <span class="setting-label">显示视图控件</span>
                <span class="setting-desc">在左下角显示缩放与复位按钮</span>
              </div>
              <el-switch
                :model-value="settings.showControls"
                size="small"
                @update:model-value="settings.showControls = $event"
              />
            </div>

            <div class="setting-row">
              <div class="setting-info">
                <span class="setting-label">自动隐藏属性面板</span>
                <span class="setting-desc">未选中节点时收起右侧属性面板，扩展画布空间</span>
              </div>
              <el-switch
                :model-value="settings.autoHideDetails"
                size="small"
                @update:model-value="settings.autoHideDetails = $event"
              />
            </div>
          </div>
          <div class="setting-group">
            <div class="group-title">权限</div>
            <div class="setting-row">
              <div class="setting-info">
                <span class="setting-label">开发者模式</span>
                <span class="setting-desc">开启后可以新增、编辑和保存节点文档配置</span>
              </div>
              <el-switch
                :model-value="settings.developerMode"
                size="small"
                @update:model-value="settings.developerMode = $event"
              />
            </div>
          </div>

          <div class="setting-group">
            <div class="group-title">应用更新</div>
            <div class="setting-row update-row">
              <div class="setting-info">
                <span class="setting-label">当前版本 {{ appVersion }}</span>
                <span class="setting-desc">{{ updateDescription }}</span>
              </div>
              <div class="update-actions">
                <el-button
                  v-if="updateStatus.status === 'available'"
                  size="small"
                  type="primary"
                  @click="downloadUpdate"
                  >下载 {{ updateStatus.version }}</el-button
                >
                <el-button
                  v-else-if="updateStatus.status === 'downloaded'"
                  size="small"
                  type="primary"
                  @click="installUpdate"
                  >重启并安装</el-button
                >
                <el-button
                  v-else
                  size="small"
                  :disabled="!updateSupported || updateStatus.status === 'checking' || updateStatus.status === 'downloading'"
                  @click="checkUpdates"
                  >检查更新</el-button
                >
              </div>
            </div>
            <el-progress
              v-if="updateStatus.status === 'downloading'"
              :percentage="Math.floor(updateStatus.percent)"
              :show-text="true"
              class="update-progress"
            />
            <div v-if="updateStatus.status === 'downloaded' && updateStatus.releaseNotes" class="update-notes">
              {{ updateStatus.releaseNotes }}
            </div>
          </div>

        </div>

        <div class="panel-footer">
          <button class="reset-btn" @click="settings.resetToDefaults()">
            <font-awesome-icon icon="rotate-left" />
            <span>恢复默认设置</span>
          </button>
        </div>
      </div>
    </div>
  </teleport>
</template>

<script lang="ts" setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { useEditorSettingsStore } from '@renderer/stores/editorSettingsStore'
import type { UpdateStatus } from '../../../../../shared/ipc'

defineProps<{
  visible: boolean
}>()

defineEmits<{
  close: []
}>()

const settings = useEditorSettingsStore()
const updateSupported = window.api.updateSupported
const appVersion = ref('')
const updateStatus = ref<UpdateStatus>({ status: 'not-available' })
const updateDescription = computed(() => {
  if (!window.api.updateSupported) return '应用内更新目前仅支持 Windows'
  switch (updateStatus.value.status) {
    case 'checking':
      return '正在检查更新…'
    case 'available':
      return `发现新版本 ${updateStatus.value.version}`
    case 'not-available':
      return '当前已是最新版本'
    case 'downloading':
      return `正在下载更新 ${Math.floor(updateStatus.value.percent)}%`
    case 'downloaded':
      return `版本 ${updateStatus.value.version} 已下载`
    case 'error':
      return `检查更新失败：${updateStatus.value.message}`
  }
})
let stopUpdateListener: (() => void) | undefined

onMounted(() => {
  stopUpdateListener = window.api.onUpdateStatus((status) => {
    updateStatus.value = status
    if (status.status === 'available') {
      ElMessage.success(`发现新版本 ${status.version}`)
    } else if (status.status === 'downloaded') {
      ElMessage.success(`更新 ${status.version} 已下载，可以重启安装`)
    } else if (status.status === 'error') {
      ElMessage.error(status.message)
    }
  })
  void window.api.getAppVersion().then((version) => (appVersion.value = version))
})

onBeforeUnmount(() => stopUpdateListener?.())

function checkUpdates() {
  updateStatus.value = { status: 'checking' }
  void window.api.checkForUpdates()
}

function downloadUpdate() {
  updateStatus.value = { status: 'downloading', percent: 0 }
  void window.api.downloadUpdate()
}

function installUpdate() {
  void window.api.installUpdate()
}
</script>

<style scoped>
.settings-overlay {
  position: fixed;
  inset: 0;
  z-index: 10001;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.55);
}

.settings-panel {
  width: 480px;
  max-width: 92vw;
  max-height: 80vh;
  display: flex;
  flex-direction: column;
  background: var(--ui-popup);
  border: 1px solid var(--ui-popup-border);
  border-radius: 0;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.6);
  color: var(--ui-text);
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px 12px;
  border-bottom: 1px solid var(--ui-popup-border);
}

.panel-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--ui-text-subtle);
}

.panel-close {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--ui-text-muted);
  font-size: 18px;
  cursor: pointer;
}

.panel-close:hover {
  background: var(--ui-popup-border);
  color: var(--ui-text-bright);
}

.panel-body {
  padding: 8px 20px 16px;
  overflow-y: auto;
}

.setting-group {
  margin-top: 16px;
}

.group-title {
  margin-bottom: 10px;
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--ui-text-muted);
}

.setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 0;
  border-bottom: 1px solid var(--ui-popup-alt);
  gap: 16px;
}

.setting-row:last-child {
  border-bottom: none;
}

.update-actions {
  flex-shrink: 0;
}

.update-progress {
  margin-top: 8px;
}

.update-notes {
  margin-top: 8px;
  color: var(--ui-text-muted);
  font-size: 12px;
  white-space: pre-wrap;
}

.setting-info {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 2px;
}

.setting-label {
  font-size: 13px;
  color: var(--ui-text);
}

.setting-desc {
  font-size: 12px;
  color: var(--ui-text-muted);
}

.panel-footer {
  display: flex;
  justify-content: flex-start;
  padding: 12px 20px;
  border-top: 1px solid var(--ui-popup-border);
}

.reset-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border: 1px solid var(--ui-border-strong);
  border-radius: 4px;
  background: var(--ui-popup-alt);
  color: var(--ui-text);
  font-size: 12px;
  cursor: pointer;
  transition: background 0.15s;
}

.reset-btn:hover {
  background: var(--ui-border-strong);
  color: var(--ui-text-bright);
}
</style>
