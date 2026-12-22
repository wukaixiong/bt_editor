import {
  applyTraceEvent,
  TRACE_MAX_EVENTS,
  type TraceRecording,
  type TraceNodeState
} from '../../../shared/trace'
import type { LiveTraceItem } from '../../../shared/liveTrace'
import { TraceTimelineAssembler } from '../../../shared/traceTimeline'

export interface LiveStream {
  key: number
  recording: TraceRecording
  base: Map<string, TraceNodeState>
  latest: Map<string, TraceNodeState>
  discarded: number
}

export function liveStreamEnded(stream: LiveStream) {
  return stream.recording.events.at(-1)?.event === 'tree_stop'
}

export class LiveTraceBuffer {
  readonly streams = new Map<number, LiveStream>()
  private readonly timeline = new TraceTimelineAssembler()
  constructor(private readonly limit = TRACE_MAX_EVENTS) {}

  append(items: LiveTraceItem[]) {
    for (const item of items) {
      if (item.type === 'stream') {
        const key = this.timeline.open(item.key, item.header)
        if (this.streams.has(key)) continue
        this.streams.set(item.key, {
          key: item.key,
          recording: { header: item.header, events: [] },
          base: new Map(),
          latest: new Map(),
          discarded: 0
        })
      } else {
        const { key, event } = this.timeline.append(item.key, item.event)
        const stream = this.streams.get(key)
        if (!stream) throw new Error('缺少实时树流')
        stream.recording.events.push(event)
        applyTraceEvent(stream.latest, event)
        while (stream.recording.events.length > this.limit) {
          // 淘汰历史时保留边界状态，跨窗口运行的节点不会丢失高亮。
          applyTraceEvent(stream.base, stream.recording.events.shift()!)
          stream.discarded++
        }
        if (stream.base.size > 10000 || stream.latest.size > 10000)
          throw new Error('实时节点状态超限')
      }
    }
  }
}
