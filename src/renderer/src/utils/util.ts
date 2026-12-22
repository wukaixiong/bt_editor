import { toRaw, isProxy } from 'vue'
import { cloneDeepWith, cloneDeep } from 'lodash-es'
import type { BtNode } from '@renderer/types'
import type { Edge } from '@vue-flow/core'
import type { BaseNodeData, ItemCfg } from '@renderer/models'

export function cloneRawDeep(obj: any) {
  return cloneDeepWith(obj, (value) => {
    // 如果是 Proxy，递归剥离并拷贝原始值
    if (isProxy(value)) {
      return cloneRawDeep(toRaw(value))
    }
    // 默认行为（由 lodash 处理其他类型）
    return undefined
  })
}

export function cloneNodes(nodes: BtNode[]) {
  return nodes.map((oriNode) => {
    return {
      id: oriNode.id,
      type: oriNode.type,
      label: oriNode.label,
      position: {
        x: oriNode.position.x,
        y: oriNode.position.y
      },
      data: cloneDeep(oriNode.data)
    }
  })
}

export function cloneEdges(edges: Edge[]) {
  return edges.map((oriEdge) => {
    return {
      id: oriEdge.id,
      source: oriEdge.source,
      target: oriEdge.target
    }
  })
}

function snapshotProperties(properties: any[] | undefined) {
  return (properties ?? []).map((property) => ({
    name: property.name,
    value: property.value ?? null
  }))
}

function snapshotItemData(data: any) {
  const {
    label: _label,
    icon: _icon,
    description: _description,
    help: _help,
    properties,
    ...rest
  } = data ?? {}
  return {
    ...rest,
    properties: snapshotProperties(properties)
  }
}

function snapshotNodeData(data: any) {
  const {
    label: _label,
    icon: _icon,
    description: _description,
    help: _help,
    properties,
    decorators,
    services,
    ...rest
  } = data ?? {}
  return {
    ...rest,
    properties: snapshotProperties(properties),
    decorators: (decorators ?? []).map(snapshotItemData),
    services: (services ?? []).map(snapshotItemData)
  }
}

// 仅忽略从工程配置派生的展示与控件元数据；布局位置和用户编辑的数据都参与比较。
export function historySnapshotKey(snapshot: { nodes: BtNode[]; edges: Edge[] }) {
  return JSON.stringify({
    nodes: snapshot.nodes.map((node) => ({
      id: node.id,
      type: node.type,
      label: node.label,
      position: node.position,
      data: snapshotNodeData(node.data)
    })),
    edges: snapshot.edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target
    }))
  })
}

export function format(template: string, args: Record<string, any>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    return args[key] !== undefined ? String(args[key]) : match
  })
}

export function descFormatter(row: ItemCfg | BaseNodeData) {
  const args: Record<string, any> = {}

  for (const element of row.properties ?? []) {
    if (element.value) args[element.name] = element.value
  }
  return format(row.description ?? '', args)
}
