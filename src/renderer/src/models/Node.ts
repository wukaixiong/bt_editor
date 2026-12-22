import { cloneDeep } from 'lodash-es'
import type { CustomProperty, DecoratorCfg, ItemCfg, NodeCfg, ServiceCfg } from './Config'

export interface BaseNodeData {
  readonly name: string
  readonly label: string
  readonly icon: string
  readonly description: string
  readonly properties: CustomProperty[]
  title: string
  comment: string
}

export interface BtNodeData extends BaseNodeData {
  readonly root: boolean
  nodeLoop: boolean
  cannotAbort: boolean
  finishOnce: boolean
  forceResult: string
  forceAbortTag?: string
  decorators: Decorator[]
  services: Service[]
}

export interface Decorator extends BaseNodeData {
  index: number
  inverse_check: boolean
  ignore_check: boolean
  abort_mode: string
  forceAbortTag?: string
  first_tick_time: number
  time_between_tick: number
  random_deviation: number
}

export interface Service extends BaseNodeData {
  index: number
  first_tick_time: number
  time_between_tick: number
  random_deviation: number
}

export function createBaseNodeData(item: ItemCfg): BaseNodeData {
  return {
    name: item.name,
    label: item.label,
    icon: item.icon,
    description: cloneDeep(item.description ?? ''),
    properties: cloneDeep(item.properties ?? []),
    title: '',
    comment: ''
  }
}

export function createBtNodeData(node: NodeCfg, root = false): BtNodeData {
  return {
    ...createBaseNodeData(node),
    root,
    nodeLoop: false,
    cannotAbort: false,
    finishOnce: false,
    forceResult: '0',
    forceAbortTag: '',
    decorators: [],
    services: []
  }
}

export function createDecorator(item: DecoratorCfg, index: number): Decorator {
  return {
    ...createBaseNodeData(item),
    index,
    inverse_check: false,
    ignore_check: false,
    abort_mode: '0',
    forceAbortTag: '',
    first_tick_time: 0,
    time_between_tick: 0,
    random_deviation: 0
  }
}

export function createService(item: ServiceCfg, index: number): Service {
  return {
    ...createBaseNodeData(item),
    index,
    first_tick_time: 0,
    time_between_tick: 0,
    random_deviation: 0
  }
}
