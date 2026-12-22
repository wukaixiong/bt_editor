import {
  LiveTraceDecoder,
  validateLiveTraceOptions,
  type LiveTraceNotification
} from '../../shared/liveTrace'
import {
  createLiveTraceTransport,
  TraceTransportError,
  type LiveTraceTransport
} from './liveTraceTransport'
import type { LiveTraceArchive } from './liveTraceArchive'

export class LiveTraceClient {
  private socket?: LiveTraceTransport
  private connectionId = ''
  private pending?: number
  private timer?: ReturnType<typeof setTimeout>
  private archive?: LiveTraceArchive
  private writing = false
  private delivery?: Promise<void>
  recordingFinished: Promise<void> = Promise.resolve()

  constructor(
    private readonly notify: (event: LiveTraceNotification) => void,
    private readonly createSocket: (url: string) => LiveTraceTransport = createLiveTraceTransport
  ) {}

  connect(input: unknown, archive?: LiveTraceArchive) {
    const options = validateLiveTraceOptions(input)
    this.disconnect()
    this.connectionId = options.id
    this.archive = archive
    this.writing = false
    this.delivery = undefined
    if (archive)
      this.notify({ connectionId: options.id, type: 'recording', directory: archive.directory })
    const socket = this.createSocket(options.url)
    this.socket = socket
    const decoder = new LiveTraceDecoder()
    const close = (reason: string, complete = false) => {
      if (this.socket === socket) this.disconnect(reason, complete)
    }
    this.timer = setTimeout(() => close(`${options.url}：连接或订阅超时`), 15000)
    socket.onopen = () => {
      try {
        clearTimeout(this.timer)
        this.timer = setTimeout(
          () => close(`${options.url}：连接已建立，但订阅超时，请检查协议和后端日志`),
          15000
        )
        socket.send(
          JSON.stringify({
            type: 'subscribe',
            token: options.token,
            sceneId: options.sceneId,
            lineId: options.lineId,
            monId: options.monId,
            seconds: options.seconds
          })
        )
        options.token = ''
        socket.onopen = null
      } catch {
        options.token = ''
        close('实时订阅发送失败')
      }
    }
    socket.onmessage = (event) => {
      if (this.socket !== socket) return
      try {
        const packet = decoder.decode(event.data)
        if (packet.type === 'ready') {
          // 初始快照可能比 ready 先抵达，不能覆盖其确认计时器。
          if (this.pending === undefined) clearTimeout(this.timer)
        } else if (packet.type === 'batch') {
          if (this.pending !== undefined) throw new Error('网关未等待上一批确认')
          clearTimeout(this.timer)
          this.pending = packet.id
          this.timer = setTimeout(() => close('编辑器消费超时，已停止实时采集'), 4500)
        }
        const deliver = () => {
          if (this.socket !== socket) return
          this.notify({ connectionId: options.id, type: 'packet', packet })
          if (packet.type === 'end' || packet.type === 'error')
            close(packet.reason, packet.type === 'end' && packet.complete)
        }
        if (archive && packet.type === 'batch') {
          this.writing = true
          this.delivery = archive
            .append(packet)
            .then(() => {
              if (this.socket === socket) this.writing = false
              deliver()
            })
            .catch(() => close('录制写入失败，请检查磁盘空间和文件权限'))
        } else if (archive && this.delivery && (packet.type === 'end' || packet.type === 'error')) {
          void this.delivery.then(deliver)
        } else deliver()
      } catch (error) {
        close(error instanceof Error ? error.message : '实时消息无效')
      }
    }
    socket.onerror = (event) =>
      close(
        `${options.url}：${event instanceof TraceTransportError ? event.message : 'WebSocket 连接失败，请检查协议、服务、网络和证书'}`
      )
    socket.onclose = () => close('连接已断开，轨迹可能不完整')
  }

  acknowledge(id: string, batch: number) {
    if (
      this.writing ||
      id !== this.connectionId ||
      batch !== this.pending ||
      !Number.isSafeInteger(batch)
    )
      return
    clearTimeout(this.timer)
    this.pending = undefined
    try {
      this.socket?.send(JSON.stringify({ type: 'ack', id: batch }))
    } catch {
      this.disconnect('实时确认发送失败')
    }
  }

  disconnect(reason = '已断开', complete = false) {
    clearTimeout(this.timer)
    this.pending = undefined
    const archive = this.archive
    this.archive = undefined
    this.writing = false
    if (archive) {
      const connectionId = this.connectionId
      this.recordingFinished = archive.finish(reason, complete).catch(() => {
        this.notify({
          connectionId,
          type: 'closed',
          reason: `录制结束写入失败，请检查 ${archive.directory}`
        })
      })
    }
    const socket = this.socket
    this.socket = undefined
    if (!socket) return
    socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null
    socket.close()
    this.notify({ connectionId: this.connectionId, type: 'closed', reason })
  }
}
