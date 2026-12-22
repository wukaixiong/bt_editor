<template>
  <teleport to="body">
    <div
      v-if="visible"
      class="node-context-menu"
      :style="{ left: position.x + 'px', top: position.y + 'px' }"
      @click.stop
    >
      <div class="menu-content">
        <template v-if="documentationTarget">
          <div class="menu-item" @click="handleViewDocumentation">
            <el-icon class="menu-icon"><Reading /></el-icon>
            <span>查看文档</span>
          </div>
          <div class="menu-divider"></div>
        </template>
        <template v-if="target?.type === 'decorator'">
          <div class="menu-item" @click="handleConfigDecorator">
            <NodeTypeIcon :icon="ICON_DECORATOR" class="menu-icon" />
            <span>编辑装饰器</span>
          </div>
          <div class="menu-item" @click="handleCopyItem">
            <font-awesome-icon icon="copy" class="menu-icon" />
            <span>复制装饰器</span>
          </div>
          <div class="menu-divider"></div>
          <div class="menu-item" :class="{ disabled: !canMoveUp }" @click="handleMoveItem('up')">
            <font-awesome-icon icon="arrow-up" class="menu-icon" />
            <span>上移</span>
          </div>
          <div
            class="menu-item"
            :class="{ disabled: !canMoveDown }"
            @click="handleMoveItem('down')"
          >
            <font-awesome-icon icon="arrow-down" class="menu-icon" />
            <span>下移</span>
          </div>
          <div class="menu-divider"></div>
          <div class="menu-item danger" @click="handleDeleteItem">
            <font-awesome-icon icon="trash" class="menu-icon" />
            <span>移除装饰器</span>
          </div>
        </template>

        <template v-else-if="target?.type === 'service'">
          <div class="menu-item" @click="handleConfigService">
            <NodeTypeIcon :icon="ICON_SERVICE" class="menu-icon" />
            <span>编辑服务</span>
          </div>
          <div class="menu-item" @click="handleCopyItem">
            <font-awesome-icon icon="copy" class="menu-icon" />
            <span>复制服务</span>
          </div>
          <div class="menu-divider"></div>
          <div class="menu-item" :class="{ disabled: !canMoveUp }" @click="handleMoveItem('up')">
            <font-awesome-icon icon="arrow-up" class="menu-icon" />
            <span>上移</span>
          </div>
          <div
            class="menu-item"
            :class="{ disabled: !canMoveDown }"
            @click="handleMoveItem('down')"
          >
            <font-awesome-icon icon="arrow-down" class="menu-icon" />
            <span>下移</span>
          </div>
          <div class="menu-divider"></div>
          <div class="menu-item danger" @click="handleDeleteItem">
            <font-awesome-icon icon="trash" class="menu-icon" />
            <span>移除服务</span>
          </div>
        </template>

        <template v-else>
          <div v-if="showCopyNode" class="menu-item" @click="handleCopyNode">
            <font-awesome-icon icon="copy" class="menu-icon" />
            <span>复制节点</span>
          </div>
          <div class="menu-item" @click="handleCopyItem">
            <font-awesome-icon icon="copy" class="menu-icon" />
            <span>{{ copyNodeLabel }}</span>
          </div>
          <div
            v-if="
              node?.type === BtNodeType.composite && compositeTypes && compositeTypes.length > 1
            "
            class="menu-item has-submenu"
            @click.stop
          >
            <font-awesome-icon icon="right-left" class="menu-icon" />
            <span>更改节点类型</span>
            <div class="submenu">
              <div
                v-for="cfg in compositeTypes"
                :key="cfg.name"
                class="submenu-item"
                @click="handleChangeNodeType(cfg)"
              >
                <NodeTypeIcon :icon="cfg.icon" class="menu-icon" />
                <span>{{ cfg.label }}</span>
              </div>
            </div>
          </div>
          <div class="menu-divider"></div>
          <div class="menu-item" @click="handleConfigDecorator">
            <NodeTypeIcon :icon="ICON_DECORATOR" class="menu-icon" />
            <span>添加/配置装饰器</span>
          </div>
          <div class="menu-item" @click="handleConfigService">
            <NodeTypeIcon :icon="ICON_SERVICE" class="menu-icon" />
            <span>添加/配置服务</span>
          </div>
          <div v-if="showSelectSubtree" class="menu-divider"></div>
          <div v-if="showSelectSubtree" class="menu-item" @click="handleSelectSubtree">
            <font-awesome-icon icon="object-group" class="menu-icon" />
            <span>选择子树</span>
          </div>
          <div v-if="showDeleteSubtree" class="menu-divider"></div>
          <div
            v-if="showDeleteSubtree"
            class="menu-item danger"
            :class="{ disabled: !canDeleteSubtree }"
            @click="handleDeleteSubtree"
          >
            <font-awesome-icon icon="trash" class="menu-icon" />
            <span>删除子树</span>
          </div>
          <template v-if="node?.type === BtNodeType.task && target?.type === 'node'">
            <div class="menu-divider"></div>
            <div class="menu-item danger" @click="handleDeleteNode">
              <font-awesome-icon icon="trash" class="menu-icon" />
              <span>删除节点</span>
            </div>
          </template>
        </template>
      </div>
    </div>
  </teleport>
