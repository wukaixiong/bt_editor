import { createConnection } from 'node:net'

export class TraceTransportError extends Event {
  constructor(
    readonly code: string,
    readonly message: string
  ) {
    super('error')
  }
}

export function describeSocketError(code: string): string {
  const reasons: Record<string, string> = {
    ECONNREFUSED: '连接被拒绝，请检查监听地址、端口及网关是否启动',
    ETIMEDOUT: '连接超时，请检查路由和防火墙',
    ENOTFOUND: '网关域名无法解析',
    EHOSTUNREACH: '目标主机不可达',
    ENETUNREACH: '目标网络不可达',
    ECONNRESET: '连接被对端重置，请检查网关协议及服务状态',
    EACCES: '连接被系统权限或安全软件拒绝'
  }
  return `${reasons[code] ?? 'TCP 连接失败'} (${code})`
}

export interface LiveTraceTransport {
  onopen: ((event: Event) => void) | null
  onmessage: ((event: MessageEvent) => void) | null
  onerror: ((event: Event) => void) | null
  onclose: ((event: CloseEvent | Event) => void) | null
  send(data: string): void
  close(): void
}

export const MAX_TRACE_FRAME_BYTES = 262144

export function encodeTraceFrame(text: string): Buffer {
  const payload = Buffer.from(text, 'utf8')
  if (!payload.length || payload.length > MAX_TRACE_FRAME_BYTES) throw new Error('轨迹消息长度无效')
  const frame = Buffer.allocUnsafe(payload.length + 4)
  frame.writeUInt32BE(payload.length)
  payload.copy(frame, 4)
  return frame
}

// 四字节大端长度不包含自身。逐段拷贝，避免半包反复拼接造成二次方开销。
export class TraceFrameDecoder {
  private header = Buffer.alloc(4)
  private headerSize = 0
  private payload?: Buffer
  private payloadSize = 0
  private utf8 = new TextDecoder('utf-8', { fatal: true })

  push(chunk: Buffer, emit: (text: string) => boolean | void) {
    let offset = 0
    while (offset < chunk.length) {
      if (!this.payload) {
        const count = Math.min(4 - this.headerSize, chunk.length - offset)
        chunk.copy(this.header, this.headerSize, offset, offset + count)
        this.headerSize += count
        offset += count
        if (this.headerSize < 4) return
        const size = this.header.readUInt32BE()
        if (!size || size > MAX_TRACE_FRAME_BYTES) throw new Error('轨迹消息长度无效或超限')
        this.payload = Buffer.allocUnsafe(size)
        this.payloadSize = 0
      }
      const count = Math.min(this.payload.length - this.payloadSize, chunk.length - offset)
      chunk.copy(this.payload, this.payloadSize, offset, offset + count)
      this.payloadSize += count
      offset += count
      if (this.payloadSize === this.payload.length) {
        const text = this.utf8.decode(this.payload)
        this.payload = undefined
        this.headerSize = 0
        if (emit(text) === false) return
      }
    }
  }
}

export function createLiveTraceTransport(url: string): LiveTraceTransport {
  const address = new URL(url)
  if (address.protocol !== 'tcp:') return new WebSocket(url)

  const socket = createConnection({
    host: address.hostname.replace(/^\[|\]$/g, ''),
    port: Number(address.port)
  })
  const decoder = new TraceFrameDecoder()
  let closed = false
  const transport: LiveTraceTransport = {
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    send(text) {
      if (closed || socket.destroyed) throw new Error('实时连接已关闭')
      if (Buffer.byteLength(text, 'utf8') > 4096) throw new Error('实时请求过大')
      if (socket.writableLength > 8192) throw new Error('实时请求发送积压')
      socket.write(encodeTraceFrame(text))
    },
    close() {
      closed = true
      socket.destroy()
    }
  }
  socket.setNoDelay(true)
  socket.on('connect', () => transport.onopen?.(new Event('open')))
  socket.on('data', (chunk) => {
    if (closed) return
    try {
      decoder.push(chunk, (text) => {
        transport.onmessage?.(new MessageEvent('message', { data: text }))
        return !closed
      })
    } catch {
      transport.onerror?.(
        new TraceTransportError('INVALID_FRAME', '收到无效 TCP 帧，请确认端口使用原生 TCP 轨迹协议')
      )
      transport.close()
    }
  })
  socket.on('error', (error: NodeJS.ErrnoException) => {
    const code = error.code ?? 'UNKNOWN'
    if (!closed) transport.onerror?.(new TraceTransportError(code, describeSocketError(code)))
    transport.close()
  })
  socket.on('close', () => {
    closed = true
    transport.onclose?.(new Event('close'))
  })
  return transport
}
