import {
  BtNodeType,
  createDetachedNodesMessage,
  createEmptyCompositeNodesMessage,
  createRequiredPropertyMessage
} from '@renderer/constants'
import type { CustomProperty } from '@renderer/models'
import type { BtFileData } from '@renderer/infrastructure/btFile'
import { validateTreeStructure } from './treeValidation'
import { getPropertyValidationError, isEmptyPropertyValue } from './propertyValidation'
import {
  buildPriorityMaps,
  getDecoratorPriorityKey,
  getServicePriorityKey,
  getSortedChildNodeIds,
  type PriorityMaps
} from '@renderer/domain/priority'

import type { ExportAttachmentNode, ExportTreeNode } from '../../../shared/bt'

export class BtSaveValidationError extends Error {
  public readonly issues: string[]
  public readonly details: TreeSaveValidationDetail[]

  constructor(issues: string[], details: TreeSaveValidationDetail[] = []) {
    super('Behavior tree save validation failed')
    this.name = 'BtSaveValidationError'
    this.issues = issues
    this.details = details
  }
}

export interface TreeSaveValidationDetail {
  message: string
  nodeId?: string
  targetType?: 'node' | 'decorator' | 'service'
  itemIndex?: number
}

export function isBtSaveValidationError(error: unknown): error is BtSaveValidationError {
  return error instanceof BtSaveValidationError || Array.isArray((error as any)?.issues)
}

export function validateTreeForSave(tree: BtFileData) {
  const issues = validateTreeStructure(tree.nodes, tree.edges)
  if (issues.length > 0) return issues
  const priorityMaps = buildPriorityMaps(tree.nodes, tree.edges)

  const detachedNodeIds = getDetachedNodeIds(tree)
  if (detachedNodeIds.length > 0) {
    issues.push(createDetachedNodesMessage(toDisplayNodeIds(detachedNodeIds, priorityMaps)))
  }

  const emptyCompositeNodeIds = getEmptyCompositeNodeIds(tree)
  if (emptyCompositeNodeIds.length > 0) {
    issues.push(
      createEmptyCompositeNodesMessage(toDisplayNodeIds(emptyCompositeNodeIds, priorityMaps))
    )
  }

  issues.push(...getRequiredPropertyIssues(tree, priorityMaps))

  return issues
}

export function getTreeSaveValidationDetails(tree: BtFileData): TreeSaveValidationDetail[] {
  const issues = validateTreeForSave(tree)
  if (!issues.length) return []

  const priorities = buildPriorityMaps(tree.nodes, tree.edges)
  const details: TreeSaveValidationDetail[] = []
  const nodeByDisplayId = new Map<string, BtFileData['nodes'][number]>()
  for (const node of tree.nodes) {
    const priorityId = priorities.nodes.get(node.id)
    nodeByDisplayId.set(priorityId == null ? node.id : String(priorityId), node)
  }
  const nodeLabel = (nodeId: string) => {
    const node = tree.nodes.find((item) => item.id === nodeId)
    const data = node?.data as any
    return data?.label || data?.name || nodeId
  }

  for (const issue of issues) {
    if (issue.startsWith('存在未连接到行为树的节点：')) {
      for (const node of tree.nodes.filter(
        (item) => item.id !== '0' && isDetached(tree, item.id)
      )) {
        const displayId = priorities.nodes.get(node.id) ?? node.id
        details.push({
          message: `节点 ${displayId}（${nodeLabel(node.id)}）：未连接到根节点`,
          nodeId: node.id
        })
      }
      continue
    }
    if (issue.startsWith('存在没有子节点的复合节点：')) {
      const parentIds = new Set(tree.edges.map((edge) => edge.target))
      for (const node of tree.nodes.filter(
        (item) => item.type === BtNodeType.composite && !parentIds.has(item.id)
      )) {
        const displayId = priorities.nodes.get(node.id) ?? node.id
        details.push({
          message: `组合节点 ${displayId}（${nodeLabel(node.id)}）：没有子节点`,
          nodeId: node.id
        })
      }
      continue
    }

    const attachment = issue.match(/^(装饰器|服务) (\d+)（/)
    if (attachment) {
      const kind = attachment[1]
      const displayId = Number(attachment[2])
      let targetType: 'decorator' | 'service' = kind === '装饰器' ? 'decorator' : 'service'
      let itemIndex: number | undefined
      const node = tree.nodes.find((item) => {
        const entries = kind === '装饰器' ? item.data.decorators : item.data.services
        return entries?.some((entry) => {
          const priorityId =
            kind === '装饰器'
              ? priorities.decorators.get(getDecoratorPriorityKey(item.id, entry.index))
              : priorities.services.get(getServicePriorityKey(item.id, entry.index))
          if (priorityId !== displayId) return false
          itemIndex = entry.index
          return true
        })
      })
      details.push({ message: issue, nodeId: node?.id, targetType, itemIndex })
      continue
    }

    const target = issue.match(/^节点 (\d+)（/)
    if (target) {
      details.push({ message: issue, nodeId: nodeByDisplayId.get(target[1])?.id })
      continue
    }

    const structureId = issue.match(
      /(?:重复：|不能连接自身：|不能拥有子节点：|多个父节点：|循环连接：)\s*([^\s]+)$/
    )?.[1]
    const edgeIds = issue.match(/：([^\s]+) -> ([^\s]+)$/)
    const nodeId =
      issue === '根节点不能拥有父节点'
        ? tree.nodes.find((node) => node.id === '0')?.id
        : structureId
          ? tree.nodes.find((node) => node.id === structureId)?.id
          : edgeIds
            ? tree.nodes.find((node) => node.id === edgeIds[1] || node.id === edgeIds[2])?.id
            : undefined
    details.push({ message: issue, nodeId })
  }

  return details
}

