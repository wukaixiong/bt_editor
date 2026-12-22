import { cloneDeep } from 'lodash-es'
import type { BtNode } from '@renderer/types'
import type { CustomProperty, DecoratorCfg, NodeCfg, ServiceCfg } from '@renderer/models'
import {
  getPropertyValidationError,
  isEmptyPropertyValue
} from '@renderer/domain/propertyValidation'
import type { BtConfigCollections } from './btFile'

type ConfigTargetType = 'node' | 'decorator' | 'service'
type ConfigItem = NodeCfg | DecoratorCfg | ServiceCfg

export interface ConfigSyncIssue {
  code: 'missing-definition' | 'required-empty' | 'invalid-value'
  propertyName?: string
  message: string
}

export interface ConfigSyncChange {
  key: string
  nodeId: string
  targetType: ConfigTargetType
  itemIndex?: number
  label: string
  metadataChanged: boolean
  addedProperties: string[]
  retainedProperties: string[]
  changedProperties: string[]
  missingDefinition: boolean
  issues: ConfigSyncIssue[]
  requiresReview: boolean
}

export interface ConfigSyncSummary {
  changedItems: number
  metadataChanges: number
  addedProperties: number
  retainedProperties: number
  changedProperties: number
  missingDefinitions: number
  issues: number
}

export interface ConfigSyncPlan {
  nodes: BtNode[]
  changes: ConfigSyncChange[]
  summary: ConfigSyncSummary
  requiresReview: boolean
}

function findConfig<T extends ConfigItem>(configs: T[], name?: string): T | undefined {
  if (!name) return undefined
  for (const cfg of configs) {
    if (cfg.name === name && cfg.subItem === undefined) return cfg
    const child = findConfig((cfg.subItem ?? []) as T[], name)
    if (child) return child
  }
  return undefined
}

function propertyDefinitionKey(property: CustomProperty) {
  const { value: _value, ...definition } = property
  return JSON.stringify(definition)
}

function propertyDisplayName(property: CustomProperty) {
  return property.label || property.name
}

function optionValues(property: CustomProperty) {
  return (property.options ?? []).map((option) => {
    if (typeof option === 'string') return option
    if ('value' in option) return option.value
    const entries = Object.entries(option)
    return entries.length === 1 ? entries[0][0] : undefined
  })
}

function getCompatibilityIssues(property: CustomProperty): ConfigSyncIssue[] {
  const name = property.name
  const displayName = propertyDisplayName(property)
  const customMessage = property.validationMessage

  if (isEmptyPropertyValue(property.value)) {
    if (property.required !== true) return []
    return [{ code: 'required-empty', propertyName: name, message: `必填参数“${displayName}”为空` }]
  }

  if (property.type === 'number') {
    if (typeof property.value !== 'number' || !Number.isFinite(property.value)) {
      return [
        {
          code: 'invalid-value',
          propertyName: name,
          message: customMessage || `参数“${displayName}”必须是有效数字`
        }
      ]
    }
    if (property.min !== undefined && property.value < Number(property.min)) {
      return [
        {
          code: 'invalid-value',
          propertyName: name,
          message: customMessage || `参数“${displayName}”不能小于 ${property.min}`
        }
      ]
    }
    if (property.max !== undefined && property.value > Number(property.max)) {
      return [
        {
          code: 'invalid-value',
          propertyName: name,
          message: customMessage || `参数“${displayName}”不能大于 ${property.max}`
        }
      ]
    }
    return []
  }

  if (property.type === 'switch') {
    return typeof property.value === 'boolean'
      ? []
      : [
          {
            code: 'invalid-value',
            propertyName: name,
            message: customMessage || `参数“${displayName}”必须是 true 或 false`
          }
        ]
  }

  if (property.type === 'select') {
    const values = optionValues(property)
    return values.some((value) => Object.is(value, property.value))
      ? []
      : [
          {
            code: 'invalid-value',
            propertyName: name,
            message: customMessage || `参数“${displayName}”的值不在新选项内`
          }
        ]
  }

  if (property.type === 'string') {
    const error = getPropertyValidationError(property)
    return error
      ? [{ code: 'invalid-value', propertyName: name, message: `参数“${displayName}”：${error}` }]
      : []
  }

  return []
}

interface SyncOneOptions {
  itemIndex?: number
  parentLabel?: string
}

