import type { CustomProperty } from './bt'

export type DocumentKind = 'composite' | 'task' | 'decorator' | 'service'
export type DocumentationKind = DocumentKind | 'property-types'

export interface NodeConfigFields {
  name: string
  label: string
  icon?: string
  description?: string
  help?: string
  properties?: CustomProperty[]
}

/** node_config/*.json 中保存的节点或分组项。文件格式使用 snake_case。 */
export interface NodeDefinition extends NodeConfigFields {
  sub_item?: NodeDefinition[]
  [key: string]: unknown
}
export type NodeConfigFile = NodeDefinition[]
export type PropertyRegistry = Record<string, Partial<CustomProperty> & { type: string }>
export type PropertyTypesFile = PropertyRegistry
export const PROPERTY_CONTROLS = ['number', 'string', 'select', 'switch'] as const

export function validatePropertyRegistry(value: unknown): asserts value is PropertyRegistry {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('参数类型配置必须是对象')
  for (const [name, definition] of Object.entries(value)) {
    if (
      !name.trim() ||
      ['__proto__', 'constructor', 'prototype', ...PROPERTY_CONTROLS].includes(name)
    )
      throw new Error(`参数类型标识无效或与内置名称冲突：${name}`)
    if (
      !definition ||
      typeof definition !== 'object' ||
      Array.isArray(definition) ||
      !(PROPERTY_CONTROLS as readonly string[]).includes(definition.type)
    )
      throw new Error(`参数类型 ${name} 必须基于内置控件`)
    validateDefinitions([{ name, label: name, properties: [{ ...definition, name }] }], {})
    const defaultValue = definition.value
    if (defaultValue !== undefined && defaultValue !== null) {
      const expected = definition.type === 'switch' ? 'boolean' : definition.type
      if (expected !== 'select' && typeof defaultValue !== expected)
        throw new Error(`参数类型 ${name} 的默认值与控件不兼容`)
      if (
        definition.type === 'number' &&
        (!Number.isFinite(defaultValue) ||
          (definition.min !== undefined && defaultValue < Number(definition.min)) ||
          (definition.max !== undefined && defaultValue > Number(definition.max)))
      )
        throw new Error(`参数类型 ${name} 的默认值超出范围`)
      if (
        definition.type === 'string' &&
        ((definition.minlength !== undefined && defaultValue.length < definition.minlength) ||
          (definition.maxlength !== undefined && defaultValue.length > definition.maxlength) ||
          (definition.pattern && !new RegExp(definition.pattern).test(defaultValue)))
      )
        throw new Error(`参数类型 ${name} 的默认值不符合校验规则`)
      if (
        definition.type === 'select' &&
        !definition.options.some((option: unknown) => {
          if (typeof option === 'string') return option === defaultValue
          const item = option as Record<string, unknown>
          return ('value' in item ? item.value : Object.keys(item)[0]) === defaultValue
        })
      )
        throw new Error(`参数类型 ${name} 的默认值不在选项中`)
    }
  }
}

export interface PropertyTypeReference {
  kind: 'composite' | DocumentKind
  nodeName: string
  nodeLabel: string
  propertyName: string
}

export function findPropertyTypeReferences(
  configs: Partial<Record<PropertyTypeReference['kind'], NodeDefinition[]>>,
  name: string
): PropertyTypeReference[] {
  const references: PropertyTypeReference[] = []
  for (const [kind, items] of Object.entries(configs)) {
    const visit = (nodes: NodeDefinition[]) => {
      for (const node of nodes) {
        for (const property of node.properties ?? []) {
          if (property.type === name)
            references.push({
              kind: kind as PropertyTypeReference['kind'],
              nodeName: node.name,
              nodeLabel: node.label,
              propertyName: property.name
            })
        }
        if (node.sub_item) visit(node.sub_item)
      }
    }
    visit(items)
  }
  return references
}

