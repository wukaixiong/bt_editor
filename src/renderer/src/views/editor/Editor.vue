<template>
  <el-container class="editor-layout" :class="{ 'custom-window-chrome': customWindowChrome }">
    <el-header :height="customWindowChrome ? '45px' : '30px'">
      <Menu :file-operations="fileOperations" />
    </el-header>
    <el-container class="editor-content">
      <el-aside class="node-tree-aside" width="230px">
        <MenuTree
          :can-add-attachments="selectionStore.canAddAttachments"
          @add-node="flowStore.addNode"
          @add-decorator="handleAddDecorator"
          @add-service="handleAddService"
        />
      </el-aside>
      <el-main class="editor-main">
        <div class="flow-host">
          <div v-if="pendingConfigSync" class="config-sync-banner" role="status">
            <span>节点配置已更新，当前树有待同步项。</span>
            <el-button size="small" type="primary" @click="openConfigSyncDialog"
              >查看并同步</el-button
            >
          </div>
          <VueFlow
            id="vueFlow"
            v-model:nodes="flowStore.nodes"
            v-model:edges="flowStore.edges"
            :edge-types="edgeTypes"
            class="vue-flow-basic-example"
            :default-zoom="1.5"
            :min-zoom="0.2"
            :max-zoom="4"
            :connection-mode="ConnectionMode.Strict"
            :connection-radius="28"
            tabindex="0"
            @keydown="keyboard.handleKeyDown"
            @click="handleVueFlowClick"
            @node-click="(e) => contextMenu.handleNodeClick(e.node.id, e.event.target)"
            @pane-context-menu="handleCanvasContextMenu"
          >
            <Background bg-color="var(--ui-canvas)" pattern-color="var(--ui-text-muted)" :gap="8" />
            <TreeMiniMap v-if="editorSettings.showMinimap" />
            <Controls v-if="editorSettings.showControls">
              <ControlButton
                title="展开全部子枝"
                aria-label="展开全部子枝"
                :disabled="!hasCollapsedBranches"
                @click.stop="expandAllBranches"
              >
                <font-awesome-icon icon="angles-down" />
              </ControlButton>
            </Controls>

            <template #node-composite="compositeNodeProps">
              <CompositeNode
                v-bind="compositeNodeProps"
                :selected-target="selectionStore.getNodeSelectedTarget(compositeNodeProps.id)"
                :has-children="hasChildren(compositeNodeProps.id)"
                :collapsed="isCollapsed(compositeNodeProps.id)"
                @toggle-branch="toggleBranch(compositeNodeProps.id)"
                @select-target="contextMenu.handleSelectTarget"
                @show-context-menu="contextMenu.handleShowContextMenu"
              />
            </template>
            <template #node-task="taskNodeProps">
              <TaskNode
                v-bind="taskNodeProps"
                :selected-target="selectionStore.getNodeSelectedTarget(taskNodeProps.id)"
                @select-target="contextMenu.handleSelectTarget"
                @show-context-menu="contextMenu.handleShowContextMenu"
              />
            </template>
          </VueFlow>
          <div v-if="flowStore.isLoadingLayout" class="layout-loading-overlay">
            <div class="layout-loading-card">
              <div class="layout-loading-spinner" aria-hidden="true"></div>
              <span>正在加载行为树</span>
            </div>
          </div>
        </div>
      </el-main>
      <el-aside
        class="details-aside"
        :class="{
          collapsed: selectionStore.selectedNode == null && editorSettings.autoHideDetails
        }"
      >
        <div class="details-panel">
          <NodeDetails />
        </div>
      </el-aside>
    </el-container>
    <TracePanel />
  </el-container>

  <NodeContextMenu
    v-model:visible="editorUiStore.contextMenuVisible"
    :position="editorUiStore.contextMenuPosition"
    :node="selectionStore.selectedNode"
    :target="editorUiStore.contextTarget"
    :composite-types="localStore.compositeCfgs"
    :show-copy-node="contextMenu.showCopyContextNode.value"
    :show-select-subtree="contextMenu.showSelectContextSubtree.value"
    :show-delete-subtree="contextMenu.showDeleteContextSubtree.value"
    :can-delete-subtree="contextMenu.canDeleteContextSubtree.value"
    @config-decorator="handleConfigDecorator"
    @config-service="handleConfigService"
    @view-documentation="(kind, name) => editorUiStore.openDocumentation(kind, name)"
    @delete-item="handleDeleteItem"
    @move-item="handleMoveItem"
    @copy-item="handleCopyItem"
    @copy-node="handleCopyNode"
    @select-subtree="handleSelectSubtree"
    @delete-node="editorCommands.deleteNode($event.id)"
    @delete-subtree="handleDeleteSubtree"
    @change-node-type="handleChangeNodeType"
  />

  <AttachmentDialog
    v-if="selectionStore.selectedNode != null"
    v-model="editorUiStore.decoratorDialogVisible"
    kind="decorator"
    :node="selectionStore.selectedNode"
  />

  <AttachmentDialog
    v-if="selectionStore.selectedNode != null"
    v-model="editorUiStore.serviceDialogVisible"
    kind="service"
    :node="selectionStore.selectedNode"
  />

  <ShortcutHelp
    :visible="editorUiStore.shortcutHelpVisible"
    @close="editorUiStore.shortcutHelpVisible = false"
  />

  <SettingsDialog
    :visible="editorUiStore.settingsDialogVisible"
    @close="editorUiStore.settingsDialogVisible = false"
  />

  <el-dialog
    :model-value="savePromptVisible"
    :title="APP_MESSAGES.unsavedConfirmTitle"
    width="min(420px, calc(100vw - 32px))"
    append-to-body
    align-center
    :close-on-click-modal="false"
    @close="finishSavePrompt('cancel')"
  >
    {{ APP_MESSAGES.unsavedConfirmMessage }}
    <template #footer>
      <el-button @click="finishSavePrompt('cancel')">取消</el-button>
      <el-button @click="finishSavePrompt('discard')">不保存</el-button>
      <el-button type="primary" @click="finishSavePrompt('save')">保存</el-button>
    </template>
  </el-dialog>

  <ConfigSyncDialog
    :visible="configSyncDialogVisible"
    :plan="pendingConfigSyncPlan"
    @update:visible="configSyncDialogVisible = $event"
    @apply="applyPendingConfigSync"
    @defer="deferConfigSync"
  />

  <teleport to="body">
    <div
      v-if="editorUiStore.canvasMenuVisible"
      class="canvas-context-menu"
      :style="{
        left: editorUiStore.canvasMenuPosition.x + 'px',
        top: editorUiStore.canvasMenuPosition.y + 'px'
      }"
      @click.stop
    >
      <div class="canvas-menu-item" @click="handleArrangeLayoutFromMenu">
        <font-awesome-icon icon="sitemap" class="canvas-menu-icon" />
        <span>整理布局</span>
        <span class="canvas-menu-shortcut">Ctrl L</span>
      </div>
      <div
        class="canvas-menu-item"
        :class="{ disabled: !localStore.btFilePath }"
        @click="handleReloadFromCanvasMenu"
      >
        <font-awesome-icon icon="rotate" class="canvas-menu-icon" />
        <span>从磁盘重新加载</span>
      </div>
    </div>
  </teleport>
