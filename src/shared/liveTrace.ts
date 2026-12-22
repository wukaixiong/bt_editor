import { parseTrace, type TraceHeader, type TraceEvent } from './trace'

export function describeLiveTraceReason(reason: string): string {
  const reasons: Record<string, string> = {
    authentication_failed: '令牌不匹配',
    invalid_request: '订阅参数或协议无效',
    scene_unavailable: '场景不可用或场景调用失败',
    mon_not_found: '目标怪物不存在',
    actor_not_found: '目标怪物不存在',
    not_found: '目标对象不存在',
    already_recording: '该怪物已有录制或实时订阅',
    missing_trace_version: '行为树缺少轨迹版本，请重新导出部署',
    capture_slots_full: '采集并发槽位已满',
    timeout: '采集时长结束',
    manual: '手动停止',
    actor_removed: '目标怪物已移除',
    scene_down: '场景进程已退出',
    slow_consumer: '客户端消费过慢',
    buffer_overflow: '采集缓冲区溢出',
    live_limit_or_invalid_event: '达到实时限额或事件无效'
  }
  return reasons[reason] ? `${reasons[reason]} (${reason})` : reason
}

export interface LiveTraceTargetDraft {
  sceneId: number | null
  lineId: number | null
  monId: string
  seconds: number | null
  recordToFile: boolean
}

export interface LiveTraceOptions {
  id: string
  url: string
  token: string
  sceneId: number
  lineId: number
  monId: string
  seconds: number
  recordToFile?: boolean
}
export type LiveTraceItem =
  | { type: 'stream'; key: number; header: TraceHeader }
  | { type: 'event'; key: number; event: TraceEvent }
export type LiveTracePacket =
  | { type: 'ready' }
  | { type: 'batch'; id: number; items: LiveTraceItem[] }
  | { type: 'end'; reason: string; complete: boolean }
  | { type: 'error'; reason: string }
export type LiveTraceNotification = { connectionId: string } & (
  | { type: 'packet'; packet: LiveTracePacket }
  | { type: 'closed'; reason: string }
  | { type: 'recording'; directory: string }
)

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const integer = (value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): value is number =>
  Number.isSafeInteger(value) && Number(value) >= min && Number(value) <= max

export function isLiveTraceTargetDraft(value: unknown): value is LiveTraceTargetDraft {
  if (!object(value)) return false
  const { sceneId, lineId, monId, seconds, recordToFile } = value
  return (
    (sceneId === null || integer(sceneId, 1)) &&
    (lineId === null || integer(lineId)) &&
    typeof monId === 'string' &&
    monId.length <= 20 &&
    (seconds === null || integer(seconds, 1, 300)) &&
    typeof recordToFile === 'boolean'
  )
}

export function validateLiveTraceOptions(value: unknown): LiveTraceOptions {
  if (!object(value)) throw new Error('实时连接参数无效')
  const { id, url, token, sceneId, lineId, monId, seconds, recordToFile } = value
  if (recordToFile !== undefined && typeof recordToFile !== 'boolean')
    throw new Error('录制选项无效')
  if (typeof id !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(id)) throw new Error('连接标识无效')
  if (typeof url !== 'string' || url.length > 2048) throw new Error('网关地址无效')
  const parsed = new URL(url)
  if (
    !['tcp:', 'ws:', 'wss:'].includes(parsed.protocol) ||
    !parsed.hostname ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  )
    throw new Error('请输入不含凭据、查询参数的 tcp、ws 或 wss 地址')
  if (
    parsed.protocol === 'tcp:' &&
    (!parsed.port ||
      !integer(Number(parsed.port), 1, 65535) ||
      !['', '/'].includes(parsed.pathname))
  )
    throw new Error('TCP 地址须包含端口且不能包含路径，例如 tcp://127.0.0.1:17702')
  if (typeof token !== 'string' || new TextEncoder().encode(token).length > 4096)
    throw new Error('令牌必须是 4096 字节以内的字符串')
  if (!integer(sceneId, 1) || !integer(lineId) || !integer(seconds, 1, 300))
    throw new Error('场景、线路或时长无效')
  if (
    typeof monId !== 'string' ||
    !/^[1-9][0-9]{0,19}$/.test(monId) ||
    BigInt(monId) > 18446744073709551615n
  )
    throw new Error('怪物实例 ID 无效')
  const subscription = JSON.stringify({ type: 'subscribe', token, sceneId, lineId, monId, seconds })
  if (new TextEncoder().encode(subscription).length > 4096)
    throw new Error('实时订阅请求超过 4096 字节，请缩短令牌')
  return {
    id,
    url: parsed.href,
    token,
    sceneId,
    lineId,
    monId,
    seconds,
    recordToFile: recordToFile === true
  }
}

