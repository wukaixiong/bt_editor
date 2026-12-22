<template>
  <div class="editor-toolbar">
    <div v-if="!nativeMenu" class="toolbar-left">
      <el-dropdown trigger="click" popper-class="editor-toolbar-dropdown" @command="handleCommand">
        <button class="toolbar-menu-button" type="button">
          <font-awesome-icon icon="folder-open" />
          <span>文件</span>
          <font-awesome-icon icon="chevron-down" class="chevron-icon" />
        </button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item command="new">
              <div class="dropdown-action">
                <font-awesome-icon icon="file-circle-plus" class="dropdown-icon" />
                <div class="dropdown-text">
                  <span class="dropdown-title">新建</span>
                  <span class="dropdown-desc">创建一个新的行为树文件</span>
                </div>
              </div>
            </el-dropdown-item>
            <el-dropdown-item command="open">
              <div class="dropdown-action">
                <font-awesome-icon icon="folder-open" class="dropdown-icon" />
                <div class="dropdown-text">
                  <span class="dropdown-title">打开</span>
                  <span class="dropdown-desc">选择一个行为树文件</span>
                </div>
              </div>
            </el-dropdown-item>
            <el-dropdown-item command="save">
              <div class="dropdown-action">
                <font-awesome-icon icon="floppy-disk" class="dropdown-icon" />
                <div class="dropdown-text">
                  <span class="dropdown-title">保存</span>
                  <span class="dropdown-desc">写入当前行为树</span>
                </div>
                <span class="dropdown-shortcut">Ctrl S</span>
                <span v-if="saveValidationIssues.length" class="dropdown-validation-count">
                  {{ saveValidationIssues.length }}
                </span>
              </div>
            </el-dropdown-item>
            <el-dropdown-item command="save-as">
              <div class="dropdown-action">
                <font-awesome-icon icon="file-export" class="dropdown-icon" />
                <div class="dropdown-text">
                  <span class="dropdown-title">另存为</span>
                  <span class="dropdown-desc">保存到新文件并继续编辑该文件</span>
                </div>
              </div>
            </el-dropdown-item>
            <div class="dropdown-divider"></div>
            <el-dropdown-item command="home">
              <div class="dropdown-action">
                <font-awesome-icon icon="arrow-left" class="dropdown-icon" />
                <div class="dropdown-text">
                  <span class="dropdown-title">首页</span>
                  <span class="dropdown-desc">返回项目列表</span>
                </div>
              </div>
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>

      <el-dropdown trigger="click" popper-class="editor-toolbar-dropdown" @command="handleCommand">
        <button class="toolbar-menu-button" type="button">
          <font-awesome-icon icon="pen-to-square" />
          <span>编辑</span>
          <font-awesome-icon icon="chevron-down" class="chevron-icon" />
        </button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item command="undo" :disabled="!flowStore.canUndo">
              <div class="dropdown-action">
                <font-awesome-icon icon="rotate-left" class="dropdown-icon" />
                <div class="dropdown-text">
                  <span class="dropdown-title">撤销</span>
                  <span class="dropdown-desc">撤销：{{ flowStore.undoLabel || '上一步操作' }}</span>
                </div>
                <span class="dropdown-shortcut">Ctrl Z</span>
              </div>
            </el-dropdown-item>
            <el-dropdown-item command="redo" :disabled="!flowStore.canRedo">
              <div class="dropdown-action">
                <font-awesome-icon icon="rotate-right" class="dropdown-icon" />
                <div class="dropdown-text">
                  <span class="dropdown-title">重做</span>
                  <span class="dropdown-desc"
                    >重做：{{ flowStore.redoLabel || '刚撤销的操作' }}</span
                  >
                </div>
                <span class="dropdown-shortcut">Ctrl Y</span>
              </div>
            </el-dropdown-item>
            <el-dropdown-item command="reload" :disabled="!localStore.btFilePath">
              <div class="dropdown-action">
                <font-awesome-icon icon="rotate" class="dropdown-icon" />
                <div class="dropdown-text">
                  <span class="dropdown-title">从磁盘重新加载</span>
                  <span class="dropdown-desc">放弃当前修改并重新读取文件</span>
                </div>
              </div>
            </el-dropdown-item>
            <div class="dropdown-divider"></div>
            <el-dropdown-item command="layout">
              <div class="dropdown-action">
                <font-awesome-icon icon="sitemap" class="dropdown-icon" />
                <div class="dropdown-text">
                  <span class="dropdown-title">整理布局</span>
                  <span class="dropdown-desc">重新排列当前树</span>
                </div>
                <span class="dropdown-shortcut">Ctrl L</span>
              </div>
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>

      <el-dropdown trigger="click" popper-class="editor-toolbar-dropdown" @command="handleCommand">
        <button class="toolbar-menu-button" type="button">
          <font-awesome-icon icon="toolbox" />
          <span>工具</span>
          <font-awesome-icon icon="chevron-down" class="chevron-icon" />
        </button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item command="settings">
              <div class="dropdown-action">
                <font-awesome-icon icon="gear" class="dropdown-icon" />
                <div class="dropdown-text">
                  <span class="dropdown-title">设置</span>
                  <span class="dropdown-desc">编辑器选项与偏好</span>
                </div>
              </div>
            </el-dropdown-item>
            <el-dropdown-item command="shortcuts">
              <div class="dropdown-action">
                <font-awesome-icon icon="keyboard" class="dropdown-icon" />
                <div class="dropdown-text">
                  <span class="dropdown-title">键盘快捷键</span>
                  <span class="dropdown-desc">查看所有快捷键</span>
                </div>
                <span class="dropdown-shortcut">?</span>
              </div>
            </el-dropdown-item>
            <div class="dropdown-divider"></div>
            <el-dropdown-item command="devtools">
              <div class="dropdown-action">
                <font-awesome-icon icon="terminal" class="dropdown-icon" />
                <div class="dropdown-text">
                  <span class="dropdown-title">开发者工具</span>
                  <span class="dropdown-desc">打开调试控制台</span>
                </div>
              </div>
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
      <el-dropdown
        trigger="click"
        popper-class="editor-toolbar-dropdown"
        @command="(kind) => editorUiStore.openDocumentation(kind)"
      >
        <button class="toolbar-menu-button" type="button">
          <font-awesome-icon icon="book-open" />
          <span>文档</span>
          <font-awesome-icon icon="chevron-down" class="chevron-icon" />
        </button>
        <template #dropdown
          ><el-dropdown-menu>
            <el-dropdown-item command="decorator">
              <div class="dropdown-action">
                <font-awesome-icon icon="filter" class="dropdown-icon" />
                <div class="dropdown-text">
                  <span class="dropdown-title">装饰器</span>
                  <span class="dropdown-desc">查看装饰器说明</span>
                </div>
              </div>
            </el-dropdown-item>
            <el-dropdown-item command="task">
              <div class="dropdown-action">
                <font-awesome-icon icon="list-check" class="dropdown-icon" />
                <div class="dropdown-text">
                  <span class="dropdown-title">任务节点</span>
                  <span class="dropdown-desc">查看任务节点说明</span>
                </div>
              </div>
            </el-dropdown-item>
            <el-dropdown-item command="service">
              <div class="dropdown-action">
                <font-awesome-icon icon="server" class="dropdown-icon" />
                <div class="dropdown-text">
                  <span class="dropdown-title">服务</span>
                  <span class="dropdown-desc">查看服务说明</span>
                </div>
              </div>
            </el-dropdown-item>
            <el-dropdown-item v-if="editorSettings.developerMode" command="property-types" divided>
              <div class="dropdown-action">
                <font-awesome-icon icon="sliders" class="dropdown-icon" />
                <div class="dropdown-text">
                  <span class="dropdown-title">参数类型</span>
                  <span class="dropdown-desc">查看参数类型定义</span>
                </div>
              </div>
            </el-dropdown-item>
          </el-dropdown-menu></template
        >
      </el-dropdown>
      <el-dropdown
        trigger="click"
        popper-class="editor-toolbar-dropdown"
        @command="handleTraceCommand"
      >
        <button class="toolbar-menu-button" type="button">
          <font-awesome-icon icon="circle-play" />
          <span>轨迹</span>
          <font-awesome-icon icon="chevron-down" class="chevron-icon" />
        </button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item command="open" :disabled="trace.loading">
              <div class="dropdown-action">
                <font-awesome-icon icon="folder-open" class="dropdown-icon" />
                <div class="dropdown-text">
                  <span class="dropdown-title">打开轨迹</span>
                  <span class="dropdown-desc">打开轨迹文件</span>
                </div>
              </div>
            </el-dropdown-item>
            <el-dropdown-item command="live">
              <div class="dropdown-action">
                <font-awesome-icon icon="wifi" class="dropdown-icon" />
                <div class="dropdown-text">
                  <span class="dropdown-title">实时轨迹</span>
                  <span class="dropdown-desc">连接实时轨迹</span>
                </div>
              </div>
            </el-dropdown-item>
            <el-dropdown-item command="demo" :disabled="!trace.manifest">
              <div class="dropdown-action">
                <font-awesome-icon icon="play" class="dropdown-icon" />
                <div class="dropdown-text">
                  <span class="dropdown-title">演示轨迹（模拟）</span>
                  <span class="dropdown-desc">播放当前轨迹</span>
                </div>
              </div>
            </el-dropdown-item>
            <el-dropdown-item command="close" :disabled="!trace.visible">
              <div class="dropdown-action">
                <font-awesome-icon icon="xmark" class="dropdown-icon" />
                <div class="dropdown-text">
                  <span class="dropdown-title">关闭轨迹</span>
                  <span class="dropdown-desc">关闭当前轨迹</span>
                </div>
              </div>
            </el-dropdown-item>
            <el-dropdown-item command="legend" divided>
              <div class="dropdown-action">
                <font-awesome-icon icon="circle-info" class="dropdown-icon" />
                <div class="dropdown-text">
                  <span class="dropdown-title">轨迹说明</span>
                  <span class="dropdown-desc">查看轨迹说明</span>
                </div>
              </div>
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </div>

    <div class="toolbar-title">
      <div class="toolbar-title-row">
        <span class="toolbar-title-main" :title="fileName">{{ fileName }}</span>
        <span class="save-state" :class="{ dirty: flowStore.hasUnsavedChanges }">
          ({{ flowStore.hasUnsavedChanges ? '未保存' : '已保存' }})
        </span>
      </div>
      <div class="toolbar-location">
        <span class="toolbar-title-sub" :title="localStore.workSpace">{{ workspacePath }}</span>
        <el-tooltip content="打开所在文件夹" placement="bottom">
          <button
            class="toolbar-open-folder"
            type="button"
            :disabled="!localStore.btFilePath"
            aria-label="打开当前文件所在文件夹"
            @click="openCurrentFileFolder"
          >
            <font-awesome-icon icon="folder-open" />
          </button>
        </el-tooltip>
      </div>
    </div>
    <span v-if="saveValidationIssues.length" class="save-validation-count">
      <font-awesome-icon icon="triangle-exclamation" />
      ???? {{ saveValidationIssues.length }}
    </span>
    <WindowControls v-if="customWindowChrome" />
  </div>
  <TraceLegend v-model="traceLegendVisible" />
