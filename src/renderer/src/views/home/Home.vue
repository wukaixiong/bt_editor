<template>
  <el-container>
    <el-header :height="customWindowChrome ? '45px' : '36px'" class="home-titlebar">
      <span class="titlebar-label">BtEditor</span>
      <WindowControls v-if="customWindowChrome" />
    </el-header>
    <el-main class="home-main">
      <div class="home-content">
        <section class="welcome-panel">
          <div class="welcome-copy">
            <span class="eyebrow">BEHAVIOR TREE EDITOR</span>
            <h1>开始一个项目</h1>
            <p>打开已有行为树，或创建一个新的项目。</p>
          </div>
          <div class="header-buttons">
            <el-button type="primary" size="large" @click="handleOpen">打开项目</el-button>
            <el-button size="large" class="new-project-button" @click="handleNew">新建项目</el-button>
          </div>
        </section>
        <section class="recent-section">
          <div class="section-heading">
            <div><h2>最近打开</h2><p>继续处理你最近使用的行为树项目</p></div>
            <span v-if="recentStore.projects.length" class="project-count">{{ recentStore.projects.length }} 个项目</span>
          </div>
          <el-scrollbar class="recent-scrollbar">
            <div v-if="recentStore.projects.length" class="project-list">
              <div v-for="project in recentStore.projects" :key="project.filePath" class="project-item" role="button" tabindex="0" @click="handleOpenRecent(project.filePath)" @keydown.enter="handleOpenRecent(project.filePath)">
                <div class="project-icon">BT</div>
                <div class="project-main">
                  <div class="project-name">{{ project.name }}</div>
                  <div class="project-path" :title="project.filePath">{{ project.filePath }}</div>
                </div>
                <div class="project-meta">
                  <span class="project-time">{{ formatTime(project.lastOpenedAt) }}</span>
                  <el-button class="remove-button" link @click.stop="handleRemoveRecent(project.filePath)">移除</el-button>
                </div>
              </div>
            </div>
            <el-empty v-else description="暂无最近打开的项目" />
          </el-scrollbar>
        </section>
      </div>
    </el-main>
  </el-container>
</template>