</template>

<script lang="ts" setup>
import { nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { useFileOperations } from '@renderer/composables/useFileOperations'
import { Background } from '@vue-flow/background'
import { ControlButton, Controls } from '@vue-flow/controls'
import { ConnectionMode, VueFlow, useVueFlow } from '@vue-flow/core'
import { ElMessage } from 'element-plus'
import { APP_MESSAGES } from '@renderer/constants'
import { useBranchVisibility } from '@renderer/composables/useBranchVisibility'
import { useEditorCommands, type MoveDirection } from '@renderer/composables/useEditorCommands'
import { useEditorContextMenu } from '@renderer/composables/useEditorContextMenu'
import { useEditorKeyboard } from '@renderer/composables/useEditorKeyboard'
import type { DecoratorCfg, ServiceCfg } from '@renderer/models'
import { useEditorSettingsStore } from '@renderer/stores/editorSettingsStore'
import { useEditorUiStore } from '@renderer/stores/editorUiStore'
import { useFlowStore } from '@renderer/stores/flowStore'
import { useLocalStore } from '@renderer/stores/localStore'
import { useSelectionStore, type NodePartTarget } from '@renderer/stores/selectionStore'
import type { BtNode } from '@renderer/types'
import type { WorkspaceConfigs } from '@renderer/infrastructure/configLoader'
import { planConfigSync, type ConfigSyncPlan } from '@renderer/infrastructure/configSync'
import CompositeNode from './components/CompositeNode.vue'
import ConfigSyncDialog from './components/ConfigSyncDialog.vue'
import NodeContextMenu from './components/NodeContextMenu.vue'
import TaskNode from './components/TaskNode.vue'
import TreeMiniMap from './components/TreeMiniMap.vue'
import AttachmentDialog from './AttachmentDialog.vue'
import Menu from './Menu.vue'
import NodeDetails from './NodeDetails.vue'
import MenuTree from './NodeTree.vue'
import ShortcutHelp from './components/ShortcutHelp.vue'
import SettingsDialog from './components/SettingsDialog.vue'
import TracePanel from './TracePanel.vue'
import CustomEdge from './components/CustomEdge.vue'

const flowStore = useFlowStore()
const customWindowChrome = window.api.customWindowChrome
const localStore = useLocalStore()
const selectionStore = useSelectionStore()
const editorUiStore = useEditorUiStore()
const editorSettings = useEditorSettingsStore()
const edgeTypes = { default: CustomEdge }
const contextMenu = useEditorContextMenu()
const { hasChildren, isCollapsed, hasCollapsedBranches, toggleBranch, expandAllBranches } =
  useBranchVisibility()

const vueFlowInstance = useVueFlow('vueFlow')
flowStore.setVueFlow(vueFlowInstance)

const CANVAS_MENU_WIDTH = 160
const CANVAS_MENU_HEIGHT = 80
const CANVAS_MENU_PADDING = 8

function getCanvasMenuPosition(event: MouseEvent) {
  const maxX = Math.max(
    CANVAS_MENU_PADDING,
    window.innerWidth - CANVAS_MENU_WIDTH - CANVAS_MENU_PADDING
  )
  const maxY = Math.max(
    CANVAS_MENU_PADDING,
    window.innerHeight - CANVAS_MENU_HEIGHT - CANVAS_MENU_PADDING
  )

  return {
    x: Math.min(event.clientX, maxX),
    y: Math.min(event.clientY, maxY)
  }
}

function handleCanvasContextMenu(event: MouseEvent) {
  event.preventDefault()
  const position = getCanvasMenuPosition(event)
  editorUiStore.showCanvasMenuAt(position.x, position.y)
  setTimeout(() => {
    document.addEventListener('click', closeCanvasMenu)
    document.addEventListener('contextmenu', closeCanvasMenu)
  }, 0)
}

function closeCanvasMenu() {
  editorUiStore.hideCanvasMenu()
  document.removeEventListener('click', closeCanvasMenu)
  document.removeEventListener('contextmenu', closeCanvasMenu)
}

function handleArrangeLayoutFromMenu() {
  closeCanvasMenu()
  arrangeLayout()
}

async function handleReloadFromCanvasMenu() {
  closeCanvasMenu()
  if (!localStore.btFilePath) return
  await reloadFromDisk()
}

let cleanupBeforeClose: (() => void) | null = null
let cleanupConfigUpdated: (() => void) | null = null
let configUpdate = 0
let confirmingClose = false
const configSyncDialogVisible = ref(false)
const pendingConfigSync = shallowRef<{ workspace: string; configs: WorkspaceConfigs } | null>(null)
const pendingConfigSyncPlan = shallowRef<ConfigSyncPlan | null>(null)
const fileOperations = useFileOperations()
const { confirmUnsavedChanges, saveBtFile, reloadFromDisk, savePromptVisible, finishSavePrompt } =
  fileOperations

function clearPendingConfigSync() {
  pendingConfigSync.value = null
  pendingConfigSyncPlan.value = null
  configSyncDialogVisible.value = false
}

watch(
  () => flowStore.documentVersion,
  () => {
    clearPendingConfigSync()
  }
)

watch(
  () => localStore.workSpace,
  (workspace) => {
    if (pendingConfigSync.value && pendingConfigSync.value.workspace !== workspace) {
      clearPendingConfigSync()
    }
  }
)

onBeforeRouteLeave(async () => {
  if (!(await confirmUnsavedChanges())) return false
  return window.api.closeDocumentation()
})

onMounted(() => {
  cleanupConfigUpdated = window.api.onNodeConfigUpdated((workspace) => {
    void handleConfigUpdated(workspace)
  })
  cleanupBeforeClose = window.api.onBeforeClose(async () => {
    if (confirmingClose) return
    confirmingClose = true
    let allowed = false
    try {
      if (!(await confirmUnsavedChanges())) return
      allowed = await window.api.closeDocumentation()
    } finally {
      confirmingClose = false
      if (allowed) window.api.confirmClose()
      else window.api.cancelClose()
    }
  })
})

async function syncPlanIntoTree(plan: ConfigSyncPlan, configs: WorkspaceConfigs) {
  const active = document.activeElement
  if (active instanceof HTMLElement) active.blur()
  await nextTick()
  flowStore.applyConfigSync(plan.nodes, configs)
}

function refreshPendingConfigPlan() {
  const pending = pendingConfigSync.value
  if (!pending) return null
  const plan = planConfigSync(flowStore.nodes, pending.configs)
  pendingConfigSyncPlan.value = plan
  if (!plan.changes.length) {
    clearPendingConfigSync()
    return null
  }
  return plan
}

function openConfigSyncDialog() {
  if (!refreshPendingConfigPlan()) return
  configSyncDialogVisible.value = true
}

function deferConfigSync() {
  configSyncDialogVisible.value = false
  ElMessage.info('可稍后点击画布上方的“查看并同步”完成配置同步')
}

async function applyPendingConfigSync() {
  const pending = pendingConfigSync.value
  if (!pending) return
  const plan = planConfigSync(flowStore.nodes, pending.configs)
  if (!plan.changes.length) {
    clearPendingConfigSync()
    return
  }
  configSyncDialogVisible.value = false
  await syncPlanIntoTree(plan, pending.configs)
  if (pendingConfigSync.value !== pending) {
    // 同步期间文档窗口又写入了新配置，保留新计划并继续提示。
    configSyncDialogVisible.value = pendingConfigSyncPlan.value != null
    return
  }
  clearPendingConfigSync()
  ElMessage.success('节点配置已同步到当前树')
}

async function handleConfigUpdated(workspace: string) {
  if (localStore.workSpace !== workspace) return
  const update = ++configUpdate
  const documentVersion = flowStore.documentVersion
  try {
    const configs = await localStore.loadWorkspaceConfigs(workspace)
    if (
      update !== configUpdate ||
      localStore.workSpace !== workspace ||
      documentVersion !== flowStore.documentVersion
    )
      return
    localStore.applyWorkspaceConfigs(workspace, configs)
    const plan = planConfigSync(flowStore.nodes, configs)
    if (!plan.changes.length) {
      if (pendingConfigSync.value?.workspace === workspace) clearPendingConfigSync()
      return
    }
    if (!plan.requiresReview) {
      clearPendingConfigSync()
      await syncPlanIntoTree(plan, configs)
      ElMessage.info('节点配置已更新，已自动同步当前树')
      return
    }
    const alreadyDeferred =
      pendingConfigSync.value?.workspace === workspace && !configSyncDialogVisible.value
    pendingConfigSync.value = { workspace, configs }
    pendingConfigSyncPlan.value = plan
    if (alreadyDeferred) {
      ElMessage.info('节点配置已再次更新，画布上方的同步入口已刷新')
    } else {
      configSyncDialogVisible.value = true
    }
  } catch (error) {
    if (
      update === configUpdate &&
      localStore.workSpace === workspace &&
      documentVersion === flowStore.documentVersion
    ) {
      ElMessage.warning(`配置已写入，但节点库刷新失败：${String(error)}`)
    }
  }
}

onBeforeUnmount(() => {
  cleanupBeforeClose?.()
  configUpdate++
  cleanupConfigUpdated?.()
  document.removeEventListener('click', closeCanvasMenu)
  document.removeEventListener('contextmenu', closeCanvasMenu)
})

function arrangeLayout() {
  flowStore.arrangeLayout()
  ElMessage.success(APP_MESSAGES.layoutArranged)
}

const editorCommands = useEditorCommands({
  clearTransientUi: editorUiStore.clearTransientUi
})

const keyboard = useEditorKeyboard({
  onSave: saveBtFile,
  onArrangeLayout: arrangeLayout,
  onUndo: () => editorCommands.undo(),
  onRedo: () => editorCommands.redo(),
  onCopy: () => editorCommands.copySelectedTarget(),
  onPaste: () => editorCommands.pasteClipboard(),
  onDelete: () => {
    if (editorCommands.deleteSelectedItem()) return true
    return editorCommands.deleteSelectedNode()
  },
  onToggleHelp: editorUiStore.toggleShortcutHelp,
  isModalOpen: () => savePromptVisible.value
})

function handleVueFlowClick(event: MouseEvent) {
  editorUiStore.hideContextMenu()
  editorUiStore.hideCanvasMenu()

  const target = event.target
  if (target instanceof Element && target.closest('.vue-flow__node')) return

  editorUiStore.clearEditorSelection()
}

function handleConfigDecorator(node: BtNode) {
  selectionStore.selectNodePart(node.id, { type: 'node' })
  editorUiStore.openDecoratorDialog()
}

function handleConfigService(node: BtNode) {
  selectionStore.selectNodePart(node.id, { type: 'node' })
  editorUiStore.openServiceDialog()
}

function handleAddDecorator(item: DecoratorCfg) {
  editorCommands.addDecorator(item)
}

function handleAddService(item: ServiceCfg) {
  editorCommands.addService(item)
}

function handleDeleteItem(node: BtNode, target: NodePartTarget) {
  editorCommands.deleteItem(node, target)
}

function handleMoveItem(node: BtNode, target: NodePartTarget, direction: MoveDirection) {
  const nextItemIndex = editorCommands.moveItem(node, target, direction)
  if (nextItemIndex !== false) {
    editorUiStore.setContextTarget({
      type: target.type,
      itemIndex: nextItemIndex
    })
  }
}

function handleCopyItem(node: BtNode, target: NodePartTarget) {
  editorCommands.copyTarget(node, target)
}

function handleCopyNode(node: BtNode) {
  editorCommands.copyNodeOnly(node)
}

function handleSelectSubtree(node: BtNode) {
  editorCommands.selectSubtree(node)
}

function handleDeleteSubtree(node: BtNode) {
  editorCommands.deleteSubtree(node)
}

function handleChangeNodeType(node: BtNode, newCfg: { name: string; label: string; icon: string }) {
  editorCommands.changeNodeType(node, newCfg)
}
</script>

<style>
.editor-layout {
  height: 100%;
  overflow: hidden;
}

.editor-content {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.editor-main {
  min-height: 0;
  overflow: hidden;
}

.node-tree-aside {
  min-height: 0;
  overflow: hidden;
  background-color: var(--ui-panel);
}

@media (max-width: 1000px) {
  .editor-layout:has(> .trace-panel) .vue-flow__minimap {
    display: none;
  }
}

.editor-main,
.el-main {
  padding: 0;
  margin: 0;
}

.flow-host {
  position: relative;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.config-sync-banner {
  position: absolute;
  top: 12px;
  left: 50%;
  z-index: 15;
  display: flex;
  align-items: center;
  gap: 12px;
  max-width: calc(100% - 32px);
  padding: 8px 12px;
  border: 1px solid var(--el-color-warning-light-5);
  border-radius: 0;
  background: var(--el-bg-color-overlay, var(--ui-panel));
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
  color: var(--el-text-color-primary);
  font-size: 13px;
  transform: translateX(-50%);
}

.config-sync-banner span {
  white-space: nowrap;
}

.layout-loading-overlay {
  position: absolute;
  inset: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--ui-canvas);
  color: var(--ui-text-subtle);
  pointer-events: all;
}

.layout-loading-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 20px;
  border: 1px solid var(--ui-border);
  border-radius: 0;
  background: rgba(37, 37, 38, 0.96);
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.35);
  font-size: 14px;
}