</template>

<script lang="ts" setup>
import { computed, onBeforeUnmount, onMounted, ref, watch, watchEffect } from 'vue'
import { useTraceStore } from '@renderer/stores/traceStore'
import { useVueFlow } from '@vue-flow/core'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { APP_MESSAGES } from '@renderer/constants'
import { useEditorCommands } from '@renderer/composables/useEditorCommands'
import type { useFileOperations } from '@renderer/composables/useFileOperations'
import type { EditorMenuCommand, TraceMenuCommand } from '../../../../shared/ipc'
import TraceLegend from './components/TraceLegend.vue'
import WindowControls from './components/WindowControls.vue'
import { useEditorSettingsStore } from '@renderer/stores/editorSettingsStore'

const props = defineProps<{ fileOperations: ReturnType<typeof useFileOperations> }>()
const nativeMenu = window.api.nativeMenu
const customWindowChrome = window.api.customWindowChrome
let stopMenu: (() => void) | undefined

const router = useRouter()
const trace = useTraceStore()
const editorSettings = useEditorSettingsStore()
const traceLegendVisible = ref(false)

function handleTraceCommand(command: TraceMenuCommand) {
  switch (command) {
    case 'open':
      void trace.openFile()
      break
    case 'live':
      void trace.openLiveSettings()
      break
    case 'demo':
      trace.demo()
      break
    case 'close':
      trace.clear()
      break
    case 'legend':
      traceLegendVisible.value = true
      break
  }
}

