import { promises as fs } from 'node:fs'
import type { FileAccess } from '../fileAccess'
import { pathKey } from '../ipcValidation'
import { atomicWriteFile } from '../atomicWrite'
import {
  updateDefinition,
  validateDefinitions,
  validatePropertyRegistry,
  findPropertyTypeReferences,
  type NodeDefinition,
  type PropertyRegistry
} from '../../shared/nodeConfig'

const writes = new Map<string, Promise<unknown>>()

export async function saveNodeDefinition(
  access: FileAccess,
  workspace: unknown,
  kind: unknown,
  originalName: unknown,
  definition: unknown,
  expectedContent: unknown,
  parentName: unknown = null
): Promise<string> {
  if (!['composite', 'decorator', 'task', 'service'].includes(kind as string))
    throw new Error('只允许编辑组合节点、装饰器、任务和服务配置')
  if (originalName !== null && typeof originalName !== 'string') throw new Error('原节点标识无效')
  if (parentName !== null && (typeof parentName !== 'string' || !parentName.trim()))
    throw new Error('父分组标识无效')
  if (typeof expectedContent !== 'string' || expectedContent.length > 4 * 1024 * 1024)
    throw new Error('配置快照无效或过大')
  if (
    !definition ||
    typeof definition !== 'object' ||
    JSON.stringify(definition).length > 1024 * 1024
  )
    throw new Error('节点配置无效或过大')
  const path = await access.configPath(workspace, kind)
  const key = pathKey(workspace as string)
  const operation = (writes.get(key) ?? Promise.resolve())
    .catch(() => {})
    .then(async () => {
      await access.configPath(workspace, kind)
      const current = (await fs.readFile(path, 'utf8')).replace(/^\uFEFF/, '')
      if (current !== expectedContent)
        throw new Error('配置已被其他窗口或程序修改，请重新加载后再保存')
      let registry: PropertyRegistry = {}
      try {
        registry = JSON.parse(
          (await fs.readFile(await access.configPath(workspace, 'property-types'), 'utf8')).replace(
            /^\uFEFF/,
            ''
          )
        )
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
      if (!registry || typeof registry !== 'object' || Array.isArray(registry))
        throw new Error('自定义参数类型配置无效')
      const items = JSON.parse(current)
      validateDefinitions(items, registry)
      validateDefinitions([definition], registry)
      const next = updateDefinition(
        items,
        originalName as string | null,
        definition as NodeDefinition,
        parentName as string | null
      )
      validateDefinitions(next, registry)
      const content = JSON.stringify(next, null, 2) + '\n'
      await access.configPath(workspace, kind)
      // 再次比较，避免校验期间出现的外部修改被覆盖。
      if ((await fs.readFile(path, 'utf8')).replace(/^\uFEFF/, '') !== current)
        throw new Error('配置已改变，请重新加载')
      await atomicWriteFile(path, content)
      return content
    })
  writes.set(key, operation)
  try {
    return await operation
  } finally {
    if (writes.get(key) === operation) writes.delete(key)
  }
}

export async function savePropertyType(
  access: FileAccess,
  workspace: unknown,
  originalName: unknown,
  name: unknown,
  definition: unknown,
  expectedContent: unknown
): Promise<string> {
  if (typeof name !== 'string' || !name.trim() || (originalName !== null && originalName !== name))
    throw new Error('已有类型不能改名')
  if (typeof expectedContent !== 'string' || expectedContent.length > 4 * 1024 * 1024)
    throw new Error('配置快照无效或过大')
  if (definition !== null) {
    if (JSON.stringify(definition)?.length > 1024 * 1024) throw new Error('参数类型过大')
    validatePropertyRegistry({ [name]: definition })
  }
  await access.configPath(workspace, 'property-types', true)
  const key = pathKey(workspace as string)
  const operation = (writes.get(key) ?? Promise.resolve())
    .catch(() => {})
    .then(async () => {
      const read = async () => {
        const path = await access.configPath(workspace, 'property-types', true)
        try {
          return (await fs.readFile(path, 'utf8')).replace(/^\uFEFF/, '')
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') return '{}'
          throw error
        }
      }
      const current = await read()
      if (current !== expectedContent)
        throw new Error('配置已被其他窗口或程序修改，请重新加载后再保存')
      const registry = JSON.parse(current)
      validatePropertyRegistry(registry)
      if (originalName === null ? Object.hasOwn(registry, name) : !Object.hasOwn(registry, name))
        throw new Error('参数类型已存在或已被删除，请重新加载')
      if (definition === null && originalName === null) throw new Error('请选择要删除的类型')
      const configs: Partial<
        Record<'composite' | 'task' | 'decorator' | 'service', NodeDefinition[]>
      > = {}
      const snapshots: Array<{ kind: string; content: string }> = []
      for (const kind of ['composite', 'task', 'decorator', 'service'] as const) {
        const content = await fs.readFile(await access.configPath(workspace, kind), 'utf8')
        configs[kind] = JSON.parse(content.replace(/^\uFEFF/, ''))
        snapshots.push({ kind, content })
      }
      const references = findPropertyTypeReferences(configs, name)
      if (
        references.length &&
        (definition === null ||
          registry[name].type !== (definition as PropertyRegistry[string]).type)
      )
        throw new Error(`该类型被 ${references.length} 个参数引用，不能删除或更换底层控件`)
      const next = { ...registry }
      if (definition === null) delete next[name]
      else next[name] = definition as PropertyRegistry[string]
      validatePropertyRegistry(next)
      for (const items of Object.values(configs)) validateDefinitions(items, next)
      const content = JSON.stringify(next, null, 2) + '\n'
      for (const snapshot of snapshots) {
        if (
          (await fs.readFile(await access.configPath(workspace, snapshot.kind), 'utf8')) !==
          snapshot.content
        )
          throw new Error('引用配置已改变，请重新加载')
      }
      if ((await read()) !== current) throw new Error('配置已改变，请重新加载')
      await atomicWriteFile(await access.configPath(workspace, 'property-types', true), content)
      return content
    })
  writes.set(key, operation)
  try {
    return await operation
  } finally {
    if (writes.get(key) === operation) writes.delete(key)
  }
}
