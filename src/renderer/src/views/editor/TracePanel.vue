<template>
  <section
    v-if="trace.visible"
    ref="panel"
    class="trace-panel"
    :class="{ 'is-resizing': resizing }"
    :style="{ height: `${panelHeight}px` }"
    aria-label="轨迹回放"
  >
    <div
      class="trace-resizer"
      role="separator"
      tabindex="0"
      aria-label="调整轨迹面板高度"
      aria-orientation="horizontal"
      :aria-valuemin="minHeight"
      :aria-valuemax="maxHeight"
      :aria-valuenow="panelHeight"
      title="调整轨迹面板高度"
      @pointerdown="startResize"
      @pointermove="moveResize"
      @pointerup="stopResize"
      @pointercancel="stopResize"
      @lostpointercapture="stopResize"
      @keydown="resizeWithKeyboard"
      @dblclick="resetHeight"
    ></div>
    <div class="trace-toolbar">
      <strong>轨迹</strong>
      <el-tooltip content="实时连接"
        ><el-button :icon="Connection" link aria-label="实时连接" @click="trace.openLiveSettings()"
      /></el-tooltip>
      <el-tooltip v-if="liveActive" content="断开实时连接"
        ><el-button
          :icon="SwitchButton"
          link
          aria-label="断开实时连接"
          @click="trace.disconnectLive"
      /></el-tooltip>
      <el-tooltip v-if="trace.liveChoices.length" content="跟随最新事件"
        ><el-button
          :icon="Position"
          link
          aria-label="跟随最新事件"
          :class="{ following: trace.liveFollowing }"
          @click="trace.followLive"
      /></el-tooltip>
      <el-tooltip content="打开轨迹"
        ><el-button
          :icon="FolderOpened"
          link
          aria-label="打开轨迹"
          :loading="trace.loading"
          @click="trace.openFile"
      /></el-tooltip>
      <el-tooltip content="保存轨迹"
        ><el-button
          :icon="Download"
          link
          aria-label="保存轨迹"
          :loading="trace.saving"
          :disabled="liveActive || !trace.recording?.events.length"
          @click="trace.saveFile"
      /></el-tooltip>
      <el-tooltip content="回到起点"
        ><el-button
          :icon="RefreshLeft"
          link
          aria-label="回到起点"
          :disabled="!trace.events.length"
          @click="trace.jump(-1)"
      /></el-tooltip>
      <el-tooltip content="上一事件"
        ><el-button
          :icon="CaretLeft"
          link
          aria-label="上一事件"
          :disabled="trace.cursor < 0"
          @click="trace.jump(trace.cursor - 1)"
      /></el-tooltip>
      <el-tooltip :content="playbackActive ? '暂停' : '播放'"
        ><el-button
          :icon="playbackActive ? VideoPause : VideoPlay"
          link
          :aria-label="playbackActive ? '暂停' : '播放'"
          :disabled="!trace.events.length"
          @click="togglePlayback"
      /></el-tooltip>
      <el-tooltip content="下一事件"
        ><el-button
          :icon="CaretRight"
          link
          aria-label="下一事件"
          :disabled="trace.cursor >= trace.events.length - 1"
          @click="trace.jump(trace.cursor + 1)"
      /></el-tooltip>
      <el-select
        v-model="trace.speed"
        :disabled="liveActive"
        class="trace-speed"
        size="small"
        aria-label="播放速度"
      >
        <el-option
          v-for="speed in [0.25, 0.5, 1, 2, 4, 8]"
          :key="speed"
          :label="`${speed}x`"
          :value="speed"
        />
      </el-select>
      <el-tooltip content="下一次失败"
        ><el-button
          :icon="Warning"
          link
          aria-label="下一次失败"
          :disabled="nextFailure < 0"
          @click="activate(nextFailure)"
      /></el-tooltip>
      <el-tooltip content="下一 Tick"
        ><el-button
          :icon="DArrowRight"
          link
          aria-label="下一 Tick"
          :disabled="nextTickIndex < 0"
          @click="trace.jump(nextTickIndex)"
      /></el-tooltip>
      <el-tooltip content="当前节点下一事件"
        ><el-button
          :icon="Right"
          link
          aria-label="当前节点下一事件"
          :disabled="nextNodeEvent < 0"
          @click="activate(nextNodeEvent)"
      /></el-tooltip>
      <el-select
        v-if="!trace.liveChoices.length && trace.streams.length > 1"
        :model-value="trace.streamKey"
        class="trace-stream"
        size="small"
        filterable
        aria-label="运行实例"
        @change="trace.selectStream"
      >
        <el-option
          v-for="stream in trace.streams"
          :key="stream.key"
          :label="stream.label"
          :value="stream.key"
        />
      </el-select>
      <el-select
        v-else-if="trace.liveChoices.length > 1"
        :model-value="trace.liveKey"
        class="trace-stream"
        size="small"
        aria-label="实时树实例"
        @change="trace.selectLiveStream"
      >
        <el-option
          v-for="item in trace.liveChoices"
          :key="item.key"
          :label="item.label"
          :value="item.key"
        />
      </el-select>
      <span class="trace-source" :title="trace.source">{{
        trace.source.split(/[\\/]/).pop()
      }}</span>
      <el-tooltip content="关闭轨迹"
        ><el-button :icon="Close" link aria-label="关闭轨迹" @click="trace.clear"
      /></el-tooltip>
    </div>
    <p v-if="trace.liveStatus !== 'idle'" class="trace-live-status" role="status">
      {{
        trace.liveStatus === 'connecting'
          ? '连接中'
          : trace.liveStatus === 'connected'
            ? '实时连接中'
            : '已断开'
      }}
      <span v-if="trace.liveReason"> · {{ trace.liveReason }}</span>
      <span v-if="trace.liveDiscarded"> · 已淘汰 {{ trace.liveDiscarded }} 条历史事件</span>
      <span v-if="trace.recordingDirectory"> · 录制目录：{{ trace.recordingDirectory }}</span>
    </p>
    <p v-if="trace.issue" class="trace-warning" role="status">{{ trace.issue }}</p>
    <p v-if="trace.gaps" class="trace-warning">有 {{ trace.gaps }} 处序号间断，轨迹可能不完整</p>
    <p v-if="trace.recording?.header.capture" class="trace-warning">
      {{ trace.recording.header.capture.complete ? '采集窗口完整' : '采集窗口不完整' }} ·
      {{ trace.recording.header.capture.reason }}
    </p>
    <div class="trace-timeline">
      <span class="trace-counter">{{ trace.cursor + 1 }} / {{ trace.events.length }}</span>
      <el-slider
        :model-value="trace.cursor + 1"
        :max="Math.max(1, trace.events.length)"
        :show-tooltip="false"
        aria-label="轨迹事件位置"
        @input="seek"
      />
      <span class="trace-time">{{ elapsed }} ms</span>
      <span>Tick {{ trace.currentEvent?.tick ?? '-' }}</span>
    </div>
    <div class="trace-body">
      <div class="trace-events">
        <div class="trace-filters">
          <el-input
            v-model="nodeFilter"
            size="small"
            placeholder="节点 ID"
            clearable
            aria-label="筛选节点 ID"
            :disabled="followSelection"
          />
          <el-select v-model="eventFilter" size="small" aria-label="事件类型筛选"
            ><el-option label="全部事件" value="" /><el-option
              v-for="(label, value) in TRACE_EVENT_LABELS"
              :key="value"
              :label="label"
              :value="value"
          /></el-select>
          <el-select v-model="statusFilter" size="small" aria-label="状态筛选"
            ><el-option label="全部状态" value="" /><el-option
              v-for="(label, value) in TRACE_STATUS_LABELS"
              :key="value"
              :label="label"
              :value="value"
          /></el-select>
          <el-checkbox v-model="followSelection" size="small">选中节点</el-checkbox>
          <span>{{ filtered.length }} 条</span>
        </div>
        <el-scrollbar ref="scrollbar" class="trace-event-scrollbar" @scroll="onScroll">
          <div v-if="!filtered.length" class="trace-empty">无匹配事件</div>
          <div class="trace-event-spacer" :style="{ height: `${filtered.length * ROW_HEIGHT}px` }">
            <button
              v-for="row in rows"
              :key="row.index"
              type="button"
              class="trace-event-row"
              :class="{ active: row.index === trace.cursor }"
              :style="{ top: `${row.offset * ROW_HEIGHT}px` }"
              @click="activate(row.index)"
            >
              <span>#{{ row.event.seq }}</span
              ><span>{{ row.event.time - (trace.events[0]?.time ?? 0) }} ms</span>
              <span>{{ TRACE_EVENT_LABELS[row.event.event] }}</span
              ><span>{{ row.event.nodeId ?? '-' }}</span>
              <span :data-status="traceEventStatus(row.event)">{{
                traceEventStatusLabel(row.event)
              }}</span>
            </button>
          </div>
        </el-scrollbar>
      </div>
      <el-scrollbar class="trace-detail">
        <div v-if="trace.currentEvent" class="trace-detail-content">
          <div class="trace-detail-heading">
            <strong>{{ TRACE_EVENT_LABELS[trace.currentEvent.event] }}</strong>
            <el-tooltip content="定位节点"
              ><el-button
                :icon="Aim"
                link
                aria-label="定位轨迹节点"
                :disabled="!trace.compatible || !trace.currentEvent.nodeId"
                @click="locate"
            /></el-tooltip>
          </div>
          <div>
            节点 {{ trace.currentEvent.nodeId ?? '-' }} ·
            {{
              traceEventStatusLabel(trace.currentEvent) ||
              traceStatusLabel(currentState?.status, currentKind) ||
              '-'
            }}
          </div>
          <div v-if="currentState?.durationMs !== undefined">
            {{ currentState.durationEstimated ? '已观察时长' : '运行时长' }}
            {{ currentState.durationMs }} ms
          </div>
          <div v-if="currentState?.auxiliary">
            {{ currentState.auxiliary.kind === 'decorator' ? '监听' : '服务' }}：
            {{ currentState.auxiliary.active ? '已激活' : '未激活' }}
          </div>
          <p v-if="currentState?.errorMessage">曾发生异常：{{ currentState.errorMessage }}</p>
          <p v-if="trace.currentEvent.message">{{ trace.currentEvent.message }}</p>
          <dl v-if="currentCheckDetails.length" class="trace-check-details">
            <template v-for="item in currentCheckDetails" :key="item.label">
              <dt>{{ item.label }}</dt>
              <dd>{{ item.value }}</dd>
            </template>
          </dl>
          <pre v-else-if="trace.currentEvent.values">{{
            JSON.stringify(trace.currentEvent.values, null, 2)
          }}</pre>
          <details v-if="currentCheckDetails.length">
            <summary>原始数据</summary>
            <pre>{{ JSON.stringify(trace.currentEvent.values, null, 2) }}</pre>
          </details>
        </div>
        <div v-else class="trace-empty">尚未播放</div>
      </el-scrollbar>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import {
  Aim,
  CaretLeft,
  CaretRight,
  Close,
  FolderOpened,
  RefreshLeft,
  VideoPause,
  VideoPlay,
  Connection,
  SwitchButton,
  Position,
  Download,
  Warning,
  DArrowRight,
  Right
} from '@element-plus/icons-vue'
import { ElScrollbar } from 'element-plus'
import { useVueFlow } from '@vue-flow/core'
import { useTraceStore, TRACE_EVENT_LABELS } from '@renderer/stores/traceStore'
import {
  TRACE_STATUS_LABELS,
  traceEventStatus,
  traceEventStatusLabel,
  traceStatusLabel
} from '@renderer/utils/tracePresentation'
import { useFlowStore } from '@renderer/stores/flowStore'
import { useSelectionStore, type SelectedTarget } from '@renderer/stores/selectionStore'
import { formatTraceCheckDetails } from '../../../../shared/trace'