function isDetached(tree: BtFileData, targetId: string) {
  const children = new Map<string, string[]>()
  for (const edge of tree.edges) {
    const siblings = children.get(edge.target) ?? []
    siblings.push(edge.source)
    children.set(edge.target, siblings)
  }
  const visited = new Set<string>(['0'])
  const queue = ['0']
  while (queue.length) {
    for (const child of children.get(queue.shift()!) ?? []) {
      if (visited.has(child)) continue
      visited.add(child)
      queue.push(child)
    }
  }
  return !visited.has(targetId)
}

export function createExportTree(tree: BtFileData): ExportTreeNode | null {
  const issues = validateTreeStructure(tree.nodes, tree.edges)
  if (issues.length) throw new BtSaveValidationError(issues)
  const nodesById = new Map(tree.nodes.map((node) => [node.id, node]))
  const priorityMaps = buildPriorityMaps(tree.nodes, tree.edges)

  const createAttachmentNode = (
    nodeId: string,
    item: any,
    type: 'decorator' | 'service',
    index: number
  ): ExportAttachmentNode => ({
    nodeId: getAttachmentPriorityId(priorityMaps, nodeId, type, index),
    type: `${type}_${item.name}`,
    properties: exportProperties(item.properties),
    abortMode: item.abort_mode,
    forceAbortTag: type === 'decorator' ? item.forceAbortTag : undefined,
    inverseCheckCondition: item.inverse_check,
    ignoreCheck: item.ignore_check,
    firstTickTime: item.first_tick_time,
    timeBetweenTicks: item.time_between_tick,
    randomDeviation: item.random_deviation
  })

  const buildNode = (nodeId: string): ExportTreeNode | null => {
    const node = nodesById.get(nodeId)
    if (!node) return null

    const data = node.data as any
    const exportNode: ExportTreeNode = {
      nodeId: priorityMaps.nodes.get(node.id) ?? node.id,
      type: node.type === BtNodeType.task ? `task_${data.name}` : data.name,
      decoratorLoop: data.nodeLoop,
      cannotAbort: data.cannotAbort,
      finishOnce: data.finishOnce,
      forceResult: data.forceResult,
      forceAbortTag: data.forceAbortTag,
      properties: exportProperties(data.properties),
      decorators: (data.decorators || []).map((item) =>
        createAttachmentNode(node.id, item, 'decorator', item.index)
      ),
      services: (data.services || []).map((item) =>
        createAttachmentNode(node.id, item, 'service', item.index)
      )
    }

    if (node.type === BtNodeType.composite) {
      exportNode.childNodes = getSortedChildNodeIds(node.id, tree.nodes, tree.edges)
        .map((childId) => buildNode(childId))
        .filter(Boolean)
    }

    return exportNode
  }

  return buildNode('0')
}

