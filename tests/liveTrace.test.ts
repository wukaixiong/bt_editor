import test from 'node:test'
import assert from 'node:assert/strict'
import {
  LiveTraceDecoder,
  validateLiveTraceOptions,
  type LiveTraceItem
} from '../src/shared/liveTrace'
import {
  liveStreamEnded,
  LiveTraceBuffer
} from '../src/renderer/src/infrastructure/liveTraceBuffer'
import { LiveTraceClient } from '../src/main/services/liveTrace'
import { createServer, type Socket } from 'node:net'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { TraceFrameDecoder, encodeTraceFrame } from '../src/main/services/liveTraceTransport'
import type { LiveTraceNotification } from '../src/shared/liveTrace'
import { LiveTraceArchive } from '../src/main/services/liveTraceArchive'
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseTrace, type TraceEvent } from '../src/shared/trace'

const header = {
  type: 'bt-trace' as const,
  version: 1 as const,
  treeId: 'test.bt',
  treeVersion: 'sha256:' + 'a'.repeat(64)
}
const event = (seq: number, kind = 'tick_start') => ({
  sessionId: 's',
  actorId: 'a',
  seq,
  time: seq,
  event: kind
})
const options = {
  id: 'test',
  url: 'ws://127.0.0.1:17702/bt-trace',
  token: 'vtnemo',
  sceneId: 1,
  lineId: 1,
  monId: '18446744073709551615',
  seconds: 30
}
const initial = () =>
  JSON.stringify({
    type: 'batch',
    id: 1,
    items: [
      { type: 'stream', key: 1, header },
      { type: 'event', key: 1, event: event(0, 'tree_start') }
    ]
  })

test('实时参数保留 64 位实例 ID，允许远程明文但拒绝非法地址和 URL 凭据', () => {
  assert.equal(validateLiveTraceOptions(options).monId, options.monId)
  assert.equal(
    validateLiveTraceOptions({ ...options, url: 'tcp://127.0.0.1:17702' }).url,
    'tcp://127.0.0.1:17702'
  )
  for (const url of [
    'tcp://192.168.1.1:17702',
    'tcp://trace.example.com:17702',
    'tcp://[2001:db8::1]:17702',
    'ws://192.168.1.1/bt-trace',
    'ws://trace.example.com:17702/bt-trace',
    'wss://trace.example.com/bt-trace'
  ]) {
    assert.equal(validateLiveTraceOptions({ ...options, url }).url, new URL(url).href)
  }
  for (const patch of [
    { url: 'file:///tmp/a' },
    { url: 'ws://user:password@localhost/' },
    { url: 'ws://localhost/?token=secret' },
    { url: 'tcp://:17702' },
    { url: 'tcp://localhost' },
    { url: 'tcp://localhost:0' },
    { url: 'tcp://localhost:17702/bt-trace' },
    { url: 'tcp://localhost:17702?token=secret' },
    { token: 'a'.repeat(4097) },
    { monId: '18446744073709551616' },
    { seconds: 301 },
    { sceneId: NaN }
  ]) {
    assert.throws(() => validateLiveTraceOptions({ ...options, ...patch }))
  }
})

test('令牌支持留空、短文本、中文和空格，拒绝非字符串和超大订阅', () => {
  for (const token of ['', 'a', 'vtnemo', '普通调试令牌', '  调试 token  ', ' ', 'x'.repeat(300)]) {
    assert.equal(validateLiveTraceOptions({ ...options, token }).token, token)
  }
  for (const token of [null, undefined, 123, [], {}, '中'.repeat(1366)]) {
    assert.throws(() => validateLiveTraceOptions({ ...options, token }), /令牌/)
  }
  for (const token of ['a'.repeat(4096), '\n'.repeat(2048), '中'.repeat(1350)]) {
    assert.throws(() => validateLiveTraceOptions({ ...options, token }), /订阅请求/)
  }
})