const trace = useTraceStore()
const PANEL_HEIGHT_KEY = 'bt-editor.trace-panel-height'
const DEFAULT_PANEL_HEIGHT = 300
const panel = ref<HTMLElement>()
const preferredHeight = ref(DEFAULT_PANEL_HEIGHT)
const maxHeight = ref(600)
const minHeight = computed(() => Math.min(240, maxHeight.value))
const panelHeight = computed(() =>
  Math.round(Math.max(minHeight.value, Math.min(maxHeight.value, preferredHeight.value)))
)
const resizing = ref(false)
let drag: { pointerId: number; y: number; height: number; target: HTMLElement } | undefined
let previousCursor = ''
let previousUserSelect = ''
let panelObserver: ResizeObserver | undefined
try {
  const saved = Number(localStorage.getItem(PANEL_HEIGHT_KEY))
  if (Number.isFinite(saved) && saved >= 120 && saved <= 10000) preferredHeight.value = saved
} catch {
  /* 本地存储不可用时仍允许调整高度。 */
}
watch(panel, (element) => {
  panelObserver?.disconnect()
  if (!element?.parentElement) return
  const parent = element.parentElement
  const updateBounds = () => {
    const headerHeight = parent.querySelector('.el-header')?.getBoundingClientRect().height ?? 30
    // 至少留出 160px 画板空间，小窗口也不能被轨迹面板完全遮住。
    maxHeight.value = Math.max(120, parent.clientHeight - headerHeight - 160)
  }
  updateBounds()
  panelObserver = new ResizeObserver(updateBounds)
  panelObserver.observe(parent)
})
function savePanelHeight() {
  try {
    localStorage.setItem(PANEL_HEIGHT_KEY, String(preferredHeight.value))
  } catch {
    /* 高度记忆失败不影响本次拖动。 */
  }
}
function startResize(event: PointerEvent) {
  if (event.button !== 0 || drag) return
  const target = event.currentTarget as HTMLElement
  target.setPointerCapture(event.pointerId)
  target.focus()
  drag = { pointerId: event.pointerId, y: event.clientY, height: panelHeight.value, target }
  previousCursor = document.body.style.cursor
  previousUserSelect = document.body.style.userSelect
  document.body.style.cursor = 'row-resize'
  document.body.style.userSelect = 'none'
  resizing.value = true
  event.preventDefault()
}
function moveResize(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.pointerId) return
  preferredHeight.value = Math.max(
    minHeight.value,
    Math.min(maxHeight.value, drag.height + drag.y - event.clientY)
  )
}
function stopResize() {
  if (!drag) return
  const { target, pointerId } = drag
  drag = undefined
  if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId)
  resizing.value = false
  document.body.style.cursor = previousCursor
  document.body.style.userSelect = previousUserSelect
  savePanelHeight()
}
function resetHeight() {
  preferredHeight.value = DEFAULT_PANEL_HEIGHT
  savePanelHeight()
}
function resizeWithKeyboard(event: KeyboardEvent) {
  const heights: Record<string, number> = {
    ArrowUp: panelHeight.value + 20,
    ArrowDown: panelHeight.value - 20,
    Home: minHeight.value,
    End: maxHeight.value
  }
  if (heights[event.key] === undefined) return
  event.preventDefault()
  preferredHeight.value = Math.max(minHeight.value, Math.min(maxHeight.value, heights[event.key]))
  savePanelHeight()
}
watch(
  () => trace.visible,
  (visible) => {
    if (!visible) stopResize()
  }
)
const liveActive = computed(() => ['connecting', 'connected'].includes(trace.liveStatus))
const playbackActive = computed(() => (liveActive.value ? trace.liveFollowing : trace.playing))
function togglePlayback() {
  if (liveActive.value) {
    if (trace.liveFollowing) trace.liveFollowing = false
    else trace.followLive()
  } else if (trace.playing) trace.pause()
  else trace.play()
}
const flow = useFlowStore()
const selection = useSelectionStore()
const vueFlow = useVueFlow('vueFlow')
const nodeFilter = ref('')
const eventFilter = ref('')
const statusFilter = ref('')
const followSelection = ref(false)
const selectedTraceNodeId = computed(() => {
  const target = selection.selectedTarget
  if (!trace.compatible || !target) return undefined
  if (target.type === 'decorator')
    return flow.getDecoratorPriorityId(target.nodeId, target.itemIndex!)
  if (target.type === 'service') return flow.getServicePriorityId(target.nodeId, target.itemIndex!)
  return flow.getNodePriorityId(target.nodeId)
})
watch([followSelection, selectedTraceNodeId], ([follow, id], previous) => {
  if (follow) nodeFilter.value = id === undefined ? '' : String(id)
  else if (previous?.[0]) nodeFilter.value = ''
})
const nextFailure = computed(() =>
  trace.events.findIndex(
    (event, index) =>
      index > trace.cursor &&
      traceEventStatus(event) === 'failure' &&
      (!nodeFilter.value || event.nodeId === nodeFilter.value.trim())
  )
)
const nextTickIndex = computed(() =>
  trace.events.findIndex((event, index) => index > trace.cursor && event.event === 'tick_start')
)
const nextNodeEvent = computed(() => {
  const id =
    selectedTraceNodeId.value === undefined
      ? trace.currentEvent?.nodeId
      : String(selectedTraceNodeId.value)
  return id
    ? trace.events.findIndex((event, index) => index > trace.cursor && event.nodeId === id)
    : -1
})
const scrollbar = ref<InstanceType<typeof ElScrollbar>>()
const eventViewportHeight = ref(130)
let eventViewportObserver: ResizeObserver | undefined
watch(
  () => scrollbar.value?.wrapRef,
  (element) => {
    eventViewportObserver?.disconnect()
    if (!element) return
    const updateHeight = () => {
      eventViewportHeight.value = element.clientHeight
    }
    updateHeight()
    eventViewportObserver = new ResizeObserver(updateHeight)
    eventViewportObserver.observe(element)
  },
  { flush: 'post' }
)
const ROW_HEIGHT = 26
const scrollTop = ref(0)
function onScroll(event: { scrollTop: number }) {
  scrollTop.value = event.scrollTop
}
const filtered = computed(() =>
  trace.events
    .map((event, index) => ({ event, index }))
    .filter(
      ({ event }) =>
        (!nodeFilter.value || event.nodeId === nodeFilter.value.trim()) &&
        (!eventFilter.value || event.event === eventFilter.value) &&
        (!statusFilter.value || traceEventStatus(event) === statusFilter.value)
    )
)
const rows = computed(() => {
  const start = Math.max(0, Math.floor(scrollTop.value / ROW_HEIGHT) - 2)
  return filtered.value
    .slice(start, start + Math.ceil(eventViewportHeight.value / ROW_HEIGHT) + 4)
    .map((row, offset) => ({ ...row, offset: start + offset }))
})
const elapsed = computed(() =>
  Math.round(
    (trace.currentEvent?.time ?? trace.events[0]?.time ?? 0) - (trace.events[0]?.time ?? 0)
  )
)
const currentState = computed(() =>
  trace.currentEvent?.nodeId ? trace.states.get(trace.currentEvent.nodeId) : undefined
)
const currentKind = computed(
  () =>
    currentState.value?.auxiliary?.kind ??
    (trace.currentEvent?.event === 'service_update'
      ? 'service'
      : trace.manifest?.nodes.find((node) => node.nodeId === trace.currentEvent?.nodeId)?.kind)
)
const currentCheckDetails = computed(() => formatTraceCheckDetails(trace.currentEvent?.values))
watch([nodeFilter, eventFilter, statusFilter, () => trace.streamKey], () => {
  scrollTop.value = 0
  scrollbar.value?.setScrollTop(0)
})
watch(
  () => trace.cursor,
  (index) => {
    const offset = filtered.value.findIndex((row) => row.index === index)
    if (
      offset >= 0 &&
      (offset * ROW_HEIGHT < scrollTop.value ||
        (offset + 1) * ROW_HEIGHT > scrollTop.value + eventViewportHeight.value)
    )
      scrollbar.value?.setScrollTop(Math.max(0, (offset - 2) * ROW_HEIGHT))
  }
)
function seek(value: number | number[]) {
  trace.jump(Number(value) - 1)
}
function activate(index: number) {
  trace.jump(index)
  locate()
}
async function locate() {
  if (!trace.compatible || !trace.currentEvent?.nodeId) return
  const id = trace.currentEvent.nodeId
  let target: SelectedTarget | undefined
  for (const node of flow.nodes) {
    if (String(flow.getNodePriorityId(node.id)) === id) target = { nodeId: node.id, type: 'node' }
    for (const item of node.data.decorators ?? [])
      if (String(flow.getDecoratorPriorityId(node.id, item.index)) === id)
        target = { nodeId: node.id, type: 'decorator', itemIndex: item.index }
    for (const item of node.data.services ?? [])
      if (String(flow.getServicePriorityId(node.id, item.index)) === id)
        target = { nodeId: node.id, type: 'service', itemIndex: item.index }
  }
  if (target) {
    const version = flow.documentVersion
    selection.selectTarget(target)
    await nextTick()
    if (flow.documentVersion !== version) return
    void vueFlow.fitView({ nodes: [target.nodeId], maxZoom: 1.8, duration: 150 })
  }
}
onBeforeUnmount(() => {
  stopResize()
  panelObserver?.disconnect()
  eventViewportObserver?.disconnect()
  trace.clear()
})
</script>