function syncOne(
  nodeId: string,
  targetType: ConfigTargetType,
  savedData: any,
  cfg: ConfigItem | undefined,
  options: SyncOneOptions = {}
): { data: any; change: ConfigSyncChange | null } {
  const key = `${nodeId}:${targetType}:${options.itemIndex ?? ''}`
  const fallbackName = savedData?.label || savedData?.name || '未命名'
  const baseLabel =
    targetType === 'node'
      ? `节点 ${savedData?.title || fallbackName}`
      : `节点 ${options.parentLabel || nodeId} · ${targetType === 'decorator' ? '装饰器' : '服务'} ${fallbackName}`

  if (!cfg) {
    return {
      data: savedData,
      change: {
        key,
        nodeId,
        targetType,
        itemIndex: options.itemIndex,
        label: baseLabel,
        metadataChanged: false,
        addedProperties: [],
        retainedProperties: [],
        changedProperties: [],
        missingDefinition: true,
        requiresReview: true,
        issues: [
          {
            code: 'missing-definition',
            message: `当前工程配置中未找到“${savedData?.name || '未知'}”，已保留原数据`
          }
        ]
      }
    }
  }

  const savedProperties: CustomProperty[] = Array.isArray(savedData?.properties)
    ? savedData.properties
    : []
  const savedByName = new Map(savedProperties.map((property) => [property.name, property]))
  const configuredProperties = Array.isArray(cfg.properties) ? cfg.properties : []
  const configuredNames = new Set(configuredProperties.map((property) => property.name))

  const addedProperties = configuredProperties
    .filter((property) => !savedByName.has(property.name))
    .map((property) => property.name)
  const retainedProperties = savedProperties
    .filter((property) => !configuredNames.has(property.name))
    .map((property) => property.name)
  const changedProperties = configuredProperties
    .filter((property) => {
      const previous = savedByName.get(property.name)
      return previous != null && propertyDefinitionKey(previous) !== propertyDefinitionKey(property)
    })
    .map((property) => property.name)

  const properties: CustomProperty[] = [
    ...configuredProperties.map((property) => ({
      ...cloneDeep(property),
      value: savedByName.get(property.name)?.value ?? null
    })),
    ...savedProperties
      .filter((property) => !configuredNames.has(property.name))
      .map((property) => cloneDeep(property))
  ]

  const data = {
    ...savedData,
    label: cfg.label,
    icon: cfg.icon,
    description: cfg.description ?? '',
    help: cfg.help ?? '',
    properties
  }
  const metadataChanged = (['label', 'icon', 'description', 'help'] as const).some(
    (field) => (savedData?.[field] ?? '') !== (data[field] ?? '')
  )
  const issues = properties
    .filter((property) => configuredNames.has(property.name))
    .flatMap(getCompatibilityIssues)
  const addedSet = new Set(addedProperties)
  const changedSet = new Set(changedProperties)
  const hasNewCompatibilityIssue = configuredProperties.some((property) => {
    if (!addedSet.has(property.name) && !changedSet.has(property.name)) return false
    const merged = properties.find((item) => item.name === property.name)
    return merged != null && getCompatibilityIssues(merged).length > 0
  })
  const hasChanges =
    metadataChanged ||
    addedProperties.length > 0 ||
    retainedProperties.length > 0 ||
    changedProperties.length > 0 ||
    issues.length > 0
  if (!hasChanges) return { data, change: null }

  const label =
    targetType === 'node'
      ? `节点 ${data.title || data.label || data.name}`
      : `节点 ${options.parentLabel || nodeId} · ${targetType === 'decorator' ? '装饰器' : '服务'} ${data.label || data.name}`
  return {
    data,
    change: {
      key,
      nodeId,
      targetType,
      itemIndex: options.itemIndex,
      label,
      metadataChanged,
      addedProperties,
      retainedProperties,
      changedProperties,
      missingDefinition: false,
      issues,
      requiresReview: addedProperties.length > 0 || hasNewCompatibilityIssue
    }
  }
}

export function planConfigSync(nodes: BtNode[], configs: BtConfigCollections): ConfigSyncPlan {
  const changes: ConfigSyncChange[] = []
  const syncedNodes = nodes.map((node) => {
    const nodeConfig =
      node.type === 'composite'
        ? findConfig(configs.compositeCfgs, node.data.name)
        : findConfig(configs.taskCfgs, node.data.name)
    const nodeResult = syncOne(node.id, 'node', node.data, nodeConfig)
    if (nodeResult.change) changes.push(nodeResult.change)

    const parentLabel = nodeResult.data.title || nodeResult.data.label || nodeResult.data.name
    const decorators = (node.data.decorators ?? []).map((item: any) => {
      const result = syncOne(
        node.id,
        'decorator',
        item,
        findConfig(configs.decoratorCfgs, item.name),
        { itemIndex: item.index, parentLabel }
      )
      if (result.change) changes.push(result.change)
      return result.data
    })
    const services = (node.data.services ?? []).map((item: any) => {
      const result = syncOne(node.id, 'service', item, findConfig(configs.serviceCfgs, item.name), {
        itemIndex: item.index,
        parentLabel
      })
      if (result.change) changes.push(result.change)
      return result.data
    })

    return {
      ...node,
      data: {
        ...nodeResult.data,
        decorators,
        services
      }
    } as BtNode
  })

  const summary: ConfigSyncSummary = {
    changedItems: changes.length,
    metadataChanges: changes.filter(
      (change) => change.metadataChanged || change.changedProperties.length > 0
    ).length,
    addedProperties: changes.reduce((sum, change) => sum + change.addedProperties.length, 0),
    retainedProperties: changes.reduce((sum, change) => sum + change.retainedProperties.length, 0),
    changedProperties: changes.reduce((sum, change) => sum + change.changedProperties.length, 0),
    missingDefinitions: changes.filter((change) => change.missingDefinition).length,
    issues: changes.reduce((sum, change) => sum + change.issues.length, 0)
  }

  return {
    nodes: syncedNodes,
    changes,
    summary,
    requiresReview: changes.some((change) => change.requiresReview)
  }
}

export function syncNodesWithConfigs(nodes: BtNode[], configs: BtConfigCollections): BtNode[] {
  return planConfigSync(nodes, configs).nodes
}
