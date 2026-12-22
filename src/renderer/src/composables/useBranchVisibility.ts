import { computed, ref, watch, watchEffect } from 'vue'
import { useFlowStore } from '@renderer/stores/flowStore'
import { useSelectionStore } from '@renderer/stores/selectionStore'

export function useBranchVisibility() {
  const flow = useFlowStore()
  const selection = useSelectionStore()
  const collapsed = ref(new Set<string>())

  const links = computed(() => {
    const children = new Map<string, string[]>()
    const parents = new Map<string, string>()
    for (const edge of flow.edges) {
      const siblings = children.get(edge.target) ?? []
      siblings.push(edge.source)
      children.set(edge.target, siblings)
      parents.set(edge.source, edge.target)
    }
    return { children, parents }
  })

  const hiddenNodeIds = computed(() => {
    const hidden = new Set<string>()
    const { children } = links.value
    const pending = [...collapsed.value].flatMap((id) => children.get(id) ?? [])
    for (const id of pending) {
      if (hidden.has(id)) continue
      hidden.add(id)
      pending.push(...(children.get(id) ?? []))
    }
    return hidden
  })

  watchEffect(() => {
    const hidden = hiddenNodeIds.value
    // Vue Flow consumes these view flags. The existing snapshot and save helpers omit them.
    for (const node of flow.nodes) {
      const hide = hidden.has(node.id)
      if (Boolean(node.hidden) !== hide) node.hidden = hide
    }
    for (const edge of flow.edges) {
      const hide = hidden.has(edge.source) || hidden.has(edge.target)
      if (Boolean(edge.hidden) !== hide) edge.hidden = hide
    }
  })

  watch(() => flow.documentVersion, expandAllBranches, { flush: 'sync' })
  watch(
    () => selection.selectedNodeId,
    (id) => {
      if (id == null || !hiddenNodeIds.value.has(id)) return
      const { parents } = links.value
      let parent = parents.get(id)
      while (parent !== undefined) {
        collapsed.value.delete(parent)
        parent = parents.get(parent)
      }
    },
    { flush: 'sync' }
  )

  function toggleBranch(id: string) {
    if (collapsed.value.delete(id) || !hasChildren(id)) return
    collapsed.value.add(id)
    const selectedId = selection.selectedNodeId
    if (selectedId != null && hiddenNodeIds.value.has(selectedId)) {
      selection.selectNodePart(id, { type: 'node' })
    }
  }

  function expandAllBranches() {
    collapsed.value.clear()
  }

  function hasChildren(id: string) {
    return links.value.children.has(id)
  }

  const hasCollapsedBranches = computed(() => [...collapsed.value].some(hasChildren))

  return {
    hasChildren,
    isCollapsed: (id: string) => collapsed.value.has(id),
    hasCollapsedBranches,
    toggleBranch,
    expandAllBranches
  }
}
