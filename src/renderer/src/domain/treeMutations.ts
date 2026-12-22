import type { Connection, Edge } from '@vue-flow/core'
import { cloneDeep } from 'lodash-es'
import type { BtNode } from '@renderer/types'
import {
  collectSubtreeNodeIds,
  getNodeById,
  type BtSubtreeSnapshot
} from '@renderer/domain/treeQuery'

export interface DuplicateNodeResult {
  node: BtNode
  nextId: number
}

export interface DuplicateSubtreeResult {
  rootNode: BtNode | null
  nodes: BtNode[]
  edges: Edge[]
  nextId: number
}

export interface TreeState {
  nodes: BtNode[]
  edges: Edge[]
}

export function duplicateNode(
  sourceNode: BtNode,
  nextId: number,
  anchorPosition = sourceNode.position
): DuplicateNodeResult {
  const node: BtNode = {
    id: String(nextId),
    type: sourceNode.type,
    label: sourceNode.label,
    position: {
      x: anchorPosition.x + 40,
      y: anchorPosition.y + 40
    },
    data: cloneNodeData(sourceNode)
  }

  return {
    node,
    nextId: nextId + 1
  }
}

export function duplicateSubtree(
  snapshot: BtSubtreeSnapshot,
  nextId: number,
  anchorPosition?: BtNode['position']
): DuplicateSubtreeResult | null {
  const sourceRootNode = snapshot.nodes.find((node) => node.id === snapshot.rootNodeId)
  if (!sourceRootNode) return null

  const basePosition = anchorPosition ?? sourceRootNode.position
  const offset = {
    x: basePosition.x + 40 - sourceRootNode.position.x,
    y: basePosition.y + 40 - sourceRootNode.position.y
  }
  const idMap = new Map<string, string>()
  let nextNodeId = nextId

  const copiedNodes = snapshot.nodes.map((sourceNode) => {
    const nodeId = String(nextNodeId++)
    idMap.set(sourceNode.id, nodeId)

    return {
      id: nodeId,
      type: sourceNode.type,
      label: sourceNode.label,
      position: {
        x: sourceNode.position.x + offset.x,
        y: sourceNode.position.y + offset.y
      },
      data: cloneNodeData(sourceNode)
    } as BtNode
  })

  const copiedEdges = snapshot.edges
    .map((edge) => {
      const source = idMap.get(edge.source)
      const target = idMap.get(edge.target)
      if (!source || !target) return null

      return {
        id: `${target}->${source}`,
        source,
        target
      } as Edge
    })
    .filter((edge): edge is Edge => edge != null)

  return {
    rootNode: copiedNodes.find((node) => node.id === idMap.get(snapshot.rootNodeId)) ?? null,
    nodes: copiedNodes,
    edges: copiedEdges,
    nextId: nextNodeId
  }
}

export function removeNode(nodeId: string, nodes: BtNode[], edges: Edge[]): TreeState | null {
  if (nodeId === '0' || !getNodeById(nodes, nodeId)) return null

  return {
    nodes: nodes.filter((node) => node.id !== nodeId),
    edges: edges.filter((edge) => edge.source !== nodeId && edge.target !== nodeId)
  }
}

export function removeSubtree(
  rootNodeId: string,
  nodes: BtNode[],
  edges: Edge[]
): TreeState | null {
  if (rootNodeId === '0' || !getNodeById(nodes, rootNodeId)) return null

  const nodeIds = collectSubtreeNodeIds(rootNodeId, edges)

  return {
    nodes: nodes.filter((node) => !nodeIds.has(node.id)),
    edges: edges.filter((edge) => !nodeIds.has(edge.source) && !nodeIds.has(edge.target))
  }
}

export function applyConnection(edges: Edge[], param: Connection): Edge[] | null {
  const edge: Edge = {
    id: `${param.target}->${param.source}`,
    source: param.source,
    target: param.target
  }

  if (edges.some((currentEdge) => currentEdge.id === edge.id)) {
    return null
  }

  return edges.filter((currentEdge) => currentEdge.source !== edge.source).concat(edge)
}

export function cloneNodeData(sourceNode: BtNode) {
  const data = cloneDeep(sourceNode.data)
  Object.defineProperty(data, 'root', {
    value: false,
    writable: true,
    enumerable: true,
    configurable: true
  })
  return data
}