const {
  flowStore,
  localStore,
  editorUiStore,
  newBtFile,
  openBtFile,
  saveBtFile,
  saveBtFileAs,
  reloadFromDisk
} = props.fileOperations
const saveValidationIssues = editorUiStore.saveValidationIssues
const vueFlow = useVueFlow('vueFlow')

watch(
  () => editorUiStore.saveValidationFocusRequest,
  (request) => {
    if (!request) return
    vueFlow.removeSelectedElements()
    if (!request.targetType || request.targetType === 'node') {
      const node = vueFlow.findNode(request.nodeId)
      if (node) vueFlow.addSelectedNodes([node])
    }
    void vueFlow.fitView({ nodes: [request.nodeId], maxZoom: 1.8, duration: 180 })
  }
)

const commands = useEditorCommands({})

const workspacePath = computed(() => localStore.workSpace || APP_MESSAGES.noOpenedBtFile)
const fileName = computed(() => {
  if (!localStore.btFilePath) return 'BtEditor'
  return localStore.btFilePath.split(/[\\/]/).pop() || localStore.btFilePath
})

async function openCurrentFileFolder() {
  if (!localStore.btFilePath) return
  try {
    const error = await window.api.openBtFolder(localStore.btFilePath)
    if (error) ElMessage.error(`打开文件夹失败：${error}`)
  } catch (error) {
    ElMessage.error(`打开文件夹失败：${String(error)}`)
  }
}

