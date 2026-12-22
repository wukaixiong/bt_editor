<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { CopyDocument, Delete, Plus, Search, Rank, FolderOpened } from '@element-plus/icons-vue'
import { ElTree } from 'element-plus'
import Sortable from 'sortablejs'
import { cloneDeep } from 'lodash-es'
import {
  createDecorator,
  createService,
  type ItemCfg,
  type Decorator,
  type Service
} from '@renderer/models'
import { useLocalStore } from '@renderer/stores/localStore'
import { useFlowStore } from '@renderer/stores/flowStore'
import type { BtNode } from '@renderer/types'
import { descFormatter } from '@renderer/utils/util'
import NodeTypeIcon from './components/NodeTypeIcon.vue'
import NodeDetails from './NodeDetails.vue'

type Entry = Decorator | Service
const props = defineProps<{ kind: 'decorator' | 'service'; node: BtNode }>()
const visible = defineModel<boolean>({ required: true })
const local = useLocalStore()
const flow = useFlowStore()
const isDecorator = computed(() => props.kind === 'decorator')
const label = computed(() => (isDecorator.value ? '装饰器' : '服务'))
const catalog = computed(() => (isDecorator.value ? local.decoratorCfgs : local.serviceCfgs))
const entries = computed<Entry[]>(() =>
  isDecorator.value ? props.node.data.decorators : props.node.data.services
)
const query = ref('')
const tree = ref<InstanceType<typeof ElTree>>()
const list = ref<HTMLElement>()
const position = ref(0)
const current = computed(() => entries.value[position.value])
const keys = new WeakMap<Entry, number>()
let sequence = 0
let sortable: Sortable | undefined

function rowKey(entry: Entry) {
  if (!keys.has(entry)) keys.set(entry, ++sequence)
  return keys.get(entry)!
}

watch(query, (value) => tree.value?.filter(value.trim().toLowerCase()))
function matches(value: string, item: ItemCfg) {
  return (
    !value || [item.label, item.name].some((text) => String(text).toLowerCase().includes(value))
  )
}

function commit(index: number) {
  entries.value.forEach((entry, i) => {
    entry.index = i + 1
  })
  position.value = Math.max(0, index)
  flow.commitDataChangeImmediately()
  void nextTick(() => list.value?.children[position.value]?.scrollIntoView({ block: 'nearest' }))
}

function add(item: ItemCfg) {
  if (item.subItem) return
  if (isDecorator.value)
    props.node.data.decorators.push(createDecorator(item, entries.value.length + 1))
  else props.node.data.services.push(createService(item, entries.value.length + 1))
  commit(entries.value.length - 1)
}

function duplicate(index: number) {
  const items = entries.value
  items.splice(index + 1, 0, cloneDeep(items[index]))
  commit(index + 1)
}

function remove(index: number) {
  const items = entries.value
  const previous = current.value
  items.splice(index, 1)
  commit(items.includes(previous) ? items.indexOf(previous) : Math.min(index, items.length - 1))
}

function cleanup() {
  sortable?.destroy()
  sortable = undefined
}
onBeforeUnmount(cleanup)

function resetView() {
  position.value = 0
  query.value = ''
}

function opened() {
  cleanup()
  if (!list.value) return
  sortable = new Sortable(list.value, {
    draggable: '.entry',
    filter: '.actions',
    preventOnFilter: false,
    forceFallback: true,
    fallbackTolerance: 4,
    direction: 'vertical',
    animation: 150,
    onEnd({ item, from, oldIndex, newIndex }) {
      if (oldIndex == null || newIndex == null || oldIndex === newIndex) return
      // 还原 Sortable 移动的 DOM，由 Vue 按新顺序更新列表。
      item.remove()
      from.insertBefore(item, from.children[oldIndex] ?? null)
      const items = entries.value
      const [moved] = items.splice(oldIndex, 1)
      items.splice(newIndex, 0, moved)
      commit(newIndex)
    }
  })
}

function close() {
  cleanup()
  flow.commitDataChangeImmediately()
}
</script>

