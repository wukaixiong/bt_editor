<template>
  <router-view />
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import { ElMessageBox } from 'element-plus'
import type { UpdateStatus } from '../../shared/ipc'

let stopUpdateListener: (() => void) | undefined
let updatePromptOpen = false

onMounted(() => {
  stopUpdateListener = window.api.onUpdateStatus((status) => {
    if (status.status === 'available') void promptDownload(status)
    if (status.status === 'downloaded') void promptInstall(status)
  })
  if (window.api.updateSupported) {
    window.setTimeout(() => void window.api.checkForUpdates(), 8000)
  }
})

onBeforeUnmount(() => stopUpdateListener?.())

async function promptDownload(status: Extract<UpdateStatus, { status: 'available' }>) {
  if (updatePromptOpen) return
  updatePromptOpen = true
  try {
    await ElMessageBox.confirm(
      status.releaseNotes
        ? `发现新版本 ${status.version}\n\n${status.releaseNotes}`
        : `发现新版本 ${status.version}，是否立即下载？`,
      '发现新版本',
      {
        confirmButtonText: '立即下载',
        cancelButtonText: '稍后',
        distinguishCancelAndClose: true,
        closeOnClickModal: false,
        type: 'info'
      }
    )
    void window.api.downloadUpdate()
  } catch {
    // 稍后再处理时保留版本状态，用户仍可从设置中下载。
  } finally {
    updatePromptOpen = false
  }
}

async function promptInstall(status: Extract<UpdateStatus, { status: 'downloaded' }>) {
  if (updatePromptOpen) return
  updatePromptOpen = true
  try {
    await ElMessageBox.confirm(
      `版本 ${status.version} 已下载。重启应用即可完成安装。`,
      '更新已就绪',
      {
        confirmButtonText: '重启并安装',
        cancelButtonText: '稍后',
        distinguishCancelAndClose: true,
        closeOnClickModal: false,
        type: 'success'
      }
    )
    await window.api.installUpdate()
  } catch {
    // 用户可以继续工作，之后从设置中安装已下载的更新。
  } finally {
    updatePromptOpen = false
  }
}
</script>

<style lang="scss">
html,
body {
  margin: 0px;
  width: 100%;
  height: 100%;
  overflow: hidden;
}

#app {
  font-family: Avenir, Helvetica, Arial, sans-serif;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  text-align: center;
  color: var(--ui-text-muted);
  height: 100%;
  overflow: hidden;
}

router-view {
  margin: 0px;
  width: 100%;
  height: 100%;
}

/* 应用窗口和弹窗保持扁平的直角外框，控件自身的圆角仍由各组件决定。 */
:global(.el-dialog),
:global(.el-message-box),
:global(.el-notification),
:global(.el-popper) {
  border-radius: 0 !important;
}
</style>