const handleCommand = async (command: EditorMenuCommand) => {
  switch (command) {
    case 'new':
      await newBtFile()
      break
    case 'open':
      await openBtFile()
      break
    case 'save':
      await saveBtFile()
      break
    case 'save-as':
      await saveBtFileAs()
      break
    case 'reload':
      await reloadFromDisk()
      break
    case 'home':
      router.replace('/home')
      break
    case 'undo':
      commands.undo()
      break
    case 'redo':
      commands.redo()
      break
    case 'layout':
      flowStore.arrangeLayout()
      ElMessage.success(APP_MESSAGES.layoutArranged)
      break
    case 'settings':
      editorUiStore.settingsDialogVisible = true
      break
    case 'shortcuts':
      editorUiStore.toggleShortcutHelp()
      break
    case 'devtools':
      window.api.openDevTools()
      break
  }
}

if (nativeMenu) {
  onMounted(() => {
    stopMenu = window.api.onNativeMenuCommand((item) => {
      if (item.type === 'editor') void handleCommand(item.command)
      else if (item.type === 'documentation') void editorUiStore.openDocumentation(item.kind)
      else handleTraceCommand(item.command)
    })
  })
  onBeforeUnmount(() => stopMenu?.())
  watchEffect(() => {
    void window.api.setNativeMenuState({
      editor: true,
      developerMode: editorSettings.developerMode,
      canUndo: flowStore.canUndo,
      canRedo: flowStore.canRedo,
      openingTrace: trace.loading,
      hasTraceManifest: Boolean(trace.manifest),
      traceVisible: trace.visible
    })
  })
}
</script>

<style scoped>
.editor-toolbar {
  position: relative;
  display: flex;
  align-items: center;
  height: 100%;
  min-width: 0;
  padding: 0 12px;
  gap: 12px;
  box-sizing: border-box;
  background: var(--ui-panel);
  border-bottom: 1px solid var(--ui-popup-alt);
  -webkit-app-region: drag;
  user-select: none;
}

.editor-toolbar :deep(.window-controls) {
  -webkit-app-region: no-drag;
}

.toolbar-menu-button {
  -webkit-app-region: no-drag;
}

.toolbar-left {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  gap: 2px;
  -webkit-app-region: no-drag;
}

.toolbar-menu-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 26px;
  gap: 5px;
  border: 1px solid transparent;
  border-radius: 4px;
  padding: 0 8px;
  color: var(--ui-text-subtle);
  background: transparent;
  font-family: 'Microsoft YaHei', 'PingFang SC', sans-serif;
  font-size: 12px;
  font-weight: 400;
  line-height: 1;
  cursor: pointer;
}

.toolbar-menu-button:hover {
  color: var(--ui-text-bright);
  background: var(--ui-popup-alt);
  border-color: var(--ui-border-strong);
}

.toolbar-menu-button > .svg-inline--fa:not(.chevron-icon) {
  width: 12px;
  height: 12px;
  flex-shrink: 0;
}

.chevron-icon {
  width: 8px;
  opacity: 0.72;
}

.toolbar-title {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  min-width: 0;
  gap: 16px;
}