</template>

<script lang="ts" setup>
import { computed, onBeforeUnmount, watch } from 'vue'
import { Reading } from '@element-plus/icons-vue'
import type { DocumentKind } from '../../../../../shared/nodeConfig'
import { BtNodeType, ICON_DECORATOR, ICON_SERVICE } from '@renderer/constants'
import type { BtNode } from '@renderer/types'
import NodeTypeIcon from './NodeTypeIcon.vue'

interface Position {
  x: number
  y: number
}

type Node = BtNode

interface ContextTarget {
  type: 'node' | 'decorator' | 'service'
  itemIndex?: number
}

type MoveDirection = 'up' | 'down'

const props = defineProps<{
  visible: boolean
  position: Position
  node: Node | null
  target: ContextTarget | null
  compositeTypes?: { name: string; label: string; icon: string }[]
  showCopyNode?: boolean
  showSelectSubtree?: boolean
  showDeleteSubtree?: boolean
  canDeleteSubtree?: boolean
}>()

const emit = defineEmits<{
  'update:visible': [value: boolean]
  'config-decorator': [node: Node]
  'config-service': [node: Node]
  'view-documentation': [kind: DocumentKind, name: string]
  'delete-item': [node: Node, target: ContextTarget]
  'move-item': [node: Node, target: ContextTarget, direction: MoveDirection]
  'copy-item': [node: Node, target: ContextTarget]
  'copy-node': [node: Node]
  'select-subtree': [node: Node]
  'delete-subtree': [node: Node]
  'delete-node': [node: Node]
  'change-node-type': [node: Node, config: { name: string; label: string; icon: string }]
}>()

const targetList = computed(() => {
  if (!props.node || !props.target) return []
  if (props.target.type === 'decorator') return props.node.data.decorators
  if (props.target.type === 'service') return props.node.data.services
  return []
})

const targetPosition = computed(() => {
  if (props.target?.itemIndex == null) return -1
  return targetList.value.findIndex(
    (item: { index: number }) => item.index === props.target?.itemIndex
  )
})

const canMoveUp = computed(() => targetPosition.value > 0)
const documentationTarget = computed<{ kind: DocumentKind; name: string } | null>(() => {
  if (!props.node || !props.target) return null
  if (props.target.type === 'node') {
    return props.node.type === BtNodeType.task ? { kind: 'task', name: props.node.data.name } : null
  }
  const item = targetList.value[targetPosition.value]
  return item ? { kind: props.target.type, name: item.name } : null
})

const handleViewDocumentation = () => {
  const target = documentationTarget.value
  if (!target) return
  emit('update:visible', false)
  emit('view-documentation', target.kind, target.name)
}

const canMoveDown = computed(() => {
  return targetPosition.value >= 0 && targetPosition.value < targetList.value.length - 1
})
const copyNodeLabel = computed(() => {
  return props.node?.type === BtNodeType.composite ? '复制子树' : '复制节点'
})

const handleConfigDecorator = () => {
  if (props.node) {
    emit('config-decorator', props.node)
    emit('update:visible', false)
  }
}

const handleConfigService = () => {
  if (props.node) {
    emit('config-service', props.node)
    emit('update:visible', false)
  }
}

