import type { Ref } from 'vue'
import type { NodeChange } from '@vue-flow/core'
import type { BtNode } from '@renderer/types'
import type { HistoryPatch } from '@renderer/utils/historyManager'
import { getNodeById } from '@renderer/domain/treeQuery'

interface NodePosition {
  x: number
  y: number
}

interface NodePositionChange {
  nodeId: string
  before: NodePosition
  after: NodePosition
}

interface NodeChangeHandlerOptions {
  nodes: Ref<BtNode[]>
  selectNode: Ref<BtNode | null>
  recordPatch: (patch: HistoryPatch) => void
}

export function createNodeChangeHandler(options: NodeChangeHandlerOptions) {
  const draggingStartPositions = new Map<string, NodePosition>()

  const handleNodesChange = (changes: NodeChange[]) => {
    const positionChanges: NodePositionChange[] = []

    for (const change of changes) {
      switch (change.type) {
        case 'position':
          appendNodePositionChange(change, positionChanges)
          break
        case 'select':
          if (change.selected) {
            options.selectNode.value = findNodeById(change.id) ?? null
          } else if (
            options.selectNode.value !== null &&
            options.selectNode.value.id === change.id
          ) {
            options.selectNode.value = null
          }
          break
        default:
          break
      }
    }

    if (positionChanges.length > 0) {
      recordNodeMovePatch(positionChanges)
    }
  }

  const clearDraggingState = () => {
    draggingStartPositions.clear()
  }

  const findNodeById = (nodeId: string) => {
    return getNodeById(options.nodes.value, nodeId)
  }

  const appendNodePositionChange = (
    change: NodeChange & { id: string; dragging?: boolean },
    positionChanges: NodePositionChange[]
  ) => {
    const node = findNodeById(change.id)
    if (!node) return

    if (change.dragging === true) {
      if (!draggingStartPositions.has(change.id)) {
        draggingStartPositions.set(change.id, clonePosition(node.position))
      }
      return
    }

    if (change.dragging !== false) return

    const before = draggingStartPositions.get(change.id)
    draggingStartPositions.delete(change.id)
    if (!before) return

    const after = clonePosition(node.position)
    if (isSamePosition(before, after)) return

    positionChanges.push({
      nodeId: change.id,
      before,
      after
    })
  }

  const recordNodeMovePatch = (positionChanges: NodePositionChange[]) => {
    options.recordPatch({
      label: '移动节点',
      undo: () => applyNodePositions(positionChanges, 'before'),
      redo: () => applyNodePositions(positionChanges, 'after')
    })
  }

  const applyNodePositions = (
    positionChanges: NodePositionChange[],
    positionKey: 'before' | 'after'
  ) => {
    const positionByNodeId = new Map(
      positionChanges.map((change) => [change.nodeId, change[positionKey]])
    )
    options.nodes.value = options.nodes.value.map((node) => {
      const position = positionByNodeId.get(node.id)
      if (!position) return node

      return {
        ...node,
        position: clonePosition(position)
      }
    })
  }

  return {
    handleNodesChange,
    clearDraggingState
  }
}

function clonePosition(position: NodePosition): NodePosition {
  return {
    x: position.x,
    y: position.y
  }
}

function isSamePosition(a: NodePosition, b: NodePosition) {
  return a.x === b.x && a.y === b.y
}
