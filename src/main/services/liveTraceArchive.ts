import { appendFile, mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { LiveTracePacket } from '../../shared/liveTrace'
import { TRACE_MAX_BYTES, TRACE_MAX_EVENTS, type TraceHeader } from '../../shared/trace'
import { TraceTimelineAssembler } from '../../shared/traceTimeline'

export class LiveTraceArchive {
  private tail: Promise<void> = Promise.resolve()
  private readonly timeline = new TraceTimelineAssembler()
  private streams = new Map<
    number,
    { path: string; events: number; bytes: number; header: TraceHeader }
  >()
  private queued = 0
  private closing = false
  private failed = false
  private finished?: Promise<void>

  private constructor(readonly directory: string) {}

  static async create(parent: string) {
    const archive = new LiveTraceArchive(await mkdtemp(join(parent, 'bt-trace-')))
    await archive.metadata('recording_interrupted', false)
    return archive
  }

  append(packet: Extract<LiveTracePacket, { type: 'batch' }>): Promise<void> {
    if (this.closing || this.queued >= 2) return Promise.reject(new Error('录制写入积压或已结束'))
    this.queued++
    const work = this.tail
      .then(async () => {
        const lines = new Map<number, string[]>()
        for (const item of packet.items) {
          if (item.type === 'stream') {
            const key = this.timeline.open(item.key, item.header)
            if (this.streams.has(key)) continue
            const header = {
              ...item.header,
              capture: {
                complete: false,
                reason: 'recording_interrupted',
                window: 'subscription' as const
              }
            }
            const text = JSON.stringify(header) + '\n'
            const path = join(this.directory, `tree_${item.key}.jsonl`)
            await writeFile(path, text, { flag: 'wx' })
            this.streams.set(item.key, { path, events: 0, bytes: Buffer.byteLength(text), header })
          } else {
            const { key, event } = this.timeline.append(item.key, item.event)
            const stream = this.streams.get(key)
            if (!stream) throw new Error('录制缺少树流')
            const text = JSON.stringify(event) + '\n'
            stream.events++
            stream.bytes += Buffer.byteLength(text)
            if (stream.events > TRACE_MAX_EVENTS || stream.bytes > TRACE_MAX_BYTES - 4096)
              throw new Error('录制文件超过限额')
            if (!lines.has(key)) lines.set(key, [])
            lines.get(key)!.push(text)
          }
        }
        for (const [key, values] of lines)
          await appendFile(this.streams.get(key)!.path, values.join(''))
      })
      .catch((error) => {
        this.failed = true
        throw error
      })
      .finally(() => {
        this.queued--
      })
    this.tail = work
    return work
  }

  finish(reason: string, complete: boolean): Promise<void> {
    if (this.finished) return this.finished
    this.closing = true
    this.finished = (async () => {
      await this.tail.catch(() => {})
      const capture = {
        complete: complete && !this.failed,
        reason: this.failed ? 'file_write_failed' : reason.slice(0, 256),
        window: 'subscription' as const
      }
      for (const stream of this.streams.values())
        await appendFile(stream.path, JSON.stringify({ type: 'bt-trace-end', capture }) + '\n')
      await this.metadata(capture.reason, capture.complete)
    })()
    return this.finished
  }

  private metadata(reason: string, complete: boolean) {
    return writeFile(
      join(this.directory, 'capture.json'),
      JSON.stringify(
        {
          version: 1,
          window: 'subscription',
          complete,
          reason,
          streams: [...this.streams].map(([key, value]) => ({
            key,
            file: `tree_${key}.jsonl`,
            events: value.events,
            treeId: value.header.treeId
          }))
        },
        null,
        2
      )
    )
  }
}