// 每连接独立校验，不容忍重复包、缺包或跨实例混用同一个流。
export class LiveTraceDecoder {
  private batch = 0
  private streams = new Map<number, { header: TraceHeader; last?: TraceEvent }>()
  private ended = false
  private bytes = 0

  decode(text: unknown): LiveTracePacket {
    if (
      this.ended ||
      typeof text !== 'string' ||
      text.length > 262144 ||
      new TextEncoder().encode(text).length > 262144
    )
      throw new Error('实时消息无效或过大')
    const value: unknown = JSON.parse(text)
    this.bytes += new TextEncoder().encode(text).length
    if (this.bytes > 16 * 1024 * 1024) throw new Error('实时会话数据超限，请重新连接')
    if (!object(value)) throw new Error('实时消息格式无效')
    if (value.type === 'ready') return { type: 'ready' }
    if (value.type === 'end' || value.type === 'error') {
      if (
        typeof value.reason !== 'string' ||
        value.reason.length > 256 ||
        (value.type === 'end' && typeof value.complete !== 'boolean')
      )
        throw new Error('实时结束消息无效')
      this.ended = true
      return value.type === 'end'
        ? { type: 'end', reason: value.reason, complete: value.complete as boolean }
        : { type: 'error', reason: value.reason }
    }
    if (
      value.type !== 'batch' ||
      value.id !== this.batch + 1 ||
      !Array.isArray(value.items) ||
      !value.items.length ||
      value.items.length > 256
    )
      throw new Error('实时批次乱序、缺失或超限')
    const items: LiveTraceItem[] = []
    for (const item of value.items) {
      if (!object(item) || !integer(item.key, 1, 32)) throw new Error('实时树流无效')
      if (item.type === 'stream') {
        if (this.streams.has(item.key)) throw new Error('实时树流重复')
        const header = parseTrace(
          JSON.stringify(item.header) +
            '\n' +
            JSON.stringify({
              sessionId: 'check',
              actorId: 'check',
              seq: 0,
              time: 0,
              event: 'tree_start'
            })
        ).header
        this.streams.set(item.key, { header })
        items.push({ type: 'stream', key: item.key, header })
      } else if (item.type === 'event') {
        const stream = this.streams.get(item.key)
        if (!stream) throw new Error('实时事件缺少文件头')
        const event = parseTrace(JSON.stringify(stream.header) + '\n' + JSON.stringify(item.event))
          .events[0]
        const last = stream.last
        if (
          last
            ? event.seq !== last.seq + 1 ||
              event.time < last.time ||
              event.actorId !== last.actorId ||
              event.sessionId !== last.sessionId ||
              last.event === 'tree_stop'
            : event.seq !== 0 || event.event !== 'tree_start'
        )
          throw new Error('实时事件乱序或实例不一致')
        stream.last = event
        items.push({ type: 'event', key: item.key, event })
      } else throw new Error('未知实时事件类型')
    }
    this.batch = value.id as number
    return { type: 'batch', id: this.batch, items }
  }
}
