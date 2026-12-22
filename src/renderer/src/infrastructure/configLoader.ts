import { resolveNodeIcon, type NodeIconKind } from '@renderer/constants'
import type {
  CustomProperty,
  DecoratorCfg,
  ItemCfg,
  NodeCfg,
  PropertyTypeCfg,
  ServiceCfg
} from '@renderer/models'
import type { NodeConfigFile, NodeDefinition, PropertyTypesFile } from '../../../shared/nodeConfig'
import type { ConfigKind } from '../../../shared/ipc'
import { validatePropertyRules } from '@renderer/domain/propertyValidation'

export interface WorkspaceConfigs {
  compositeCfgs: NodeCfg[]
  taskCfgs: NodeCfg[]
  decoratorCfgs: DecoratorCfg[]
  serviceCfgs: ServiceCfg[]
  propertyTypes: PropertyTypesFile
}

const PROPERTY_CONTROLS = new Set(['number', 'string', 'select', 'switch'])

export async function loadWorkspaceConfigs(targetWorkSpace: string): Promise<WorkspaceConfigs> {
  const propertyTypes = await loadPropertyTypes(targetWorkSpace)
  const [decorators, tasks, composites, services] = await Promise.all([
    loadConfigList<DecoratorCfg>(targetWorkSpace, 'decorator', propertyTypes),
    loadConfigList<NodeCfg>(targetWorkSpace, 'task', propertyTypes),
    loadConfigList<NodeCfg>(targetWorkSpace, 'composite', propertyTypes),
    loadConfigList<ServiceCfg>(targetWorkSpace, 'service', propertyTypes)
  ])

  if (!findFirstLeafConfig(composites)) {
    throw new Error('node_config/composite.json 中没有可用的组合节点配置')
  }

  return {
    decoratorCfgs: decorators,
    taskCfgs: tasks,
    compositeCfgs: composites,
    serviceCfgs: services,
    propertyTypes
  }
}

function getConfigPath(targetWorkSpace: string, fileName: string) {
  return `${targetWorkSpace}/node_config/${fileName}`
}

async function loadConfigList<T extends ItemCfg>(
  targetWorkSpace: string,
  kind: NodeIconKind,
  propertyTypes: Record<string, PropertyTypeCfg>
): Promise<T[]> {
  const filePath = getConfigPath(targetWorkSpace, `${kind}.json`)
  const jsonArray = await readConfigJson(targetWorkSpace, kind, filePath)
  if (!Array.isArray(jsonArray)) {
    throw new Error(`配置文件格式错误：${filePath} 顶层必须是数组`)
  }

  const definitions: NodeConfigFile = []
  jsonArray.forEach((json: unknown, index: number) => {
    validateConfigItem(json, filePath, `${index + 1}`)
    definitions.push(json)
  })
  return definitions.map((json) => convertItemConfig(json, kind, undefined, propertyTypes) as T)
}

async function loadPropertyTypes(targetWorkSpace: string): Promise<PropertyTypesFile> {
  const filePath = getConfigPath(targetWorkSpace, 'property_types.json')
  const value = await readConfigJson(targetWorkSpace, 'property-types', filePath)
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`配置文件格式错误：${filePath} 顶层必须是对象`)
  }

  for (const [name, definition] of Object.entries(value)) {
    if (
      PROPERTY_CONTROLS.has(name) ||
      !definition ||
      typeof definition !== 'object' ||
      Array.isArray(definition) ||
      !PROPERTY_CONTROLS.has((definition as PropertyTypeCfg).type)
    ) {
      throw new Error(`参数类型定义无效：${filePath} / ${name}，必须使用内置控件类型`)
    }
    const config = definition as PropertyTypeCfg
    if (config.type === 'select' && !Array.isArray(config.options)) {
      throw new Error(`参数类型 ${name} 的 options 必须是数组`)
    }
  }
  return value as PropertyTypesFile
}

async function readConfigJson(workSpace: string, kind: ConfigKind, filePath: string) {
  try {
    return JSON.parse(await window.api.readNodeConfig(workSpace, kind))
  } catch {
    throw new Error(`读取配置文件失败：${filePath}`)
  }
}

function convertProperties(
  properties: CustomProperty[] = [],
  propertyTypes: Record<string, PropertyTypeCfg>
): CustomProperty[] {
  return properties.map((property) => {
    const typeReference = Object.prototype.hasOwnProperty.call(propertyTypes, property.type || '')
      ? propertyTypes[property.type || '']
      : undefined
    if (property.type && !PROPERTY_CONTROLS.has(property.type) && !typeReference) {
      throw new Error(`找不到参数类型：${property.type}`)
    }

    const resolved = typeReference ? { ...typeReference, ...property } : { ...property }
    try {
      validatePropertyRules(resolved)
    } catch (error) {
      throw new Error(`参数 ${property.name} 校验配置错误：${(error as Error).message}`)
    }
    return {
      ...resolved,
      type: typeReference?.type || property.type,
      ref_type: typeReference ? property.type : undefined,
      value: resolved.value ?? null
    }
  }) as CustomProperty[]
}

function validateConfigItem(
  json: unknown,
  filePath: string,
  path: string
): asserts json is NodeDefinition {
  if (json == null || typeof json !== 'object' || Array.isArray(json)) {
    throw new Error(`配置项格式错误：${filePath} 第 ${path} 项必须是对象`)
  }

  const item = json as Record<string, unknown>
  if (typeof item.name !== 'string' || item.name.trim() === '') {
    throw new Error(`配置项缺少 name：${filePath} 第 ${path} 项`)
  }

  if (typeof item.label !== 'string' || item.label.trim() === '') {
    throw new Error(`配置项缺少 label：${filePath} 第 ${path} 项`)
  }

  if (item.properties != null && !Array.isArray(item.properties)) {
    throw new Error(`配置项 properties 必须是数组：${filePath} 第 ${path} 项`)
  }

  if (item.sub_item != null) {
    if (!Array.isArray(item.sub_item)) {
      throw new Error(`配置项 sub_item 必须是数组：${filePath} 第 ${path} 项`)
    }

    item.sub_item.forEach((child: unknown, index: number) => {
      validateConfigItem(child, filePath, `${path}.${index + 1}`)
    })
  }
}

function convertItemConfig(
  json: NodeDefinition,
  kind: NodeIconKind,
  parentIcon: string | undefined,
  propertyTypes: Record<string, PropertyTypeCfg>
): ItemCfg {
  const configuredIcon = json.icon || parentIcon
  const icon = resolveNodeIcon(kind, json.name, configuredIcon)
  const cfg: ItemCfg = {
    name: json.name,
    icon,
    label: json.label,
    description: json.description,
    help: json.help,
    properties: convertProperties(
      Array.isArray(json.properties) ? json.properties : [],
      propertyTypes
    )
  }

  if (Array.isArray(json.sub_item)) {
    cfg.subItem = json.sub_item.map((item) =>
      convertItemConfig(item, kind, configuredIcon, propertyTypes)
    )
  }

  return cfg
}

function findFirstLeafConfig(configs: NodeCfg[]): NodeCfg | undefined {
  for (const cfg of configs) {
    if (cfg.subItem !== undefined) {
      const leafCfg = findFirstLeafConfig(cfg.subItem)
      if (leafCfg) return leafCfg
      continue
    }

    return cfg
  }

  return undefined
}