test('TCP 长度帧支持逐字节半包、粘包、UTF-8，拒绝非法长度和编码', () => {
  const packets = ['{"text":"中文"}', initial(), '{"type":"ready"}']
  const bytes = Buffer.concat(packets.map(encodeTraceFrame))
  for (const size of [1, 3, 7, bytes.length]) {
    const decoder = new TraceFrameDecoder()
    const decoded: string[] = []
    for (let index = 0; index < bytes.length; index += size)
      decoder.push(bytes.subarray(index, index + size), (text) => {
        decoded.push(text)
      })
    assert.deepEqual(decoded, packets)
  }
  for (const length of [0, 262145, 0xffffffff]) {
    const header = Buffer.alloc(4)
    header.writeUInt32BE(length)
    assert.throws(() => new TraceFrameDecoder().push(header, () => {}), /长度/)
  }
  assert.throws(() => new TraceFrameDecoder().push(Buffer.from([0, 0, 0, 1, 0xff]), () => {}))
  let calls = 0
  new TraceFrameDecoder().push(bytes, () => {
    calls++
    return false
  })
  assert.equal(calls, 1)
})

async function until(check: () => boolean) {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > 3000) throw new Error('TCP test timed out')
    await delay(10)
  }
}

test('真实 TCP 连接走订阅和消费 ACK，结束后关闭 Socket，支持错误和超大帧', async (t) => {
  const sockets = new Set<Socket>()
  const requests: { type: string; token?: string; monId?: string; id?: number }[] = []
  let peer: Socket | undefined
  const server = createServer((socket) => {
    sockets.add(socket)
    peer = socket
    socket.on('error', () => {})
    socket.on('close', () => sockets.delete(socket))
    const decoder = new TraceFrameDecoder()
    socket.on('data', (data) =>
      decoder.push(data, (text) => {
        const request = JSON.parse(text)
        requests.push(request)
        if (request.type === 'subscribe') {
          // ready 和初始快照粘包，并在四字节长度头中间切开。
          const bytes = Buffer.concat([
            encodeTraceFrame('{"type":"ready"}'),
            encodeTraceFrame(initial())
          ])
          socket.write(bytes.subarray(0, 2))
          socket.write(bytes.subarray(2))
        }
      })
    )
  })
  const notifications: LiveTraceNotification[] = []
  const client = new LiveTraceClient((event) => notifications.push(event))
  t.after(async () => {
    client.disconnect()
    for (const socket of sockets) socket.destroy()
    await new Promise<void>((done) => server.close(() => done()))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const tcpOptions = { ...options, url: `tcp://127.0.0.1:${address.port}` }
  client.connect(tcpOptions)
  await until(() => notifications.some((n) => n.type === 'packet' && n.packet.type === 'batch'))
  assert.equal(requests[0].token, options.token)
  assert.equal(requests[0].monId, options.monId)
  await delay(20)
  assert.equal(requests.length, 1)
  client.acknowledge(options.id, 1)
  await until(() => requests.length === 2)
  assert.deepEqual(requests[1], { type: 'ack', id: 1 })
  peer!.write(encodeTraceFrame('{"type":"end","reason":"timeout","complete":true}'))
  await until(() => notifications.some((n) => n.type === 'closed'))
  await until(() => sockets.size === 0)

  notifications.length = 0
  client.connect(tcpOptions)
  await until(() => notifications.some((n) => n.type === 'packet' && n.packet.type === 'batch'))
  peer!.write(Buffer.from([0, 4, 0, 1]))
  await until(() => notifications.some((n) => n.type === 'closed'))
  await until(() => sockets.size === 0)

  notifications.length = 0
  client.connect(tcpOptions)
  await until(() => notifications.some((n) => n.type === 'packet' && n.packet.type === 'batch'))
  peer!.write(encodeTraceFrame('{"type":"error","reason":"authentication_failed"}'))
  await until(() => notifications.some((n) => n.type === 'closed'))
  assert.ok(notifications.some((n) => n.type === 'packet' && n.packet.type === 'error'))
  await until(() => sockets.size === 0)
  for (const token of ['', '  中文 token  ']) {
    notifications.length = 0
    requests.length = 0
    client.connect({ ...tcpOptions, token })
    await until(() => notifications.some((n) => n.type === 'packet' && n.packet.type === 'batch'))
    assert.equal(requests[0].token, token)
    client.disconnect()
    await until(() => sockets.size === 0)
  }
})
test('实时批次严格校验头、顺序、跨批次时间和实例', () => {
  for (const bad of [event(2), { ...event(1), time: -1 }, { ...event(1), actorId: 'b' }]) {
    const decoder = new LiveTraceDecoder()
    decoder.decode(initial())
    assert.throws(() =>
      decoder.decode(
        JSON.stringify({ type: 'batch', id: 2, items: [{ type: 'event', key: 1, event: bad }] })
      )
    )
  }
  const decoder = new LiveTraceDecoder()
  decoder.decode(initial())
  assert.throws(() => decoder.decode(initial()))
  assert.throws(() => new LiveTraceDecoder().decode('x'.repeat(262145)))
})
test('实时历史淘汰保留状态检查点，不丢失跨窗口 running 节点', () => {
  const buffer = new LiveTraceBuffer(2)
  const items: LiveTraceItem[] = [
    { type: 'stream', key: 1, header },
    { type: 'event', key: 1, event: { ...event(0), event: 'tree_start' } },
    { type: 'event', key: 1, event: { ...event(1), event: 'node_enter', nodeId: '5' } },
    { type: 'event', key: 1, event: { ...event(2), event: 'tick_start' } },
    { type: 'event', key: 1, event: { ...event(3), event: 'tick_end' } }
  ]
  buffer.append(items)
  const stream = buffer.streams.get(1)!
  assert.equal(stream.recording.events.length, 2)
  assert.equal(stream.discarded, 2)
  assert.equal(stream.base.get('5')?.status, 'running')
  assert.deepEqual(stream.base.get('5')?.recentRuns, [{ seq: 1, status: 'running' }])
  buffer.append([
    {
      type: 'event',
      key: 1,
      event: { ...event(4), event: 'node_exit', nodeId: '5', status: 'success' }
    }
  ])
  assert.deepEqual(stream.latest.get('5')?.recentRuns, [{ seq: 1, status: 'success' }])
})

test('实时辅助监听经过协议解析和历史淘汰后仍保留，检查失败不取消监听', () => {
  const decoder = new LiveTraceDecoder()
  const buffer = new LiveTraceBuffer(2)
  const items: LiveTraceItem[] = [
    { type: 'stream', key: 1, header },
    { type: 'event', key: 1, event: { ...event(0), event: 'tree_start' } },
    {
      type: 'event',
      key: 1,
      event: {
        ...event(1),
        event: 'auxiliary_state',
        nodeId: '2',
        values: { kind: 'decorator', active: true, flowAbortMode: 'low_priority' }
      }
    },
    {
      type: 'event',
      key: 1,
      event: { ...event(2), event: 'decorator_check', nodeId: '2', status: 'failure' }
    },
    { type: 'event', key: 1, event: { ...event(3), event: 'tick_end' } }
  ]
  const packet = decoder.decode(JSON.stringify({ type: 'batch', id: 1, items }))
  assert.equal(packet.type, 'batch')
  if (packet.type !== 'batch') throw new Error('Unexpected packet')
  buffer.append(packet.items)
  const stream = buffer.streams.get(1)!
  assert.equal(stream.base.get('2')?.auxiliary?.active, true)
  assert.equal(stream.latest.get('2')?.auxiliary?.active, true)
  assert.equal(stream.latest.get('2')?.status, 'failure')
})

test('行为树重启拼接为连续时间线，保留事件来源并清空上一段状态', () => {
  const buffer = new LiveTraceBuffer()
  buffer.append([
    { type: 'stream', key: 1, header },
    { type: 'event', key: 1, event: { ...event(0), event: 'tree_start' } },
    { type: 'event', key: 1, event: { ...event(1), event: 'node_enter', nodeId: '5' } },
    { type: 'event', key: 1, event: { ...event(2), event: 'tree_stop' } },
    { type: 'stream', key: 2, header },
    { type: 'event', key: 2, event: { ...event(0), actorId: 'restarted', event: 'tree_start' } },
    {
      type: 'event',
      key: 2,
      event: { ...event(1), actorId: 'restarted', event: 'node_enter', nodeId: '6' }
    }
  ])
  assert.equal(buffer.streams.size, 1)
  const timeline = buffer.streams.get(1)!
  assert.equal(liveStreamEnded(timeline), false)
  assert.deepEqual(
    timeline.recording.events.map((item) => item.seq),
    [0, 1, 2, 3, 4]
  )
  assert.deepEqual(
    timeline.recording.events.map((item) => item.time),
    [0, 1, 2, 2, 3]
  )
  assert.equal(timeline.recording.events[3].origin?.actorId, 'restarted')
  assert.equal(timeline.latest.has('5'), false)
  assert.equal(timeline.latest.get('6')?.status, 'running')
  const parsed = parseTrace(
    [header, ...timeline.recording.events].map((item) => JSON.stringify(item)).join('\n')
  )
  assert.equal(parsed.events.length, 5)
})

test('连续时间线保留共用时钟间隔，不混合并行树或不同版本', () => {
  const buffer = new LiveTraceBuffer()
  buffer.append([
    { type: 'stream', key: 1, header },
    { type: 'event', key: 1, event: { ...event(0), event: 'tree_start' } },
    { type: 'stream', key: 2, header },
    { type: 'event', key: 2, event: { ...event(0), event: 'tree_start' } },
    { type: 'event', key: 1, event: { ...event(1), event: 'tree_stop' } },
    { type: 'stream', key: 3, header },
    { type: 'event', key: 3, event: { ...event(0), time: 5000, event: 'tree_start' } },
    { type: 'event', key: 3, event: { ...event(1), time: 5100, event: 'tree_stop' } },
    { type: 'stream', key: 4, header: { ...header, treeVersion: 'sha256:' + 'b'.repeat(64) } },
    { type: 'event', key: 4, event: { ...event(0), event: 'tree_start' } }
  ])
  assert.equal(buffer.streams.size, 3)
  assert.deepEqual(
    buffer.streams.get(1)!.recording.events.map((item) => item.time),
    [0, 1, 5000, 5100]
  )
  assert.equal(buffer.streams.get(2)!.recording.events.length, 1)
  assert.equal(buffer.streams.get(4)!.recording.events.length, 1)
})
test('主进程仅在对应窗口消费确认后 ACK；重复批次会关闭连接', () => {
  const sent: string[] = []
  let closed = false
  const socket = {
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    send: (data: string) => sent.push(data),
    close: () => {
      closed = true
    }
  } as unknown as WebSocket
  const notifications: unknown[] = []
  const client = new LiveTraceClient(
    (event) => notifications.push(event),
    () => socket
  )
  client.connect(options)
  socket.onopen!(new Event('open'))
  assert.equal(JSON.parse(sent[0]).token, options.token)
  socket.onmessage!(new MessageEvent('message', { data: initial() }))
  client.acknowledge('wrong', 1)
  assert.equal(sent.length, 1)
  client.acknowledge(options.id, 1)
  assert.deepEqual(JSON.parse(sent[1]), { type: 'ack', id: 1 })
  socket.onmessage!(new MessageEvent('message', { data: initial() }))
  assert.equal(closed, true)
  assert.ok(notifications.length >= 2)
})

test('主进程录制超过 UI 窗口的全部事件，文件可重新回放且不包含令牌', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bt-live-record-'))
  try {
    const archive = await LiveTraceArchive.create(root)
    const buffer = new LiveTraceBuffer(1000)
    const fullBuffer = new LiveTraceBuffer()
    const decoder = new LiveTraceDecoder()
    let seq = 0
    for (let batch = 1; batch <= 6; batch++) {
      const items: LiveTraceItem[] = batch === 1 ? [{ type: 'stream', key: 1, header }] : []
      for (let i = 0; i < 200; i++) {
        items.push({
          type: 'event',
          key: 1,
          event: event(seq, seq === 0 ? 'tree_start' : 'tick_start') as TraceEvent
        })
        seq++
      }
      const packet = decoder.decode(JSON.stringify({ type: 'batch', id: batch, items }))
      assert.equal(packet.type, 'batch')
      if (packet.type !== 'batch') throw new Error('wrong packet')
      await archive.append(packet)
      buffer.append(packet.items)
      fullBuffer.append(packet.items)
    }
    await archive.finish('timeout', true)
    const bytes = await readFile(join(archive.directory, 'tree_1.jsonl'), 'utf8')
    const recording = parseTrace(bytes)
    assert.equal(recording.events.length, 1200)
    assert.equal(buffer.streams.get(1)?.recording.events.length, 1000)
    assert.equal(buffer.streams.get(1)?.discarded, 200)
    assert.equal(fullBuffer.streams.get(1)?.recording.events.length, 1200)
    assert.equal(fullBuffer.streams.get(1)?.discarded, 0)
    assert.equal(recording.header.capture?.complete, true)
    assert.equal(bytes.includes(options.token), false)
    assert.equal(
      JSON.parse(await readFile(join(archive.directory, 'capture.json'), 'utf8')).complete,
      true
    )

    const broken = await LiveTraceArchive.create(root)
    const first = new LiveTraceDecoder().decode(initial())
    if (first.type !== 'batch') throw new Error('wrong packet')
    await broken.append(first)
    await broken.finish('connection_reset', false)
    assert.equal(
      parseTrace(await readFile(join(broken.directory, 'tree_1.jsonl'), 'utf8')).header.capture
        ?.complete,
      false
    )

    const failure = await LiveTraceArchive.create(root)
    await mkdir(join(failure.directory, 'tree_1.jsonl'))
    await assert.rejects(failure.append(first))
    await failure.finish('timeout', true)
    const metadata = JSON.parse(await readFile(join(failure.directory, 'capture.json'), 'utf8'))
    assert.equal(metadata.complete, false)
    assert.equal(metadata.reason, 'file_write_failed')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('TCP 连接被拒绝包含地址和错误码，不泄露令牌', async () => {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  await new Promise<void>((done) => server.close(() => done()))
  const notifications: LiveTraceNotification[] = []
  const client = new LiveTraceClient((item) => notifications.push(item))
  try {
    client.connect({ ...options, url: `tcp://127.0.0.1:${address.port}` })
    await until(() => notifications.some((item) => item.type === 'closed'))
    const result = notifications.find((item) => item.type === 'closed')!
    if (result.type !== 'closed') throw new Error('wrong notification')
    assert.match(result.reason, /127\.0\.0\.1.*连接被拒绝.*ECONNREFUSED/)
    assert.equal(result.reason.includes(options.token), false)
  } finally {
    client.disconnect()
  }
})

test('录制写入后才向渲染层交付批次，正常结束及手动断开均完成文件收尾', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bt-live-ack-'))
  const notifications: LiveTraceNotification[] = []
  const sent: string[] = []
  const socket = {
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    send: (text: string) => sent.push(text),
    close: () => {}
  } as unknown as WebSocket
  const client = new LiveTraceClient(
    (item) => notifications.push(item),
    () => socket
  )
  try {
    const archive = await LiveTraceArchive.create(root)
    client.connect(options, archive)
    socket.onopen!(new Event('open'))
    socket.onmessage!(new MessageEvent('message', { data: initial() }))
    client.acknowledge(options.id, 1)
    assert.equal(sent.length, 1)
    await until(() =>
      notifications.some((item) => item.type === 'packet' && item.packet.type === 'batch')
    )
    client.acknowledge(options.id, 1)
    assert.equal(sent.length, 2)
    socket.onmessage!(
      new MessageEvent('message', {
        data: JSON.stringify({ type: 'end', reason: 'timeout', complete: true })
      })
    )
    await until(() => notifications.some((item) => item.type === 'closed'))
    await client.recordingFinished
    assert.equal(
      parseTrace(await readFile(join(archive.directory, 'tree_1.jsonl'), 'utf8')).header.capture
        ?.complete,
      true
    )
    const interrupted = await LiveTraceArchive.create(root)
    client.connect(options, interrupted)
    socket.onopen!(new Event('open'))
    socket.onmessage!(new MessageEvent('message', { data: initial() }))
    client.disconnect()
    await client.recordingFinished
    assert.equal(
      parseTrace(await readFile(join(interrupted.directory, 'tree_1.jsonl'), 'utf8')).header.capture
        ?.complete,
      false
    )
  } finally {
    client.disconnect()
    await client.recordingFinished
    await rm(root, { recursive: true, force: true })
  }
})