export function flattenDefinitions(items: NodeDefinition[]): NodeDefinition[] {
  return items.flatMap((item) =>
    item.sub_item !== undefined ? flattenDefinitions(item.sub_item) : [item]
  )
}

export function findDefinitionParentGroup(items: NodeDefinition[], name: string): string | null {
  for (const item of items) {
    if (item.sub_item === undefined) continue
    if (item.sub_item.some((child) => child.name === name)) return item.name
    const nested = findDefinitionParentGroup(item.sub_item, name)
    if (nested !== null) return nested
  }
  return null
}

export function validatePropertyRules(property: CustomProperty) {
  for (const key of ['minlength', 'maxlength'] as const) {
    const limit = property[key]
    if (
      limit !== undefined &&
      (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 0)
    ) {
      throw new Error(`${key} 必须是非负整数`)
    }
  }
  if (
    property.minlength !== undefined &&
    property.maxlength !== undefined &&
    property.minlength > property.maxlength
  )
    throw new Error('minlength 不能大于 maxlength')
  if (property.pattern !== undefined) {
    if (typeof property.pattern !== 'string') throw new Error('pattern 必须是正则表达式字符串')
    new RegExp(property.pattern)
  }
  if (property.validationMessage !== undefined && typeof property.validationMessage !== 'string') {
    throw new Error('validationMessage 必须是字符串')
  }
}

export function validateDefinitions(
  value: unknown,
  registry: PropertyRegistry
): asserts value is NodeDefinition[] {
  if (!Array.isArray(value)) throw new Error('节点配置必须是数组')
  const names = new Set<string>()
  function visit(items: unknown[], depth: number) {
    if (depth > 20) throw new Error('节点分组层级过深')
    for (const item of items) {
      if (!item || typeof item !== 'object' || Array.isArray(item))
        throw new Error('节点配置必须是对象')
      const node = item as NodeDefinition
      if (typeof node.name !== 'string' || !node.name.trim() || names.has(node.name)) {
        throw new Error(`节点标识为空或重复：${node.name}`)
      }
      names.add(node.name)
      if (typeof node.label !== 'string' || !node.label.trim()) throw new Error('节点名称不能为空')
      for (const key of ['icon', 'description', 'help'] as const) {
        if (node[key] !== undefined && typeof node[key] !== 'string')
          throw new Error(`${key} 必须是文本`)
      }
      if (node.properties !== undefined && !Array.isArray(node.properties))
        throw new Error('properties 必须是数组')
      const properties = new Set<string>()
      for (const property of node.properties ?? []) {
        if (
          !property ||
          typeof property.name !== 'string' ||
          !property.name.trim() ||
          properties.has(property.name)
        ) {
          throw new Error(`${node.label} 存在空白或重复参数名`)
        }
        properties.add(property.name)
        const reference =
          property.type && Object.hasOwn(registry, property.type)
            ? registry[property.type]
            : undefined
        const resolved = {
          ...reference,
          ...property,
          type: reference?.type ?? property.type ?? 'string'
        }
        if (!(PROPERTY_CONTROLS as readonly string[]).includes(resolved.type)) {
          throw new Error(`参数 ${property.name} 的类型不存在：${property.type}`)
        }
        for (const key of ['label', 'tooltip', 'help', 'placeholder', 'suffix'] as const) {
          if (resolved[key] !== undefined && typeof resolved[key] !== 'string')
            throw new Error(`${property.name}.${key} 必须是文本`)
        }
        if (resolved.required !== undefined && typeof resolved.required !== 'boolean')
          throw new Error('required 必须是布尔值')
        validatePropertyRules(resolved)
        for (const key of ['min', 'max', 'precision', 'rows'] as const) {
          const number = resolved[key]
          if (number !== undefined && (number === '' || !Number.isFinite(Number(number))))
            throw new Error(`${property.name}.${key} 必须是数字`)
        }
        if (
          resolved.min !== undefined &&
          resolved.max !== undefined &&
          Number(resolved.min) > Number(resolved.max)
        )
          throw new Error('min 不能大于 max')
        if (
          resolved.precision !== undefined &&
          (!Number.isInteger(Number(resolved.precision)) ||
            Number(resolved.precision) < 0 ||
            Number(resolved.precision) > 100)
        )
          throw new Error('precision 必须是 0 到 100 的整数')
        if (
          resolved.inputType !== undefined &&
          !['text', 'textarea', 'password'].includes(resolved.inputType)
        )
          throw new Error('inputType 无效')
        if (resolved.type === 'select') {
          if (!Array.isArray(resolved.options)) throw new Error(`${property.name} 的选项必须是数组`)
          for (const option of resolved.options) {
            if (typeof option === 'string') continue
            if (!option || typeof option !== 'object' || Array.isArray(option))
              throw new Error('选项格式错误')
            if (
              'label' in option &&
              'value' in option &&
              typeof option.label === 'string' &&
              ['string', 'number', 'boolean'].includes(typeof option.value)
            )
              continue
            if (Object.keys(option).length === 1 && typeof Object.values(option)[0] === 'string')
              continue
            throw new Error('选项应为文本或包含 label、value 的对象')
          }
        }
      }
      if (node.sub_item !== undefined) {
        if (!Array.isArray(node.sub_item)) throw new Error('sub_item 必须是数组')
        visit(node.sub_item, depth + 1)
      }
    }
  }
  visit(value, 0)
}

