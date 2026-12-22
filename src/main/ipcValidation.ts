import { isAbsolute, resolve, extname } from 'node:path'
import type { ConfigKind } from '../shared/ipc'

export function validatePath(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length > 32768 ||
    value.includes('\0') ||
    !isAbsolute(value)
  ) {
    throw new Error('必须提供有效的绝对路径')
  }
  return resolve(value)
}

export function validateBtPath(value: unknown) {
  const path = validatePath(value)
  if (!['.bt', '.json'].includes(extname(path).toLowerCase()))
    throw new Error('仅支持 BT 或 JSON 文件')
  return path
}

export function pathKey(path: string) {
  const normalized = validatePath(path)
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized
}

export function validateConfigKind(value: unknown): ConfigKind {
  if (
    value !== 'composite' &&
    value !== 'task' &&
    value !== 'decorator' &&
    value !== 'service' &&
    value !== 'property-types'
  ) {
    throw new Error('无效的节点配置类型')
  }
  return value
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function validateProperties(value: unknown) {
  if (value === undefined) return
  if (!Array.isArray(value)) throw new Error('节点属性必须是数组')
  const primitive = (item: unknown) =>
    item === null ||
    typeof item === 'string' ||
    typeof item === 'boolean' ||
    (typeof item === 'number' && Number.isFinite(item))
  for (const property of value) {
    if (!isRecord(property) || typeof property.name !== 'string' || !property.name.trim())
      throw new Error('属性名称无效')
    if (
      property.value !== undefined &&
      !primitive(property.value) &&
      !(Array.isArray(property.value) && property.value.every(primitive))
    ) {
      throw new Error(`属性值无效：${property.name}`)
    }
  }
}

export function validateSavePayload(content: unknown, tree: unknown) {
  if (typeof content !== 'string' || Buffer.byteLength(content, 'utf8') > 16 * 1024 * 1024) {
    throw new Error('BT 内容必须是小于 16 MiB 的 JSON 文本')
  }
  const file: unknown = JSON.parse(content)
  if (
    !isRecord(file) ||
    file.version !== 1 ||
    !Array.isArray(file.nodes) ||
    !Array.isArray(file.edges)
  ) {
    throw new Error('无效的 BT 文件格式或版本')
  }
  const ids = new Set<string>()
  for (const node of file.nodes) {
    if (
      !isRecord(node) ||
      typeof node.id !== 'string' ||
      !node.id ||
      ids.has(node.id) ||
      !['composite', 'task'].includes(String(node.type))
    ) {
      throw new Error('BT 节点 ID 或类型无效')
    }
    ids.add(node.id)
    if (!isRecord(node.data) || typeof node.data.name !== 'string' || !node.data.name.trim())
      throw new Error('BT 节点缺少 name')
    validateProperties(node.data.properties)
    for (const key of ['decorators', 'services']) {
      const items = node.data[key]
      if (!Array.isArray(items)) throw new Error('BT 附件必须是数组')
      for (const item of items) {
        if (!isRecord(item) || typeof item.name !== 'string' || !item.name.trim())
          throw new Error('BT 附件无效')
        validateProperties(item.properties)
      }
    }
  }
  if (!ids.has('0')) throw new Error('BT 文件缺少根节点')
  for (const edge of file.edges) {
    if (
      !isRecord(edge) ||
      typeof edge.source !== 'string' ||
      typeof edge.target !== 'string' ||
      !ids.has(edge.source) ||
      !ids.has(edge.target)
    )
      throw new Error('BT 连线无效')
  }
  if (tree == null) return
  const pending: unknown[] = [tree]
  const visited = new Set<unknown>()
  while (pending.length) {
    const node = pending.pop()
    if (!isRecord(node) || visited.has(node) || visited.size >= 100000)
      throw new Error('导出树无效或包含循环引用')
    visited.add(node)
    if (
      (typeof node.nodeId !== 'string' &&
        !(typeof node.nodeId === 'number' && Number.isFinite(node.nodeId))) ||
      typeof node.type !== 'string'
    )
      throw new Error('导出节点无效')
    validateProperties(node.properties)
    for (const key of ['childNodes', 'decorators', 'services']) {
      if (node[key] === undefined) continue
      if (!Array.isArray(node[key])) throw new Error('导出节点集合必须是数组')
      pending.push(...node[key])
    }
  }
}

export function isTrustedRendererUrl(candidate: string, entry: string) {
  try {
    const url = new URL(candidate)
    const expected = new URL(entry)
    url.hash = ''
    expected.hash = ''
    return url.href === expected.href
  } catch {
    return false
  }
}

export function isAllowedExternalUrl(value: string) {
  try {
    return ['https:', 'http:'].includes(new URL(value).protocol)
  } catch {
    return false
  }
}
