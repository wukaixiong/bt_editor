import type { Edge } from '@vue-flow/core'
import { cloneDeep } from 'lodash-es'
import { APP_MESSAGES, BtNodeType } from '@renderer/constants'
import type { CustomProperty, DecoratorCfg, NodeCfg, ServiceCfg } from '@renderer/models'
import type { BtNode } from '@renderer/types'
import { validateTreeStructure } from '@renderer/domain/treeValidation'

import type { SavedProperty, SavedBtFile, SavedBtNode } from '../../../shared/bt'

export interface BtFileData {
  version: number
  nodes: BtNode[]
  edges: Edge[]
}

export interface BtConfigCollections {
  compositeCfgs: NodeCfg[]
  taskCfgs: NodeCfg[]
  decoratorCfgs: DecoratorCfg[]
  serviceCfgs: ServiceCfg[]
}

export function parseBtFile(content: string): BtFileData {
  const file = JSON.parse(content.replace(/^\uFEFF/, ''))

  if (!Array.isArray(file?.nodes) || !Array.isArray(file?.edges)) {
    throw new Error(APP_MESSAGES.invalidBtFile)
  }

  if (file.version != null && file.version !== 1) {
    throw new Error(`不支持的行为树文件版本：${file.version}`)
  }
  for (const node of file.nodes) {
    if (!node || !isId(node.id) || !Object.values(BtNodeType).includes(node.type)) {
      throw new Error('节点 ID 或类型无效')
    }
    validateItem(node.data)
    for (const key of ['decorators', 'services']) {
      if (node.data[key] != null && !Array.isArray(node.data[key])) {
        throw new Error(`节点 ${node.id} 的 ${key} 必须是数组`)
      }
      for (const item of node.data[key] ?? []) validateItem(item)
    }
  }
  for (const edge of file.edges) {
    if (!edge || !isId(edge.source) || !isId(edge.target)) throw new Error('连线端点无效')
  }
  const result = {
    version: 1,
    nodes: file.nodes.map(normalizeNode),
    edges: file.edges.map(normalizeEdge)
  }
  const issues = validateTreeStructure(result.nodes, result.edges)
  if (issues.length) throw new Error(issues.join('\n'))
  return result
}

function isId(value: unknown) {
  return (
    (typeof value === 'string' && value.trim() !== '') ||
    (typeof value === 'number' && Number.isFinite(value))
  )
}

function validateItem(item: any) {
  if (!item || typeof item.name !== 'string' || !item.name.trim()) {
    throw new Error('节点或附件缺少有效的 name')
  }
  if (item.properties != null && !Array.isArray(item.properties)) {
    throw new Error(`${item.name} 的 properties 必须是数组`)
  }
  const names = new Set<string>()
  for (const property of item.properties ?? []) {
    if (
      !property ||
      typeof property.name !== 'string' ||
      !property.name.trim() ||
      names.has(property.name)
    ) {
      throw new Error(`${item.name} 存在无效或重复的属性名称`)
    }
    names.add(property.name)
  }
}

export function stringifyBtFile(data: BtFileData): string {
  return JSON.stringify(
    {
      version: 1,
      nodes: data.nodes.map(serializeNode),
      edges: data.edges.map(serializeEdge)
    } satisfies SavedBtFile,
    null,
    2
  )
}

export function hydrateBtFileData(
  data: BtFileData,
  configs: BtConfigCollections,
  warnings: string[] = []
): BtFileData {
  return {
    version: data.version,
    nodes: data.nodes.map((node) => hydrateNode(node, configs, warnings)),
    edges: data.edges
  }
}

function normalizeNode(node: any): BtNode {
  const type = Object.values(BtNodeType).includes(node.type) ? node.type : BtNodeType.task

  return {
    id: String(node.id),
    type,
    position: {
      x: Number(node.position?.x || 0),
      y: Number(node.position?.y || 0)
    },
    data: {
      ...node.data,
      properties: normalizeProperties(node.data?.properties || []),
      decorators: normalizeItems(node.data?.decorators || []),
      services: normalizeItems(node.data?.services || [])
    }
  }
}

function normalizeEdge(edge: any): Edge {
  const source = String(edge.source)
  const target = String(edge.target)

  return {
    id: edge.id ? String(edge.id) : `${target}->${source}`,
    source,
    target
  }
}

