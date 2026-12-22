import * as d3 from 'd3-hierarchy'
import type { Edge } from '@vue-flow/core'
import type { BtNode, D3Node, D3NodeData } from '@renderer/types'
import { getPositionSortedChildNodeIds } from '@renderer/domain/priority'
import { validateTreeStructure } from './treeValidation'

interface LayoutConfig {
  baseWidth: number
  baseHeight: number
  separationX: number
  separationY: number
}

export const createTreeLayout = (config: LayoutConfig) => {
  return d3
    .tree<D3NodeData>()
    .nodeSize([config.baseWidth, config.baseHeight])
    .separation(
      (a: D3Node, b: D3Node) =>
        ((a.data.width + b.data.width + config.separationX) / config.baseWidth) * 0.5
    )
}

export const calculateLevelYPositions = (d3Nodes: D3Node[], separationY: number): number[] => {
  const maxHeightPerLevel: number[] = []
  d3Nodes.forEach((node) => {
    if (
      maxHeightPerLevel[node.depth] === undefined ||
      maxHeightPerLevel[node.depth] < node.data.height
    ) {
      maxHeightPerLevel[node.depth] = node.data.height
    }
  })

  const yPosPerLevel: number[] = []
  let currentY = 0
  for (let i = 0; i < maxHeightPerLevel.length; i++) {
    yPosPerLevel.push(currentY)
    currentY += maxHeightPerLevel[i] + separationY
  }
  return yPosPerLevel
}

export const rebuildEdgesFromTree = (root: D3Node): Edge[] => {
  const newEdges: Edge[] = []

  const buildEdges = (node: D3Node) => {
    if (!node.children || node.children.length === 0) return

    node.children.forEach((childNode) => {
      newEdges.push({
        id: `${node.data.name}->${childNode.data.name}`,
        source: childNode.data.name,
        target: node.data.name
      })
      buildEdges(childNode)
    })
  }

  buildEdges(root)
  return newEdges
}

export const buildD3Hierarchy = (
  nodes: BtNode[],
  edges: Edge[],
  config: LayoutConfig
): D3Node | undefined => {
  const issues = validateTreeStructure(nodes, edges)
  if (issues.length) throw new Error(issues.join('\n'))
  const rootNode = nodes.find((node) => node.id === '0')
  if (!rootNode) return undefined

  const buildHierarchy = (node: BtNode): D3NodeData => ({
    name: node.id,
    index: node.id,
    x: node.position?.x || 0,
    y: node.position?.y || 0,
    width: (node as any).dimensions?.width || config.baseWidth,
    height: (node as any).dimensions?.height || config.baseHeight,
    children: getPositionSortedChildNodeIds(node.id, nodes, edges)
      .map((childId) => nodes.find((child) => child.id === childId))
      .filter((child): child is BtNode => !!child)
      .map((child) => buildHierarchy(child))
  })

  return d3.hierarchy(buildHierarchy(rootNode))
}

export const executeLayout = (
  nodes: BtNode[],
  edges: Edge[],
  config: LayoutConfig
): { nodes: BtNode[]; edges: Edge[] } => {
  const root = buildD3Hierarchy(nodes, edges, config)
  if (!root) return { nodes: [], edges: [] }

  const tree = createTreeLayout(config)
  tree(root)

  const newEdges = rebuildEdgesFromTree(root)
  const d3Nodes = root.descendants()
  const yPosPerLevel = calculateLevelYPositions(d3Nodes, config.separationY)

  const newNodes = nodes.map((node) => {
    const d3Node = d3Nodes.find((item: D3Node) => item.data.name === node.id)
    if (!d3Node) return node

    return {
      ...node,
      position: {
        x: d3Node.x - ((node as any).dimensions?.width || config.baseWidth) / 2,
        y: yPosPerLevel[d3Node.depth]
      }
    } as BtNode
  })

  return {
    nodes: newNodes,
    edges: newEdges
  }
}