function exportProperties(properties: CustomProperty[] = []) {
  // 说明只供编辑器阅读，不传给工程的导出脚本。
  return properties.map(({ help: _help, tooltip: _tooltip, ...property }) => property)
}

function getDetachedNodeIds(tree: BtFileData) {
  const nodeIds = new Set(tree.nodes.map((node) => node.id))
  if (tree.nodes.length === 0 || !nodeIds.has('0')) return []

  const childIdsByParentId = new Map<string, string[]>()
  tree.edges.forEach((edge) => {
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) return

    const childIds = childIdsByParentId.get(edge.target) ?? []
    childIds.push(edge.source)
    childIdsByParentId.set(edge.target, childIds)
  })

  const reachableNodeIds = new Set<string>(['0'])
  const stack = ['0']
  while (stack.length > 0) {
    const nodeId = stack.pop()
    if (nodeId == null) continue

    const childIds = childIdsByParentId.get(nodeId) ?? []
    childIds.forEach((childId) => {
      if (reachableNodeIds.has(childId)) return

      reachableNodeIds.add(childId)
      stack.push(childId)
    })
  }

  return tree.nodes
    .filter((node) => node.id !== '0' && !reachableNodeIds.has(node.id))
    .map((node) => node.id)
}

function getEmptyCompositeNodeIds(tree: BtFileData) {
  const parentNodeIds = new Set(tree.edges.map((edge) => edge.target))

  return tree.nodes
    .filter((node) => node.type === BtNodeType.composite && !parentNodeIds.has(node.id))
    .map((node) => node.id)
}

function getRequiredPropertyIssues(tree: BtFileData, priorityMaps: PriorityMaps) {
  const issues: string[] = []

  tree.nodes.forEach((node) => {
    const data = node.data as any
    const nodeId = formatPriorityId(priorityMaps.nodes.get(node.id), node.id)

    appendRequiredPropertyIssue(
      issues,
      `节点 ${nodeId}（${data.label || data.name}）`,
      data.properties
    )
    ;(data.decorators || []).forEach((decorator: any, index: number) => {
      const decoratorId = formatPriorityId(
        priorityMaps.decorators.get(getDecoratorPriorityKey(node.id, decorator.index)),
        `${nodeId}-D${index + 1}`
      )
      appendRequiredPropertyIssue(
        issues,
        `装饰器 ${decoratorId}（${decorator.label || decorator.name}）`,
        decorator.properties
      )
    })
    ;(data.services || []).forEach((service: any, index: number) => {
      const serviceId = formatPriorityId(
        priorityMaps.services.get(getServicePriorityKey(node.id, service.index)),
        `${nodeId}-S${index + 1}`
      )
      appendRequiredPropertyIssue(
        issues,
        `服务 ${serviceId}（${service.label || service.name}）`,
        service.properties
      )
    })
  })

  return issues
}

function appendRequiredPropertyIssue(
  issues: string[],
  target: string,
  properties: CustomProperty[] = []
) {
  const missingPropertyNames = properties
    .filter(
      (property) =>
        property.required === true &&
        isEmptyPropertyValue(property.value) &&
        !property.validationMessage
    )
    .map((property) => property.label || property.name)

  if (missingPropertyNames.length > 0) {
    issues.push(createRequiredPropertyMessage(target, missingPropertyNames))
  }
  for (const property of properties) {
    if (isEmptyPropertyValue(property.value) && !property.validationMessage) continue
    const error = getPropertyValidationError(property)
    if (error) issues.push(`${target}：${property.label || property.name}，${error}`)
  }
}

function getAttachmentPriorityId(
  priorityMaps: PriorityMaps,
  nodeId: string,
  type: 'decorator' | 'service',
  index: number
) {
  const priorityId =
    type === 'decorator'
      ? priorityMaps.decorators.get(getDecoratorPriorityKey(nodeId, index))
      : priorityMaps.services.get(getServicePriorityKey(nodeId, index))

  return priorityId ?? 0
}

function toDisplayNodeIds(nodeIds: string[], priorityMaps: PriorityMaps) {
  return nodeIds.map((nodeId) => formatPriorityId(priorityMaps.nodes.get(nodeId), nodeId))
}

function formatPriorityId(priorityId: number | undefined, fallback: string) {
  return priorityId == null ? fallback : String(priorityId)
}
