import { computed, markRaw, ref, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import { ElMessage } from 'element-plus'
import { useFlowStore } from './flowStore'
import { useLocalStore } from './localStore'
import { createExportTree } from '@renderer/domain/treeExport'
import type { ExportTreeNode } from '../../../shared/bt'
import type {
  LiveTraceOptions,
  LiveTraceNotification,
  LiveTracePacket
} from '../../../shared/liveTrace'
import { LiveTraceBuffer } from '@renderer/infrastructure/liveTraceBuffer'
import { TracePlayback } from '../../../shared/tracePlayback'
import { describeLiveTraceReason } from '../../../shared/liveTrace'
import {
  describeTraceNode,
  traceCanvasStatus,
  tracePathIsActive
} from '@renderer/utils/tracePresentation'
import {
  createTraceManifest,
  traceStreamKey,
  traceTreeContent,
  traceResultIsHistorical,
  traceResultIsStaleInLive,
  type TraceEvent,
  type TraceManifest,
  type TraceNodeState,
  type TraceRecording
} from '../../../shared/trace'

export const TRACE_EVENT_LABELS = {
  tree_start: '树开始',
  tree_stop: '树停止',
  tick_start: 'Tick 开始',
  tick_end: 'Tick 结束',
  node_enter: '进入节点',
  node_exit: '退出节点',
  decorator_check: '装饰器检查',
  service_update: '服务更新',
  auxiliary_state: '激活状态变化',
  property_change: '变量变化',
  error: '错误'
}
export const useTraceStore = defineStore('trace', () => {
  const flow = useFlowStore()
  const local = useLocalStore()
  const visible = ref(false)
  let liveSettingsRequest: symbol | undefined
  const liveStatus = ref<'idle' | 'connecting' | 'connected' | 'closed'>('idle')
  const liveReason = ref('')
  const recordingDirectory = ref('')
  const liveFollowing = ref(true)
  const liveChoices = shallowRef<{ key: number; label: string }[]>([])
  const liveKey = ref<number>()
  const liveDiscarded = ref(0)
  let liveBuffer = new LiveTraceBuffer()
  let liveId = ''
  let liveUnsubscribe: (() => void) | undefined
  let liveTimer: ReturnType<typeof setTimeout> | undefined
  let livePending: Extract<LiveTracePacket, { type: 'batch' }> | undefined
  let baseStates = new Map<string, TraceNodeState>()
  const loading = ref(false)
  const saving = ref(false)
  const source = ref('')
  const recording = shallowRef<TraceRecording | null>(null)
  const manifest = shallowRef<TraceManifest | null>(null)
  const streamKey = ref('')
  const cursor = ref(-1)
  const playing = ref(false)
  const speed = ref(1)
  const states = shallowRef(new Map<string, TraceNodeState>())
  let frame: number | undefined
  let generation = 0
  let openRequest = 0
  let playTime = 0
  let lastFrameTime = 0
  const liveCapture = ref<TraceRecording['header']['capture']>()
  const playback = new TracePlayback()

  const treeId = computed(() => local.btFilePath.split(/[\\/]/).pop() || '')
  const treeContent = computed(() => {
    try {
      const tree = createExportTree({ version: 1, nodes: flow.nodes, edges: flow.edges })
      return tree ? traceTreeContent(tree) : ''
    } catch {
      return ''
    }
  })
  watch(
    [treeContent, treeId],
    async ([content, id]) => {
      const current = ++generation
      pause()
      manifest.value = null
      if (!content || !id) return
      try {
        const result = await createTraceManifest(id, JSON.parse(content))
        if (current === generation) manifest.value = result
      } catch (error) {
        if (current === generation) ElMessage.error(String(error))
      }
    },
    { immediate: true, flush: 'sync' }
  )

  const streams = computed(() => {
    const result = new Map<string, { key: string; label: string; events: TraceEvent[] }>()
    for (const event of recording.value?.events ?? []) {
      const key = traceStreamKey(event)
      if (!result.has(key))
        result.set(key, { key, label: `${event.sessionId} / ${event.actorId}`, events: [] })
      result.get(key)!.events.push(event)
    }
    return [...result.values()]
  })
  const events = computed(
    () => streams.value.find((item) => item.key === streamKey.value)?.events ?? []
  )
  const currentEvent = computed(() => events.value[cursor.value])
  const latestExecutionStart = computed(() =>
    liveFollowing.value && liveKey.value !== undefined
      ? events.value.reduce<number | undefined>(
          (latest, event) =>
            event.event === 'node_enter' ? Math.max(latest ?? event.time, event.time) : latest,
          undefined
        )
      : undefined
  )
  const issue = computed(() => {
    if (!recording.value) return ''
    if (!manifest.value) return '当前行为树版本尚未就绪，画布高亮已停用'
    const { header } = recording.value
    if (header.treeId !== manifest.value.treeId) return `行为树不匹配：轨迹来自 ${header.treeId}`
    if (header.treeVersion !== manifest.value.treeVersion)
      return '轨迹与当前行为树版本不一致，画布高亮已停用'
    const kinds = new Map(manifest.value.nodes.map((node) => [node.nodeId, node.kind]))
    for (const event of recording.value.events) {
      if (!event.nodeId) continue
      const kind = kinds.get(event.nodeId)
      if (!kind) return `轨迹包含未知节点 ${event.nodeId}，画布高亮已停用`
      const expected =
        event.event === 'decorator_check'
          ? 'decorator'
          : event.event === 'service_update'
            ? 'service'
            : event.event === 'auxiliary_state'
              ? event.values?.kind
              : ['node_enter', 'node_exit'].includes(event.event)
                ? 'node'
                : undefined
      if (expected && kind !== expected)
        return `轨迹节点 ${event.nodeId} 的类型不匹配，画布高亮已停用`
    }
    return ''
  })
  const compatible = computed(() => !!recording.value && !issue.value)
  const gaps = computed(() =>
    events.value.reduce(
      (count, event, index) =>
        count + (index > 0 && event.seq !== events.value[index - 1].seq + 1 ? 1 : 0),
      0
    )
  )

  function pause() {
    playing.value = false
    if (frame !== undefined) cancelAnimationFrame(frame)
    frame = undefined
  }
  function seek(index: number) {
    const target = Math.max(-1, Math.min(events.value.length - 1, Math.trunc(index)))
    states.value = playback.seek(target)
    cursor.value = target
  }
  function jump(index: number) {
    liveFollowing.value = false
    pause()
    seek(index)
    playTime = currentEvent.value?.time ?? events.value[0]?.time ?? 0
  }
  function selectStream(key: string) {
    pause()
    streamKey.value = key
    playback.reset(events.value, baseStates)
    states.value = new Map(baseStates)
    cursor.value = -1
    playTime = 0
  }
  function advance(now: number) {
    if (!playing.value) return
    playTime += (now - lastFrameTime) * speed.value
    lastFrameTime = now
    let next = cursor.value
    while (next + 1 < events.value.length && events.value[next + 1].time <= playTime) next++
    if (next !== cursor.value) seek(next)
    if (next >= events.value.length - 1) {
      pause()
      return
    }
    frame = requestAnimationFrame(advance)
  }
  function play() {
    if (!events.value.length) return
    pause()
    if (cursor.value >= events.value.length - 1) seek(-1)
    if (cursor.value < 0) {
      seek(0)
      playTime = events.value[0].time
    }
    lastFrameTime = performance.now()
    playing.value = true
    frame = requestAnimationFrame(advance)
  }
  function load(value: TraceRecording, name: string) {
    disconnectLive()
    resetLive()
    pause()
    recording.value = markRaw(value)
    source.value = name
    visible.value = true
    selectStream(traceStreamKey(value.events[0]))
  }
  async function openFile() {
    if (loading.value) return
    pause()
    loading.value = true
    const request = ++openRequest
    try {
      const result = await window.api.openTraceFile()
      if (result && request === openRequest) load(result.recording, result.filePath)
    } catch (error) {
      if (request === openRequest)
        ElMessage.error(error instanceof Error ? error.message : String(error))
    } finally {
      if (request === openRequest) loading.value = false
    }
  }
  async function saveFile() {
    if (saving.value || ['connecting', 'connected'].includes(liveStatus.value)) return
    const current = recording.value
    if (!current?.events.length) {
      ElMessage.warning('当前没有可保存的轨迹')
      return
    }
    saving.value = true
    try {
      const capture = liveCapture.value ?? current.header.capture
      const result = await window.api.saveTraceFile({
        header: {
          ...current.header,
          ...(capture ? { capture: { ...capture } } : {})
        },
        events: [...current.events]
      })
      if (result) {
        source.value = result.filePath
        ElMessage.success('轨迹已保存')
      }
    } catch (error) {
      ElMessage.error(error instanceof Error ? error.message : String(error))
    } finally {
      saving.value = false
    }
  }
  function demo() {
    if (!manifest.value) {
      ElMessage.warning('请先打开行为树')
      return
    }
    const items: TraceEvent[] = []
    const push = (event: TraceEvent['event'], nodeId?: string, status?: TraceEvent['status']) => {
      items.push({
        sessionId: 'demo',
        actorId: 'actor-1',
        seq: items.length,
        time: items.length * 400,
        tick: 1,
        event,
        ...(nodeId === undefined ? {} : { nodeId }),
        ...(status === undefined ? {} : { status })
      })
    }
    push('tree_start')
    push('tick_start')
    const visit = (node: ExportTreeNode) => {
      for (const item of node.decorators ?? [])
        push('decorator_check', String(item.nodeId), 'success')
      for (const item of node.services ?? []) push('service_update', String(item.nodeId), 'success')
      push('node_enter', String(node.nodeId))
      for (const child of node.childNodes ?? []) visit(child)
      push('node_exit', String(node.nodeId), 'success')
    }
    visit(JSON.parse(treeContent.value))
    push('tick_end')
    push('tree_stop')
    const { type, version, treeId: id, treeVersion } = manifest.value
    load(
      { header: { type, version, treeId: id, treeVersion }, events: items },
      '演示轨迹（模拟事件）'
    )
  }
  function clear() {
    disconnectLive()
    resetLive()
    if (liveSettingsRequest) {
      liveSettingsRequest = undefined
      void window.api.cancelLiveTraceSettings().catch(() => {})
    }
    pause()
    ++openRequest
    loading.value = false
    recording.value = null
    streamKey.value = ''
    source.value = ''
    cursor.value = -1
    states.value = new Map()
    playback.reset([])
    visible.value = false
  }

  function resetLive() {
    liveBuffer = new LiveTraceBuffer()
    baseStates = new Map()
    liveChoices.value = []
    liveKey.value = undefined
    liveDiscarded.value = 0
    liveReason.value = ''
    recordingDirectory.value = ''
    liveCapture.value = undefined
    liveStatus.value = 'idle'
  }
  function disconnectLive() {
    flushLive()
    if (liveId) void window.api.disconnectLiveTrace().catch(() => {})
    liveId = ''
    liveUnsubscribe?.()
    liveUnsubscribe = undefined
    clearTimeout(liveTimer)
    livePending = undefined
    if (liveStatus.value === 'connecting' || liveStatus.value === 'connected') {
      liveCapture.value = {
        complete: false,
        reason: 'manual',
        window: 'subscription'
      }
      liveStatus.value = 'closed'
      liveReason.value = '已断开，保留已接收片段'
    }
  }
  async function openLiveSettings(errorMessage = '') {
    if (liveSettingsRequest) return
    const request = Symbol()
    liveSettingsRequest = request
    visible.value = true
    try {
      const options = await window.api.openLiveTraceSettings(errorMessage)
      if (liveSettingsRequest !== request) return
      liveSettingsRequest = undefined
      if (options) await connectLive(options)
    } catch (error) {
      if (liveSettingsRequest === request) {
        ElMessage.error(error instanceof Error ? error.message : String(error))
      }
    } finally {
      if (liveSettingsRequest === request) liveSettingsRequest = undefined
    }
  }
  function selectLiveStream(key: number, following = false) {
    const stream = liveBuffer.streams.get(key)
    if (!stream) return
    liveFollowing.value = following
    const previousSeq = liveKey.value === key ? currentEvent.value?.seq : undefined
    liveKey.value = key
    pause()
    baseStates = new Map(stream.base)
    recording.value = markRaw({
      header: stream.recording.header,
      events: [...stream.recording.events]
    })
    liveDiscarded.value = stream.discarded
    states.value = new Map(baseStates)
    cursor.value = -1
    if (stream.recording.events[0]) streamKey.value = traceStreamKey(stream.recording.events[0])
    const target = liveFollowing.value
      ? events.value.length - 1
      : previousSeq === undefined
        ? -1
        : Math.max(
            0,
            events.value.findIndex((event) => event.seq === previousSeq)
          )
    playback.reset(events.value, baseStates)
    if (liveFollowing.value) {
      states.value = new Map(stream.latest)
      cursor.value = events.value.length - 1
    } else seek(target)
    playTime = currentEvent.value?.time ?? events.value[0]?.time ?? 0
  }
  function followLive() {
    liveFollowing.value = true
    const chosen = chooseLiveStream()
    if (chosen !== undefined) selectLiveStream(chosen, true)
  }
  function chooseLiveStream() {
    const current = liveKey.value === undefined ? undefined : liveBuffer.streams.get(liveKey.value)
    if (current) return current.key
    const matching = [...liveBuffer.streams.values()].filter(
      (stream) => stream.recording.header.treeId === treeId.value
    )
    return matching.at(-1)?.key ?? liveChoices.value[0]?.key
  }
  function flushLive() {
    clearTimeout(liveTimer)
    const packet = livePending
    livePending = undefined
    if (!packet) return
    try {
      liveBuffer.append(packet.items)
      liveChoices.value = [...liveBuffer.streams.values()].map((stream) => ({
        key: stream.key,
        label: `${stream.recording.header.treeId} / ${stream.recording.events[0]?.actorId ?? '-'} · ${stream.recording.events.length} 条`
      }))
      const chosen = chooseLiveStream()
      if (chosen !== undefined) selectLiveStream(chosen, liveFollowing.value)
      if (liveId)
        void window.api.acknowledgeLiveTrace(liveId, packet.id).catch(() => disconnectLive())
    } catch (error) {
      disconnectLive()
      liveReason.value = error instanceof Error ? error.message : String(error)
    }
  }
  function receiveLive(notification: LiveTraceNotification) {
    if (notification.connectionId !== liveId) return
    if (notification.type === 'recording') {
      recordingDirectory.value = notification.directory
      return
    }
    if (notification.type === 'closed') {
      flushLive()
      liveCapture.value ||= {
        complete: false,
        reason: notification.reason.slice(0, 256),
        window: 'subscription'
      }
      liveStatus.value = 'closed'
      liveReason.value ||= notification.reason
      return
    }
    const packet = notification.packet
    if (packet.type === 'ready') liveStatus.value = 'connected'
    else if (packet.type === 'batch') {
      liveStatus.value = 'connected'
      livePending = packet
      liveTimer = setTimeout(flushLive, 100)
    } else {
      flushLive()
      liveCapture.value = {
        complete: packet.type === 'end' && packet.complete,
        reason: packet.reason.slice(0, 256),
        window: 'subscription'
      }
      liveStatus.value = 'closed'
      liveReason.value =
        packet.type === 'error' || !packet.complete
          ? `轨迹不完整：${describeLiveTraceReason(packet.reason)}`
          : `采集结束：${describeLiveTraceReason(packet.reason)}`
    }
  }
  async function connectLive(options: Omit<LiveTraceOptions, 'id'>) {
    clear()
    visible.value = true
    liveFollowing.value = true
    source.value = `实时 · ${options.monId}`
    liveStatus.value = 'connecting'
    const id = crypto.randomUUID()
    liveId = id
    liveUnsubscribe = window.api.onLiveTrace(receiveLive)
    try {
      await window.api.connectLiveTrace({ ...options, id })
    } catch (error) {
      if (liveId !== id) return
      disconnectLive()
      liveReason.value = error instanceof Error ? error.message : String(error)
      void openLiveSettings(liveReason.value)
    }
  }
  function statusFor(id: string | number | undefined) {
    if (!compatible.value || !visible.value || id === undefined) return undefined
    const state = states.value.get(String(id))
    if (!state?.status) return undefined
    // 附属节点的结果与监听状态独立，不因另一分支开始执行而隐藏。
    const kind =
      state.auxiliary?.kind ??
      manifest.value?.nodes.find((node) => node.nodeId === String(id))?.kind
    if (kind === 'node' && traceResultIsStaleInLive(state, latestExecutionStart.value))
      return undefined
    return traceCanvasStatus(state, kind)
  }
  function activeFor(id: string | number | undefined) {
    return compatible.value && visible.value && id !== undefined
      ? states.value.get(String(id))?.auxiliary?.active
      : undefined
  }
  function pathActiveFor(sourceNodeId: string, targetNodeId: string) {
    if (!compatible.value || !visible.value) return false
    const sourceId = flow.getNodePriorityId(sourceNodeId)
    const targetId = flow.getNodePriorityId(targetNodeId)
    if (sourceId === undefined || targetId === undefined) return false
    return tracePathIsActive(states.value.get(String(sourceId)), states.value.get(String(targetId)))
  }
  function outlineFor(id: string | number | undefined) {
    if (id === undefined) return undefined
    const state = states.value.get(String(id))
    if (traceResultIsHistorical(state, currentEvent.value?.time ?? 0)) return undefined
    return statusFor(id)
  }
  function runsFor(id: string | number | undefined) {
    if (!compatible.value || !visible.value || id === undefined) return undefined
    return states.value.get(String(id))?.recentRuns
  }
  function describe(
    id: string | number | undefined,
    kind: 'node' | 'decorator' | 'service' = 'node'
  ) {
    if (!compatible.value || !visible.value || id === undefined) return undefined
    return describeTraceNode(kind, states.value.get(String(id)), statusFor(id))
  }
  watch(() => flow.documentVersion, clear, { flush: 'sync' })
  return {
    liveStatus,
    liveReason,
    recordingDirectory,
    liveFollowing,
    liveChoices,
    liveKey,
    liveDiscarded,
    disconnectLive,
    openLiveSettings,
    selectLiveStream,
    followLive,
    visible,
    loading,
    saving,
    source,
    recording,
    manifest,
    streams,
    streamKey,
    events,
    cursor,
    playing,
    speed,
    states,
    currentEvent,
    issue,
    compatible,
    gaps,
    pause,
    jump,
    play,
    selectStream,
    openFile,
    saveFile,
    demo,
    clear,
    statusFor,
    activeFor,
    pathActiveFor,
    outlineFor,
    runsFor,
    describe
  }
})
