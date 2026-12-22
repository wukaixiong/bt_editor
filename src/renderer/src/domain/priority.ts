import type { Edge } from '@vue-flow/core'
import type { BtNode } from '@renderer/types'

export interface PriorityMaps {
  nodes: Map<string, number>
  decorators: Map<string, number>
  services: Map<string, number>
}

export function getDecoratorPriorityKey(nodeId: string, itemIndex: number) {
  return `${nodeId}:decorator:${itemIndex}`
}

export function getServicePriorityKey(nodeId: string, itemIndex: number) {
  return `${nodeId}:service:${itemIndex}`
}

export function buildPriorityMaps(nodes: BtNode[], edges: Edge[]): PriorityMaps {
  const maps: PriorityMaps = {
    nodes: new Map(),
    decorators: new Map(),
    services: new Map()
  }

  const nodeById = new Map(nodes.map((node) => [node.id, node]))
  const childrenByParentId = createChildrenByParentId(edges)
  const visitedNodeIds = new Set<string>()
  let nextPriorityId = 1

  const visitNode = (nodeId: string) => {
    const node = nodeById.get(nodeId)
    if (!node || visitedNodeIds.has(nodeId)) return

    visitedNodeIds.add(nodeId)
    ;[...(node.data.decorators || [])]
      .sort((a, b) => a.index - b.index)
      .forEach((decorator) => {
        maps.decorators.set(getDecoratorPriorityKey(node.id, decorator.index), nextPriorityId++)
      })
    ;[...(node.data.services || [])]
      .sort((a, b) => a.index - b.index)
      .forEach((service) => {
        maps.services.set(getServicePriorityKey(node.id, service.index), nextPriorityId++)
      })

    maps.nodes.set(node.id, nextPriorityId++)
    ;(childrenByParentId.get(nodeId) || []).forEach(visitNode)
  }

  visitNode('0')
  nodes.forEach((node) => visitNode(node.id))

  return maps
}

export function getSortedChildNodeIds(parentNodeId: string, _nodes: BtNode[], edges: Edge[]) {
  return createChildrenByParentId(edges).get(parentNodeId) || []
}

export function getPositionSortedChildNodeIds(
  parentNodeId: string,
  nodes: BtNode[],
  edges: Edge[]
) {
  return createPositionSortedChildrenByParentId(nodes, edges).get(parentNodeId) || []
}

function createChildrenByParentId(edges: Edge[]) {
  const childrenByParentId = new Map<string, string[]>()

  edges.forEach((edge) => {
    const childIds = childrenByParentId.get(edge.target) ?? []
    childIds.push(edge.source)
    childrenByParentId.set(edge.target, childIds)
  })

  return childrenByParentId
}

function createPositionSortedChildrenByParentId(nodes: BtNode[], edges: Edge[]) {
  const nodeById = new Map(nodes.map((node) => [node.id, node]))
  const edgeOrderByChildId = new Map(edges.map((edge, index) => [edge.source, index]))
  const childrenByParentId = createChildrenByParentId(edges)

  childrenByParentId.forEach((childIds) => {
    childIds.sort((a, b) => {
      const nodeA = nodeById.get(a)
      const nodeB = nodeById.get(b)
      const xDiff = (nodeA?.position?.x || 0) - (nodeB?.position?.x || 0)
      if (xDiff !== 0) return xDiff

      const yDiff = (nodeA?.position?.y || 0) - (nodeB?.position?.y || 0)
      if (yDiff !== 0) return yDiff

      return (edgeOrderByChildId.get(a) ?? 0) - (edgeOrderByChildId.get(b) ?? 0)
    })
  })

  return childrenByParentId
}