.layout-loading-spinner {
  width: 16px;
  height: 16px;
  border: 2px solid rgba(255, 255, 255, 0.28);
  border-top-color: var(--ui-accent-primary);
  border-radius: 50%;
  animation: layout-loading-spin 0.8s linear infinite;
}

@keyframes layout-loading-spin {
  to {
    transform: rotate(360deg);
  }
}

.el-header {
  padding: 0;
  flex-shrink: 0;
}

.el-menu {
  padding: 0;
  margin: 0;
  height: 100%;
  border-right: solid 0;
}

.el-aside.details-aside {
  position: relative;
  flex-shrink: 0;
  flex-basis: 280px;
  width: 280px;
  max-width: 280px;
  height: 100%;
  min-height: 0;
  overflow: hidden !important;
  border-left: 1px solid var(--ui-popup);
  background: var(--ui-panel);
  transition:
    width 0.2s ease,
    max-width 0.2s ease,
    flex-basis 0.2s ease,
    border-left-color 0.2s ease;
}

.details-panel {
  height: 100%;
  width: 100%;
  transition:
    transform 0.2s ease,
    opacity 0.2s ease;
  transform: translateX(0);
  opacity: 1;
}

.el-aside.details-aside.collapsed {
  width: 0 !important;
  max-width: 0 !important;
  flex-basis: 0 !important;
  pointer-events: none;
  border-left-color: transparent;
}

