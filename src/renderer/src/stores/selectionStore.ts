import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useFlowStore } from './flowStore'

export type SelectionTargetType = 'node' | 'decorator' | 'service'

export interface NodePartTarget {
  type: SelectionTargetType
  itemIndex?: number
}

export interface SelectedTarget extends NodePartTarget {
  nodeId: string
}

export const useSelectionStore = defineStore('selection', () => {
  const flowStore = useFlowStore()
  const selectedTarget = ref<SelectedTarget | null>(null)

  const selectedNodeId = computed(() => selectedTarget.value?.nodeId ?? null)
  const selectedNode = computed(() => {
    if (selectedTarget.value == null) return null
    return flowStore.getNodeById(selectedTarget.value.nodeId) ?? null
  })

  const canAddAttachments = computed(() => {
    return selectedNode.value != null
  })

  const selectTarget = (target: SelectedTarget) => {
    selectedTarget.value = target
  }

  const selectNodePart = (nodeId: string, target: NodePartTarget) => {
    selectedTarget.value = {
      nodeId,
      ...target
    }
  }

  const clearSelection = () => {
    selectedTarget.value = null
  }

  const getNodeSelectedTarget = (nodeId: string): NodePartTarget | null => {
    if (selectedTarget.value?.nodeId !== nodeId) return null

    return {
      type: selectedTarget.value.type,
      itemIndex: selectedTarget.value.itemIndex
    }
  }

  return {
    selectedTarget,
    selectedNodeId,
    selectedNode,
    canAddAttachments,
    selectTarget,
    selectNodePart,
    clearSelection,
    getNodeSelectedTarget
  }
})
