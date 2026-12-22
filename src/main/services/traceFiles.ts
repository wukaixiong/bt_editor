import { open } from 'node:fs/promises'
import { atomicWriteFile } from '../atomicWrite'
import { parseTrace, TRACE_MAX_BYTES, type TraceRecording } from '../../shared/trace'

export function serializeTraceFile(recording: TraceRecording) {
  const capture = recording.header.capture
  const lines = [
    JSON.stringify(recording.header),
    ...recording.events.map((event) => JSON.stringify(event))
  ]
  if (capture) lines.push(JSON.stringify({ type: 'bt-trace-end', capture }))
  const content = lines.join('\n') + '\n'
  parseTrace(content)
  return content
}

export async function saveTraceFile(filePath: string, recording: TraceRecording) {
  const content = serializeTraceFile(recording)
  await atomicWriteFile(filePath, content)
  return { filePath }
}

export async function readTraceFile(filePath: string) {
  const file = await open(filePath, 'r')
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > TRACE_MAX_BYTES)
      throw new Error('请选择不超过 16 MB 的轨迹文件')
    // 有界读取，文件在检查后继续增长也不会无限占用主进程内存。
    const buffer = Buffer.alloc(TRACE_MAX_BYTES + 1)
    let length = 0
    while (length < buffer.length) {
      const { bytesRead } = await file.read(buffer, length, buffer.length - length, null)
      if (!bytesRead) break
      length += bytesRead
    }
    if (length > TRACE_MAX_BYTES) throw new Error('轨迹文件不能超过 16 MB')
    return { filePath, recording: parseTrace(buffer.subarray(0, length).toString('utf8')) }
  } finally {
    await file.close()
  }
}