function serializeNode(node: BtNode): SavedBtNode {
  return {
    id: node.id,
    type: node.type,
    data: serializeNodeData(node.data)
  }
}

function serializeNodeData(data: any) {
  const {
    label: _label,
    icon: _icon,
    description: _description,
    help: _help,
    properties,
    decorators,
    services,
    ...rest
  } = data || {}

  return {
    ...rest,
    properties: serializeProperties(properties || []),
    decorators: (decorators || []).map(serializeItemData),
    services: (services || []).map(serializeItemData)
  }
}

function serializeItemData(data: any) {
  const {
    index: _index,
    label: _label,
    icon: _icon,
    description: _description,
    help: _help,
    properties,
    ...rest
  } = data || {}

  return {
    ...rest,
    properties: serializeProperties(properties || [])
  }
}

function serializeProperties(properties: CustomProperty[]): SavedProperty[] {
  return properties.map((property) => ({
    name: property.name,
    value: property.value ?? null
  }))
}

function serializeEdge(edge: Edge) {
  return {
    source: edge.source,
    target: edge.target
  }
}

function hydrateNode(node: BtNode, configs: BtConfigCollections, warnings: string[]): BtNode {
  const nodeCfgs = node.type === BtNodeType.composite ? configs.compositeCfgs : configs.taskCfgs
  const cfg = findCfg(nodeCfgs, node.data?.name)

  return {
    ...node,
    data: {
      ...hydrateItemData(node.data, cfg, warnings),
      decorators: (node.data?.decorators || []).map((decorator, index) =>
        hydrateItemData(
          { ...decorator, index: decorator.index ?? index + 1 },
          findCfg(configs.decoratorCfgs, decorator.name),
          warnings
        )
      ),
      services: (node.data?.services || []).map((service, index) =>
        hydrateItemData(
          { ...service, index: service.index ?? index + 1 },
          findCfg(configs.serviceCfgs, service.name),
          warnings
        )
      )
    }
  } as BtNode
}

function hydrateItemData(
  savedData: any,
  cfg: NodeCfg | DecoratorCfg | ServiceCfg | undefined,
  warnings: string[]
) {
  if (!cfg) {
    warnings.push(`找不到配置：${savedData.name}，已保留原始数据`)
    return {
      ...savedData,
      label: savedData.label || savedData.name,
      icon: savedData.icon || 'circle-question'
    }
  }
  const knownNames = new Set((cfg.properties || []).map((property) => property.name))
  const unknown = (savedData.properties || []).filter((property) => !knownNames.has(property.name))
  if (unknown.length)
    warnings.push(
      `${savedData.name} 保留了配置中不存在的属性：${unknown.map((property) => property.name).join('、')}`
    )

  return {
    ...savedData,
    label: cfg.label,
    icon: cfg.icon,
    description: cfg.description ?? '',
    help: cfg.help ?? '',
    properties: hydrateProperties(savedData?.properties || [], cfg.properties || [])
  }
}

function hydrateProperties(
  savedProperties: SavedProperty[],
  configProperties: CustomProperty[]
): CustomProperty[] {
  if (configProperties.length === 0) return savedProperties

  const savedValueByName = new Map(
    savedProperties.map((property) => [property.name, property.value])
  )
  const knownNames = new Set(configProperties.map((property) => property.name))
  return [
    ...cloneDeep(configProperties).map((property) => ({
      ...property,
      value: savedValueByName.has(property.name) ? savedValueByName.get(property.name) : null
    })),
    ...cloneDeep(savedProperties.filter((property) => !knownNames.has(property.name)))
  ] as CustomProperty[]
}

function normalizeItems(items: any[]) {
  return items.map((item, index) => ({
    ...item,
    index: item.index ?? index + 1,
    properties: normalizeProperties(item.properties || [])
  }))
}

function normalizeProperties(properties: Array<Partial<CustomProperty>>): CustomProperty[] {
  return properties.map((property) => ({
    ...property,
    value: property.value ?? null
  })) as CustomProperty[]
}

function findCfg<T extends NodeCfg | DecoratorCfg | ServiceCfg>(
  configs: T[],
  name?: string
): T | undefined {
  if (!name) return undefined

  for (const cfg of configs) {
    if (cfg.name === name && cfg.subItem === undefined) return cfg
    const subItem = findCfg((cfg.subItem || []) as T[], name)
    if (subItem) return subItem
  }

  return undefined
}
