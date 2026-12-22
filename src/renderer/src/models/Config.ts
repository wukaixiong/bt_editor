import type { CustomProperty } from '../../../shared/bt'
import type { NodeConfigFields } from '../../../shared/nodeConfig'
export type {
  CustomProperty,
  PropertyPrimitive,
  PropertyValue,
  SelectOption
} from '../../../shared/bt'

export interface ItemCfg extends NodeConfigFields {
  icon: string
  subItem?: ItemCfg[]
}

export interface PropertyTypeCfg {
  type: string
  label?: string
  description?: string
  options?: CustomProperty['options']
  [key: string]: unknown
}

export type DecoratorCfg = ItemCfg

export type ServiceCfg = ItemCfg

export type NodeCfg = ItemCfg
