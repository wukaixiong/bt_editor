import type { TraceEvent, TraceHeader } from './trace'

interface Timeline {
  key: number
  header: TraceHeader
  last?: TraceEvent
  ended: boolean
}

// 传输流在重启时会重新编号；界面与录制共用同一套连续时间线转换。
export class TraceTimelineAssembler {
  private timelines: Timeline[] = []
  private streams = new Map<number, { timeline: Timeline; offset?: number }>()

  open(key: number, header: TraceHeader): number {
    if (this.streams.has(key) || this.streams.size >= 32) throw new Error('实时树流重复或超限')
    let timeline = this.timelines.findLast(
      (item) =>
        item.header.treeId === header.treeId &&
        item.header.treeVersion === header.treeVersion &&
        item.ended
    )
    if (!timeline) {
      timeline = { key, header, ended: false }
      this.timelines.push(timeline)
    }
    this.streams.set(key, { timeline })
    timeline.ended = false
    return timeline.key
  }

  append(key: number, event: TraceEvent): { key: number; event: TraceEvent } {
    const stream = this.streams.get(key)
    if (!stream) throw new Error('缺少实时树流')
    const { timeline } = stream
    const previous = timeline.last
    // 共用采集时钟时保留真实间隔；重启后时钟归零时将其接到上一段末尾。
    stream.offset ??= Math.max(0, (previous?.time ?? event.time) - event.time)
    const joined = timeline.key !== key
    const next: TraceEvent = joined
      ? {
          ...event,
          sessionId: previous!.sessionId,
          actorId: previous!.actorId,
          seq: previous!.seq + 1,
          time: event.time + stream.offset,
          origin: {
            stream: key,
            sessionId: event.sessionId,
            actorId: event.actorId,
            seq: event.seq,
            time: event.time
          }
        }
      : event
    timeline.last = next
    timeline.ended = next.event === 'tree_stop'
    return { key: timeline.key, event: next }
  }
}