// 更新单项而不是覆盖整个配置；既有标识和参数名不允许借此被删除或改名。
export function updateDefinition(
  items: NodeDefinition[],
  originalName: string | null,
  draft: NodeDefinition,
  parentName?: string | null
): NodeDefinition[] {
  const next = structuredClone(items)
  const findGroup = (name: string | null): NodeDefinition[] | undefined => {
    if (name === null) return next
    const visit = (nodes: NodeDefinition[]): NodeDefinition[] | undefined => {
      for (const node of nodes) {
        if (node.name === name && node.sub_item !== undefined) return node.sub_item
        if (node.sub_item) {
          const found = visit(node.sub_item)
          if (found) return found
        }
      }
      return undefined
    }
    return visit(next)
  }

  if (draft.sub_item !== undefined) {
    if (originalName !== null || draft.sub_item.length) throw new Error('只能新增空分组')
    const destination = findGroup(parentName)
    if (!destination) throw new Error('目标父分组不存在')
    destination.push(structuredClone(draft))
    return next
  }

  let source: NodeDefinition[] | undefined
  let original: NodeDefinition | undefined
  const locate = (nodes: NodeDefinition[]): boolean => {
    const index = nodes.findIndex(
      (item) => item.name === originalName && item.sub_item === undefined
    )
    if (index >= 0) {
      source = nodes
      original = nodes[index]
      return true
    }
    return nodes.some((item) => item.sub_item !== undefined && locate(item.sub_item))
  }
  if (originalName !== null && !locate(next)) throw new Error('已有节点不存在')
  if (original && draft.name !== originalName) throw new Error('已有节点标识不能修改')
  for (const property of original?.properties ?? []) {
    if (!draft.properties?.some((item) => item.name === property.name))
      throw new Error(`已有参数不能删除或改名：${property.name}`)
  }
  const destinationName =
    parentName === undefined && originalName !== null
      ? findDefinitionParentGroup(next, originalName)
      : (parentName ?? null)
  const destination = findGroup(destinationName)
  if (!destination) throw new Error('目标父分组不存在')
  if (original && source) {
    const oldIndex = source.indexOf(original)
    if (source === destination) {
      destination[oldIndex] = structuredClone(draft)
      return next
    }
    source.splice(oldIndex, 1)
  }
  destination.push(structuredClone(draft))
  return next
}
