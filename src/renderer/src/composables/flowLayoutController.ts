import { nextTick, type Ref } from 'vue'
import type { Edge, VueFlowStore } from '@vue-flow/core'
import type { BtNode } from '@renderer/types'
import { executeLayout } from '@renderer/domain/layout'

const separationX = 30
const separationY = 40
const baseWidth = 100
const baseHeight = 40
const maxFitZoom = 1.6

interface FlowLayoutControllerOptions {
  nodes: Ref<BtNode[]>
  edges: Ref<Edge[]>
  getVueFlow: () => VueFlowStore | null
}

export function createFlowLayoutController(options: FlowLayoutControllerOptions) {
  let layoutScheduleToken = 0
  let fitViewToken = 0
  const layoutFrameIds: number[] = []

  const arrangeLayout = () => {
    const flow = options.getVueFlow()
    const measuredNodes = flow?.getNodes.value ?? []
    const measuredDimensions = new Map(measuredNodes.map((node) => [node.id, node.dimensions]))
    const layoutNodes = options.nodes.value.map((node) => {
      const dimensions = measuredDimensions.get(node.id)
      return dimensions?.width && dimensions?.height ? { ...node, dimensions } : node
    })

    const result = executeLayout(layoutNodes, options.edges.value, {
      baseWidth,
      baseHeight,
      separationX,
      separationY
    })
    if (result.nodes.length === 0) return false

    options.nodes.value = result.nodes
    options.edges.value = result.edges
    void fitView()
    return true
  }

  const arrangeLayoutAfterRender = async (onArranged?: () => void | Promise<void>) => {
    const token = ++layoutScheduleToken

    await nextTick()
    if (token !== layoutScheduleToken) return

    await waitForNodesInitialized(token)
    if (token !== layoutScheduleToken) return

    let arranged = arrangeLayout()
    if (token !== layoutScheduleToken) return

    // Replacing an existing document can update Vue Flow's internal node
    // store one render behind the external v-model. Re-run after that sync so
    // the new document cannot overwrite the first layout pass with old data.
    await nextTick()
    await waitForNextFrame()
    if (token !== layoutScheduleToken) return

    arranged = arrangeLayout() || arranged
    if (arranged) await fitView()
    await onArranged?.()
  }

  const waitForNodesInitialized = async (token: number) => {
    let flow = options.getVueFlow()
    // Files can be loaded from the home screen before the editor route has
    // mounted Vue Flow. Keep the scheduled layout alive until its store is
    // available instead of laying out with fallback dimensions and losing the
    // subsequent fitView call.
    while (!flow) {
      if (token !== layoutScheduleToken) return
      await nextTick()
      await waitForNextFrame()
      flow = options.getVueFlow()
    }

    const nodeIds = options.nodes.value.map((node) => node.id)
    await nextTick()
    if (token !== layoutScheduleToken) return

    // Do not rely on areNodesInitialized here: Vue Flow may still report the
    // previous document as initialized when a new document reuses node IDs.
    flow.updateNodeInternals(nodeIds)
    await waitForNodesReady(nodeIds, token)
  }

  const waitForNodesReady = async (nodeIds: string[], token: number) => {
    const flow = options.getVueFlow()
    if (!flow) return

    const expectedIds = [...nodeIds].sort().join('|')
    // Vue Flow can retain the previous initialized state briefly while the
    // v-model is replacing the graph. Give it a bounded window to expose the
    // current nodes, then perform the layout with the latest measurements.
    for (let frame = 0; frame < 60; frame++) {
      if (token !== layoutScheduleToken) return
      await nextTick()
      await waitForNextFrame()

      const currentNodes = flow.getNodes.value
      const currentIds = currentNodes
        .map((node) => node.id)
        .sort()
        .join('|')
      if (currentIds === expectedIds && flow.areNodesInitialized.value) {
        await nextTick()
        await waitForNextFrame()
        return
      }
    }
  }

  const waitForNextFrame = () => {
    return new Promise<void>((resolve) => {
      const frameId = requestAnimationFrame(() => {
        const index = layoutFrameIds.indexOf(frameId)
        if (index >= 0) layoutFrameIds.splice(index, 1)
        resolve()
      })
      layoutFrameIds.push(frameId)
    })
  }

  const cancelScheduledLayout = () => {
    layoutScheduleToken++
    fitViewToken++
    layoutFrameIds.forEach((frameId) => cancelAnimationFrame(frameId))
    layoutFrameIds.length = 0
  }

  const fitView = async () => {
    const token = ++fitViewToken
    await nextTick()
    await waitForNextFrame()
    await waitForNextFrame()
    if (token !== fitViewToken) return
    await options.getVueFlow()?.fitView({
      padding: 0.2,
      duration: 500,
      maxZoom: maxFitZoom
    })
  }

  return {
    arrangeLayout,
    arrangeLayoutAfterRender,
    cancelScheduledLayout,
    fitView
  }
}