<style scoped>
.trace-live-status {
  margin: 0;
  padding: 3px 12px;
  color: var(--trace-detail-active);
  overflow-wrap: anywhere;
}
.trace-panel :deep(.following) {
  color: var(--trace-detail-active) !important;
}
.trace-panel {
  position: relative;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  flex-shrink: 0;
  padding-top: 6px;
  overflow: auto;
  border-top: 1px solid var(--ui-border);
  background: var(--el-bg-color);
  color: var(--ui-text-subtle);
  font-size: 12px;
  min-width: 0;
  text-align: left;
}
.trace-resizer {
  position: absolute;
  inset: 0 0 auto;
  height: 6px;
  cursor: row-resize;
  touch-action: none;
  z-index: 2;
}
.trace-resizer::after {
  content: '';
  display: block;
  width: 40px;
  height: 2px;
  margin: 2px auto;
  background: var(--trace-detail-muted);
}
.trace-resizer:hover,
.trace-resizer:focus-visible,
.is-resizing .trace-resizer {
  background: var(--trace-detail-active);
  outline: none;
}
.trace-panel > :not(.trace-body) {
  flex-shrink: 0;
}
.trace-panel :deep(.el-button.is-link) {
  color: var(--trace-detail-text);
}
.trace-panel :deep(.el-button.is-link:not(.is-disabled):hover) {
  color: var(--ui-text-bright);
}
.trace-panel :deep(.el-button.is-disabled) {
  color: var(--trace-detail-muted);
}
.trace-panel :deep(.el-checkbox__label) {
  color: var(--trace-detail-muted);
}
.trace-toolbar,
.trace-timeline,
.trace-filters,
.trace-detail-heading {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 12px;
}
.trace-toolbar {
  flex-wrap: wrap;
}
.trace-toolbar .el-button {
  margin: 0;
  width: 24px;
  height: 24px;
  flex-shrink: 0;
}
.trace-speed {
  width: 72px;
}
.trace-stream {
  width: 230px;
  max-width: 100%;
}
.trace-source {
  flex: 1;
  min-width: 60px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--trace-detail-muted);
}
.trace-timeline {
  gap: 18px;
  padding-top: 0;
  padding-bottom: 0;
}
.trace-timeline .el-slider {
  flex: 1;
  min-width: 60px;
}
.trace-counter,
.trace-time {
  min-width: 92px;
  font-variant-numeric: tabular-nums;
}
.trace-body {
  flex: 1;
  min-height: 100px;
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(200px, 1fr);
}
.trace-events {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  border-right: 1px solid var(--ui-border);
}
.trace-filters {
  flex-shrink: 0;
  min-height: 38px;
  flex-wrap: wrap;
  box-sizing: border-box;
}
.trace-filters .el-select {
  width: 112px;
}
.trace-filters .el-input {
  width: 140px;
}
.trace-event-spacer {
  position: relative;
}
.trace-event-row {
  position: absolute;
  left: 0;
  width: 100%;
  height: 26px;
  display: grid;
  grid-template-columns: 65px 90px minmax(90px, 1fr) 55px 60px;
  align-items: center;
  gap: 6px;
  padding: 0 12px;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  font: inherit;
  cursor: pointer;
}
.trace-event-row span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.trace-event-row:hover {
  background: var(--ui-popup-alt);
}
.trace-event-row.active {
  background: var(--status-surface);
}
.trace-detail {
  min-height: 0;
  min-width: 0;
}
.trace-event-scrollbar {
  flex: 1;
  min-height: 0;
}
.trace-detail-content {
  padding: 0 12px 8px;
  overflow-wrap: anywhere;
}
.trace-detail-heading {
  padding: 6px 0;
  justify-content: space-between;
}
.trace-detail pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.trace-check-details {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 4px 10px;
  margin: 8px 0;
}
.trace-check-details dt {
  color: var(--trace-detail-muted);
}
.trace-check-details dd {
  min-width: 0;
  margin: 0;
  overflow-wrap: anywhere;
}
.trace-warning {
  margin: 0;
  padding: 3px 12px;
  color: var(--trace-detail-warning);
}
.trace-empty {
  padding: 12px;
  color: var(--trace-detail-muted);
}
[data-status='success'] {
  color: var(--trace-detail-success);
}
[data-status='failure'] {
  color: color-mix(in srgb, var(--trace-failure-color) 65%, white);
}
[data-status='error'] {
  color: color-mix(in srgb, var(--trace-error-color) 82%, white);
  font-weight: 600;
}
@media (max-width: 800px) {
  .trace-body {
    grid-template-columns: minmax(0, 1fr);
  }
  .trace-detail {
    display: none;
  }
}
</style>