<script lang="ts" setup>
import { onBeforeUnmount, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { useFlowStore } from '@renderer/stores/flowStore'
import { useLocalStore } from '@renderer/stores/localStore'
import { useRecentStore } from '@renderer/stores/recentStore'
import { APP_MESSAGES, getErrorMessage } from '@renderer/constants'
import { createNewBtFileResult, loadBtFileResult } from '@renderer/utils/btActions'
import WindowControls from '@renderer/views/editor/components/WindowControls.vue'

const router = useRouter()
const customWindowChrome = window.api.customWindowChrome
const flowStore = useFlowStore()
const localStore = useLocalStore()
const recentStore = useRecentStore()

let cleanupBeforeClose: (() => void) | null = null
let cleanupMenu: (() => void) | undefined

onMounted(async () => {
  if (window.api.nativeMenu) {
    cleanupMenu = window.api.onNativeMenuCommand((item) => {
      if (item.type !== 'editor') return
      if (item.command === 'open') void handleOpen()
      if (item.command === 'new') void handleNew()
    })
    void window.api.setNativeMenuState({ editor: false })
  }
  cleanupBeforeClose = window.api.onBeforeClose(() => {
    window.api.confirmClose()
  })
  await recentStore.load()
})

onBeforeUnmount(() => {
  cleanupBeforeClose?.()
  cleanupMenu?.()
})

const handleOpen = async () => {
  try {
    const opened = await loadBtFileResult(
      await window.api.openBtFile(),
      flowStore,
      localStore,
      recentStore
    )
    if (opened) router.replace('/editor')
  } catch (error) {
    ElMessage.error(getErrorMessage(error, APP_MESSAGES.openFailed))
  }
}

const handleOpenRecent = async (filePath: string) => {
  try {
    const opened = await loadBtFileResult(
      await window.api.openRecentBtFile(filePath),
      flowStore,
      localStore,
      recentStore
    )
    if (opened) router.replace('/editor')
  } catch (error) {
    await recentStore.load()
    ElMessage.error(getErrorMessage(error, APP_MESSAGES.openFailed))
  }
}

const handleNew = async () => {
  try {
    const created = await createNewBtFileResult(
      await window.api.selectNewBtFile(),
      flowStore,
      localStore,
      recentStore
    )
    if (created) router.replace('/editor')
  } catch (error) {
    ElMessage.error(getErrorMessage(error, APP_MESSAGES.newFailed))
  }
}

const handleRemoveRecent = async (filePath: string) => {
  await recentStore.remove(filePath)
}

const formatTime = (time: number) => {
  if (!time) return ''
  return new Date(time).toLocaleString()
}
</script>

<style scoped>
.home-titlebar {
  display: flex;
  align-items: center;
  padding: 0 0 0 12px;
  background: var(--el-bg-color);
  -webkit-app-region: drag;
  user-select: none;
}
.titlebar-label {
  color: var(--ui-text-muted);
  font-size: 12px;
  -webkit-app-region: no-drag;
}
.el-container {
  height: 100%;
  background: var(--el-bg-color-page);
}
.home-main {
  min-height: 0;
  padding: 42px 28px 28px;
}
.home-content {
  display: flex;
  flex-direction: column;
  width: min(100%, 1040px);
  height: 100%;
  margin: 0 auto;
  text-align: left;
}
.welcome-panel {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 28px;
  padding: 28px 32px;
  border: 1px solid color-mix(in srgb, var(--ui-border) 70%, transparent);
  border-radius: 12px;
  background: var(--el-bg-color);
  box-shadow: 0 14px 36px #00000020;
}
.welcome-copy .eyebrow {
  color: var(--home-accent);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.14em;
}
.welcome-copy h1 {
  margin: 8px 0 4px;
  color: var(--ui-text-bright);
  font-size: 25px;
  font-weight: 600;
}
.welcome-copy p,
.section-heading p {
  margin: 0;
  color: var(--home-text-muted);
  font-size: 13px;
}
.header-buttons {
  display: flex;
  flex: 0 0 auto;
  gap: 10px;
}
.header-buttons .el-button {
  min-width: 142px;
  height: 42px;
  margin: 0;
  border-radius: 7px;
  font-weight: 600;
}
.new-project-button {
  color: var(--ui-text-strong);
  border-color: var(--ui-border-strong);
  background: var(--ui-popup-alt);
}
.new-project-button:hover {
  color: var(--ui-text-bright);
  border-color: var(--ui-accent-primary);
  background: var(--ui-popup-hover);
}
.recent-section {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  margin-top: 30px;
}
.section-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 14px;
}
.section-heading h2 {
  margin: 0 0 5px;
  color: var(--ui-text-bright);
  font-size: 18px;
  font-weight: 600;
}
.project-count {
  padding: 5px 10px;
  border: 1px solid var(--ui-border);
  border-radius: 20px;
  color: var(--home-text-muted);
  font-size: 12px;
}
.recent-scrollbar {
  flex: 1;
  min-height: 0;
}
.project-list {
  display: grid;
  gap: 9px;
  padding: 1px 8px 12px 1px;
}
.project-item {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
  padding: 10px 14px;
  border: 1px solid color-mix(in srgb, var(--ui-border) 68%, transparent);
  border-radius: 8px;
  background: var(--el-bg-color);
  cursor: pointer;
  text-align: left;
  transition: border-color 140ms ease, background-color 140ms ease, transform 140ms ease;
}
.project-item:hover,
.project-item:focus-visible {
  border-color: color-mix(in srgb, var(--ui-accent-primary) 65%, var(--ui-border));
  background: var(--el-bg-color-overlay);
  outline: none;
  transform: translateY(-1px);
}
.project-icon {
  display: grid;
  flex: 0 0 34px;
  width: 34px;
  height: 34px;
  place-items: center;
  border-radius: 9px;
  color: var(--home-accent);
  background: color-mix(in srgb, var(--home-accent) 13%, transparent);
  font-size: 18px;
}
.project-main {
  flex: 1;
  min-width: 0;
}
.project-name {
  overflow: hidden;
  color: var(--ui-text-strong);
  font-size: 14px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.project-path {
  overflow: hidden;
  margin-top: 5px;
  color: var(--home-text-muted);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.project-meta {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 14px;
}
.project-time {
  color: var(--ui-text-muted);
  font-size: 12px;
  white-space: nowrap;
}
.remove-button {
  opacity: 0.55;
  color: var(--ui-text-muted);
}
.project-item:hover .remove-button,
.remove-button:focus-visible {
  opacity: 1;
  color: var(--el-color-danger);
}
@media (max-width: 760px) {
  .home-main {
    padding: 24px 16px 16px;
  }
  .welcome-panel {
    align-items: flex-start;
    flex-direction: column;
    padding: 22px;
  }
  .header-buttons {
    width: 100%;
  }
  .header-buttons .el-button {
    flex: 1;
    min-width: 0;
  }
  .project-meta {
    align-items: flex-end;
    flex-direction: column;
    gap: 4px;
  }
}
@media (max-width: 480px) {
  .project-item {
    gap: 10px;
    padding: 11px;
  }
  .project-icon {
    flex-basis: 32px;
    width: 32px;
    height: 32px;
  }
  .project-time {
    font-size: 11px;
  }
}
</style>