.el-aside.details-aside.collapsed .details-panel {
  transform: translateX(100%);
  opacity: 0;
}

.vue-flow__node.selectable.selected {
  border: 0;
}

.canvas-context-menu {
  position: fixed;
  z-index: 9999;
  pointer-events: auto;
  min-width: 160px;
  background-color: var(--ui-popup);
  border: 1px solid var(--ui-popup-border);
  border-radius: 0;
  padding: 4px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5);
}

.canvas-menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  cursor: pointer;
  border-radius: 4px;
  color: var(--ui-text);
  font-size: 13px;
}

.canvas-menu-item:hover {
  background-color: var(--ui-accent-solid);
  color: var(--ui-text-bright);
}

.canvas-menu-item.disabled {
  color: var(--ui-text-faint);
  cursor: not-allowed;
}

.canvas-menu-item.disabled:hover {
  background: transparent;
  color: var(--ui-text-faint);
}

.canvas-menu-icon {
  width: 16px;
  display: inline-flex;
  justify-content: center;
  color: var(--ui-text);
}

.canvas-menu-item:hover .canvas-menu-icon {
  color: var(--ui-text-bright);
}

.canvas-menu-shortcut {
  margin-left: auto;
  padding-left: 24px;
  font-size: 11px;
  color: var(--ui-text-faint);
}

.canvas-menu-item:hover .canvas-menu-shortcut {
  color: var(--ui-text-muted);
}
</style>
