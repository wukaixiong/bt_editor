import type { BtNode } from '@renderer/types'
import type { Edge } from '@vue-flow/core'

// 允许未连接的草稿节点，但不允许无法构成树的连接关系。
export function validateTreeStructure(nodes: BtNode[], edges: Edge[]): string[] {
  const issues: string[] = []
  const byId = new Map<string, BtNode>()
  for (const node of nodes) {
    if (byId.has(node.id)) issues.push(`节点 ID 重复：${node.id}`)
    byId.set(node.id, node)
  }
  if (byId.get('0')?.type !== 'composite') issues.push('缺少 ID 为 0 的组合根节点')
  const parents = new Map<string, string>()
  for (const edge of edges) {
    if (!byId.has(edge.source) || !byId.has(edge.target)) {
      issues.push(`连线引用不存在的节点：${edge.target} -> ${edge.source}`)
      continue
    }
    if (edge.source === '0') issues.push('根节点不能拥有父节点')
    if (edge.source === edge.target) issues.push(`节点不能连接自身：${edge.source}`)
    if (byId.get(edge.target)?.type !== 'composite') {
      issues.push(`任务节点不能拥有子节点：${edge.target}`)
    }
    if (parents.has(edge.source)) issues.push(`节点存在重复连线或多个父节点：${edge.source}`)
    parents.set(edge.source, edge.target)
  }
  const visited = new Set<string>()
  for (const id of byId.keys()) {
    const path = new Set<string>()
    let current: string | undefined = id
    while (current != null && !visited.has(current)) {
      if (path.has(current)) {
        issues.push(`检测到循环连接：${current}`)
        break
      }
      path.add(current)
      current = parents.get(current)
    }
    path.forEach((nodeId) => visited.add(nodeId))
  }
  return issues
}