const handleDeleteItem = () => {
  if (props.node && props.target) {
    emit('delete-item', props.node, props.target)
    emit('update:visible', false)
  }
}

const handleMoveItem = (direction: MoveDirection) => {
  if (!props.node || !props.target) return
  if (direction === 'up' && !canMoveUp.value) return
  if (direction === 'down' && !canMoveDown.value) return

  emit('move-item', props.node, props.target, direction)
  emit('update:visible', false)
}

const handleCopyItem = () => {
  if (!props.node || !props.target) return

  emit('copy-item', props.node, props.target)
  emit('update:visible', false)
}

const handleCopyNode = () => {
  if (!props.node) return

  emit('copy-node', props.node)
  emit('update:visible', false)
}

const handleChangeNodeType = (cfg: { name: string; label: string; icon: string }) => {
  if (!props.node) return

  emit('change-node-type', props.node, cfg)
  emit('update:visible', false)
}

const handleSelectSubtree = () => {
  if (!props.node) return

  emit('select-subtree', props.node)
  emit('update:visible', false)
}

const handleDeleteSubtree = () => {
  if (!props.node || !props.canDeleteSubtree) return

  emit('delete-subtree', props.node)
  emit('update:visible', false)
}

const handleDeleteNode = () => {
  if (props.node?.type !== BtNodeType.task || props.target?.type !== 'node') return

  emit('delete-node', props.node)
  emit('update:visible', false)
}

let pendingTimer: ReturnType<typeof setTimeout> | null = null

watch(
  () => props.visible,
  (newVal) => {
    if (newVal) {
      pendingTimer = setTimeout(() => {
        pendingTimer = null
        document.addEventListener('click', closeMenu)
      }, 0)
    } else {
      if (pendingTimer) {
        clearTimeout(pendingTimer)
        pendingTimer = null
      }
      document.removeEventListener('click', closeMenu)
    }
  }
)

onBeforeUnmount(() => {
  if (pendingTimer) {
    clearTimeout(pendingTimer)
    pendingTimer = null
  }
  document.removeEventListener('click', closeMenu)
})

const closeMenu = () => {
  emit('update:visible', false)
}
</script>

<style scoped>
.node-context-menu {
  position: fixed;
  z-index: 9999;
  pointer-events: auto;
}

.menu-content {
  display: flex;
  flex-direction: column;
  min-width: 140px;
  background-color: var(--ui-popup);
  border: 1px solid var(--ui-popup-border);
  border-radius: 0;
  padding: 4px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5);
}

.menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  cursor: pointer;
  border-radius: 4px;
  transition: background-color 0.2s;
  color: var(--ui-text);
  font-size: 13px;
}

.menu-item:hover {
  background-color: var(--ui-accent-solid);
  color: var(--ui-text-bright);
}

.menu-divider {
  height: 1px;
  margin: 4px 6px;
  background-color: var(--ui-popup-border);
}

.menu-item.disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.menu-item.disabled:hover {
  background-color: transparent;
  color: var(--ui-text);
}

.menu-item.danger:hover {
  background-color: var(--ui-danger);
}

.menu-item.danger.disabled:hover {
  background-color: transparent;
  color: var(--ui-text);
}

.menu-item:active {
  background-color: var(--ui-accent-hover);
}

.menu-icon {
  width: 16px;
  display: inline-flex;
  justify-content: center;
  color: var(--ui-text);
}

.menu-item:hover .menu-icon {
  color: var(--ui-text-bright);
}

.menu-item.disabled:hover .menu-icon {
  color: var(--ui-text);
}

.has-submenu {
  position: relative;
}

.submenu {
  display: none;
  position: absolute;
  left: 100%;
  top: -4px;
  min-width: 160px;
  background-color: var(--ui-popup);
  border: 1px solid var(--ui-popup-border);
  border-radius: 0;
  padding: 4px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5);
  z-index: 10;
}

.has-submenu:hover .submenu {
  display: block;
}

.submenu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  cursor: pointer;
  border-radius: 4px;
  color: var(--ui-text);
  font-size: 13px;
  white-space: nowrap;
}

.submenu-item:hover {
  background-color: var(--ui-accent-solid);
  color: var(--ui-text-bright);
}

.submenu-item:hover .menu-icon {
  color: var(--ui-text-bright);
}
</style>