.toolbar-title-row {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  min-width: 0;
  max-width: 60%;
  gap: 4px;
}

.toolbar-title-main,
.toolbar-title-sub {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  -webkit-app-region: no-drag;
}

.toolbar-location {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 5px;
}

.toolbar-open-folder {
  display: grid;
  place-items: center;
  flex: 0 0 24px;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 1px solid var(--ui-border);
  border-radius: 4px;
  background: var(--ui-popup-alt);
  color: var(--ui-accent);
  font-size: 13px;
  cursor: pointer;
  -webkit-app-region: no-drag;
}

.toolbar-open-folder:hover:not(:disabled) {
  border-color: var(--ui-accent);
  background: color-mix(in srgb, var(--ui-accent) 16%, var(--ui-popup-alt));
  color: var(--ui-text-bright);
}

.toolbar-open-folder:focus-visible {
  outline: 2px solid var(--ui-accent);
  outline-offset: 2px;
}

.toolbar-open-folder:disabled {
  color: var(--ui-text-faint);
  cursor: default;
}

.toolbar-title-main {
  color: var(--ui-text-strong);
  font-size: 13px;
  font-weight: 600;
}

.toolbar-title-sub {
  color: var(--trace-detail-muted);
  font-size: 11px;
}

.save-state {
  flex-shrink: 0;
  color: var(--status-connected);
  font-size: 11px;
  white-space: nowrap;
}

.save-state.dirty {
  color: var(--warning-text);
}

.save-validation-count {
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  gap: 6px;
  padding: 4px 8px;
  border: 1px solid color-mix(in srgb, var(--ui-danger) 70%, var(--ui-border));
  border-radius: 3px;
  background: color-mix(in srgb, var(--ui-danger) 22%, var(--ui-panel));
  color: #f0a39f;
  font: inherit;
  font-size: 11px;
  cursor: default;
}

.save-validation-count:hover {
  background: color-mix(in srgb, var(--ui-danger) 32%, var(--ui-panel));
  color: var(--ui-text-bright);
}

:global(.editor-toolbar-dropdown) {
  border: 1px solid var(--ui-border-strong) !important;
  border-radius: 6px !important;
  background: var(--ui-popup) !important;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.38) !important;
}

:global(.editor-toolbar-dropdown .el-dropdown-menu) {
  min-width: 210px;
  padding: 5px;
  background: transparent;
}

:global(.editor-toolbar-dropdown .el-dropdown-menu__item) {
  min-height: 40px;
  padding: 0;
  border-radius: 5px;
  color: var(--ui-text-subtle);
  font-size: 13px;
}

:global(.editor-toolbar-dropdown .el-dropdown-menu__item:not(.is-disabled):focus),
:global(.editor-toolbar-dropdown .el-dropdown-menu__item:not(.is-disabled):hover) {
  color: var(--ui-text-bright);
  background: var(--ui-popup-alt);
}

:global(.editor-toolbar-dropdown .el-dropdown-menu__item.is-disabled) {
  opacity: 0.45;
}

:global(.editor-toolbar-dropdown .el-popper__arrow::before) {
  background: var(--ui-popup) !important;
  border-color: var(--ui-border-strong) !important;
}

.dropdown-action {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr) auto;
  align-items: center;
  width: 100%;
  gap: 8px;
  padding: 6px 8px;
  box-sizing: border-box;
}

.dropdown-divider {
  height: 1px;
  margin: 4px 7px;
  background: var(--ui-border-soft);
}

.dropdown-icon {
  width: 15px;
  color: var(--status-pending);
}

.dropdown-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 1px;
}

.dropdown-title,
.dropdown-desc {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dropdown-title {
  color: var(--ui-text-strong);
  font-size: 13px;
}

.dropdown-desc {
  color: var(--status-disconnected);
  font-size: 11px;
}

.dropdown-shortcut {
  justify-self: end;
  border: 1px solid var(--ui-border-strong);
  border-radius: 4px;
  padding: 2px 5px;
  color: var(--trace-detail-muted);
  background: var(--ui-panel);
  font-size: 11px;
}

.dropdown-validation-count {
  min-width: 17px;
  padding: 2px 5px;
  border-radius: 9px;
  background: var(--ui-danger);
  color: var(--ui-text-bright);
  font-size: 10px;
  line-height: 1.2;
  text-align: center;
}
</style>
