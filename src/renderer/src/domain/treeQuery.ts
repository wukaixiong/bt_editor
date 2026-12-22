import type { Edge } from '@vue-flow/core'
import type { BtNode } from '@renderer/types'
import { cloneEdges, cloneNodes } from '@renderer/utils/util'

export interface BtSubtreeSnapshot {
  rootNodeId: string
  nodes: BtNode[]
  edges: Edge[]
}

export function getNodeById(nodes: BtNode[], nodeId: string): BtNode | undefined {
  return nodes.find((node) => node.id === nodeId)
}

export function collectSubtreeNodeIds(rootNodeId: string, edges: Edge[]) {
  const nodeIds = new Set<string>()
  const stack = [rootNodeId]

  while (stack.length > 0) {
    const nodeId = stack.pop()
    if (nodeId == null || nodeIds.has(nodeId)) continue

    nodeIds.add(nodeId)
    edges
      .filter((edge) => edge.target === nodeId)
      .forEach((edge) => {
        stack.push(edge.source)
      })
  }

  return nodeIds
}

export function createSubtreeSnapshot(
  rootNodeId: string,
  nodes: BtNode[],
  edges: Edge[]
): BtSubtreeSnapshot | null {
  const rootNode = getNodeById(nodes, rootNodeId)
  if (!rootNode) return null

  const nodeIds = collectSubtreeNodeIds(rootNodeId, edges)

  return {
    rootNodeId,
    nodes: cloneNodes(nodes.filter((node) => nodeIds.has(node.id))),
    edges: cloneEdges(edges.filter((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target)))
  }
}
