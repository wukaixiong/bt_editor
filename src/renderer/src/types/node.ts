import { type Node } from '@vue-flow/core'
import type { BtNodeData } from '@renderer/models'
import { BtNodeType } from '@renderer/constants'
import * as d3 from 'd3-hierarchy'

export type BtNode = Node<BtNodeData, any, BtNodeType>

export type D3NodeData = {
  name: string
  index: string
  x: number
  y: number
  width: number
  height: number
  children?: D3NodeData[]
}

export type D3Node = d3.HierarchyNode<D3NodeData>