<template>
  <el-dialog
    v-model="visible"
    class="attachment-dialog"
    width="min(1120px, 96vw)"
    align-center
    destroy-on-close
    :title="label + '配置'"
    @open="resetView"
    @opened="opened"
    @close="close"
  >
    <template #header="{ titleId }">
      <div class="attachment-title" :id="titleId">
        <NodeTypeIcon :icon="node.data.icon" />
        <strong>{{ label }}配置</strong>
        <span
          >{{ node.data.label || node.data.name }} #{{
            flow.getNodePriorityId(node.id) ?? node.id
          }}</span
        >
      </div>
    </template>
    <div class="attachment-layout">
      <aside class="catalog">
        <div class="column-heading">可用{{ label }}</div>
        <el-input
          v-model="query"
          clearable
          :prefix-icon="Search"
          placeholder="搜索名称或标识"
          aria-label="搜索名称或标识"
        />
        <el-scrollbar>
          <el-tree
            ref="tree"
            :data="catalog"
            :props="{ children: 'subItem', label: 'label' }"
            :indent="14"
            :filter-node-method="matches"
            :empty-text="query ? '没有匹配的结果' : '暂无可用配置'"
          >
            <template #default="{ data }">
              <div
                class="catalog-line"
                :title="data.label + ' · ' + data.name"
                @dblclick="add(data)"
              >
                <el-icon v-if="data.subItem"><FolderOpened /></el-icon>
                <NodeTypeIcon v-else :icon="data.icon" />
                <span>{{ data.label || data.name }}</span>
                <button
                  v-if="!data.subItem"
                  class="action"
                  type="button"
                  :aria-label="'添加' + data.label"
                  title="添加"
                  @click.stop="add(data)"
                  @dblclick.stop
                >
                  <Plus />
                </button>
              </div>
            </template>
          </el-tree>
        </el-scrollbar>
      </aside>
      <section class="assigned">
        <div class="column-heading">
          已添加{{ label }} <span>{{ entries.length }}</span>
          <small v-if="entries.length > 1">拖动条目调整顺序</small>
        </div>
        <el-scrollbar>
          <div ref="list">
            <div
              v-for="(entry, i) in entries"
              :key="rowKey(entry)"
              class="entry"
              :class="{ active: current === entry }"
              @click="position = i"
            >
              <Rank class="drag-handle" title="拖动排序" />
              <span class="order">{{ String(i + 1).padStart(2, '0') }}</span>
              <NodeTypeIcon :icon="entry.icon" />
              <button type="button" class="entry-copy" :aria-pressed="current === entry">
                <span class="entry-title"
                  ><strong>{{ entry.label || entry.name }}</strong></span
                >
                <span v-if="entry.description" class="description">{{ descFormatter(entry) }}</span>
              </button>
              <div class="actions">
                <button
                  type="button"
                  class="action"
                  aria-label="复制"
                  title="复制"
                  @click.stop="duplicate(i)"
                >
                  <CopyDocument />
                </button>
                <button
                  type="button"
                  class="action remove"
                  aria-label="移除"
                  title="移除"
                  @click.stop="remove(i)"
                >
                  <Delete />
                </button>
              </div>
            </div>
          </div>
        </el-scrollbar>
        <div v-if="!entries.length" class="empty">
          <strong>尚未添加{{ label }}</strong>
          双击左侧条目或点击加号添加
        </div>
      </section>
      <aside class="inspector">
        <NodeDetails
          v-if="current"
          :key="rowKey(current)"
          :target="{ type: kind, itemIndex: current.index }"
        />
        <div v-else class="empty">添加{{ label }}后可在此编辑属性</div>
      </aside>
    </div>
  </el-dialog>
</template>
<style>
.attachment-dialog {
  &.el-dialog {
    overflow: hidden;
    padding: 0;
    border: 1px solid var(--ui-border);
    border-radius: 0;
    background: var(--ui-panel);
    color: var(--ui-text);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.32);
  }

  .el-dialog__header {
    margin-right: 0;
    display: flex;
    align-items: center;
    box-sizing: border-box;
    height: 36px;
    padding: 0 48px 0 16px;
    background: var(--ui-panel);
    border-bottom: 1px solid var(--ui-border-soft);
    text-align: left;
  }

  .el-dialog__title {
    color: var(--ui-text-subtle);
    font-size: 13px;
    font-weight: 500;
  }

  .el-dialog__headerbtn {
    top: 0;
    right: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    padding: 0;
    border-radius: 0;
    color: var(--ui-text);
    z-index: 2;

    .el-dialog__close {
      color: inherit;
      font-size: 14px;
    }

    &:hover {
      background: var(--control-close-hover);
      color: var(--control-close-text);
    }

    &:focus-visible {
      outline: 1px solid var(--ui-accent-primary);
      outline-offset: -2px;
    }
  }

  .el-dialog__body {
    padding: 0;
    background: var(--ui-panel);
  }
}
</style>
<style scoped>
.attachment-title,
.column-heading,
.catalog-line,
.entry,
.entry-title,
.actions {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.attachment-title {
  font-size: 13px;
  color: var(--ui-text-strong);
}
.attachment-title strong,
.column-heading,
.entry-title strong {
  font-weight: 500;
  white-space: nowrap;
}
.attachment-title span,
.catalog-line span,
.entry-title strong,
.entry-title small {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.attachment-title span {
  padding-left: 12px;
  margin-left: 4px;
  border-left: 1px solid var(--ui-border);
  font-size: 12px;
  color: var(--ui-text-muted);
}
.attachment-layout {
  display: grid;
  grid-template-columns: clamp(180px, 21vw, 246px) minmax(0, 1fr) clamp(260px, 28vw, 300px);
  height: min(76vh, 700px);
  text-align: left;
  background: var(--ui-panel);
  color: var(--ui-text);
  font-size: 13px;
}
.catalog,
.assigned,
.inspector {
  position: relative;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.catalog,
.assigned {
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--ui-border-soft);
}
.column-heading {
  flex: none;
  height: 42px;
  padding: 0 14px;
  color: var(--ui-text-strong);
}
.column-heading span {
  color: var(--ui-accent);
  font-variant-numeric: tabular-nums;
}
.column-heading small {
  margin-left: auto;
  color: var(--ui-text-muted);
  font-weight: 400;
  font-size: 11px;
}
.catalog > .el-input {
  width: auto;
  margin: 0 10px 10px;
  font-size: 12px;
}
.catalog :deep(.el-tree) {
  --el-tree-node-hover-bg-color: var(--ui-popup-alt);
  background: transparent;
  color: var(--ui-text);
  font-size: 13px;
  padding: 0 5px;
}
.catalog :deep(.el-tree-node__content) {
  height: 34px;
  border-radius: 3px;
  padding-right: 4px;
}
.catalog-line {
  flex: 1;
  user-select: none;
}
.catalog-line span {
  flex: 1;
}
.catalog-line > svg,
.entry > svg:not(.drag-handle) {
  flex: none;
  font-size: 14px;
  color: var(--ui-accent);
}
.catalog > .el-scrollbar,
.assigned > .el-scrollbar {
  flex: 1;
  min-height: 0;
}
.entry {
  margin: 0 7px 2px;
  padding: 9px 7px;
  min-height: 36px;
  cursor: grab;
  user-select: none;
  border-radius: 3px;
}
.entry:hover {
  background: var(--ui-popup);
}
.entry.active {
  background: var(--selection-surface);
  box-shadow: inset 2px 0 var(--ui-accent);
}
.entry.sortable-ghost {
  opacity: 0.4;
}
.drag-handle {
  width: 15px;
  flex: none;
  cursor: grab;
  color: var(--ui-text-muted);
}
.order {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--ui-text-muted);
}
.active .order {
  color: var(--ui-accent);
}
.entry-copy,
.action {
  padding: 0;
  border: 0;
  background: transparent;
  font: inherit;
  color: inherit;
  cursor: pointer;
}
.entry-copy {
  cursor: inherit;
  min-width: 0;
  flex: 1;
  text-align: left;
}
.entry-title strong {
  color: var(--ui-text-strong);
}
.entry-title small {
  color: var(--ui-text-muted);
  font-size: 11px;
  max-width: 45%;
}
.description {
  display: block;
  font-size: 12px;
  line-height: 1.5;
  color: var(--ui-text-muted);
  margin-top: 4px;
  overflow-wrap: anywhere;
}
.active .description {
  color: var(--ui-text-subtle);
}
.actions {
  gap: 2px;
}
.action {
  opacity: 0;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 3px;
  color: var(--ui-text-subtle);
}
.action svg {
  width: 15px;
  height: 15px;
}
:is(.entry, .catalog-line):is(:hover, :focus-within) .action,
.el-tree-node:focus > .el-tree-node__content .action {
  opacity: 1;
}
.action:hover {
  background: var(--ui-popup-hover);
  color: var(--ui-text-bright);
}
.remove:hover {
  color: var(--el-color-danger);
}
.empty {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 8px;
  color: var(--ui-text-muted);
  font-size: 12px;
  pointer-events: none;
}
.empty strong {
  color: var(--ui-text-subtle);
  font-weight: 500;
  font-size: 14px;
}
@media (max-width: 820px) {
  .attachment-layout {
    grid-template-columns: 180px minmax(260px, 1fr) 260px;
    overflow-x: auto;
  }
  .column-heading small,
  .entry-title small {
    display: none;
  }
}
</style>
