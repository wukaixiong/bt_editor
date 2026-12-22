import type { TraceEvent, TraceManifest, TraceNodeState, TraceStatus } from '../../../shared/trace'

type NodeKind = TraceManifest['nodes'][number]['kind']

export const TRACE_STATUS_LABELS = {
  running: '运行中',
  success: '成功',
  failure: '失败',
  aborted: '中止',
  error: '错误',
  updating: '更新中',
  updated: '更新完成',
  update_incomplete: '更新未完成',
  update_aborted: '更新中止',
  active: '已激活',
  inactive: '已停用'
}

// 保留协议原值，仅在展示和筛选时区分服务更新与任务执行结果。
const SERVICE_STATUSES = {
  running: 'updating',
  success: 'updated',
  failure: 'update_incomplete',
  aborted: 'update_aborted',
  error: 'error'
} as const

export function traceEventStatus(
  event: Pick<TraceEvent, 'event' | 'status' | 'values'>
): keyof typeof TRACE_STATUS_LABELS | undefined {
  if (event.event === 'auxiliary_state') {
    return event.values?.active === true
      ? 'active'
      : event.values?.active === false
        ? 'inactive'
        : undefined
  }
  if (event.event === 'error') return 'error'
  return event.status && event.event === 'service_update'
    ? SERVICE_STATUSES[event.status]
    : event.status
}

export function traceStatusLabel(status?: TraceStatus, kind?: NodeKind) {
  if (!status) return ''
  if (kind === 'service' && status === 'error') return '更新异常'
  return TRACE_STATUS_LABELS[kind === 'service' ? SERVICE_STATUSES[status] : status]
}

export function traceEventStatusLabel(event: Pick<TraceEvent, 'event' | 'status' | 'values'>) {
  if (event.event === 'service_update') return traceStatusLabel(event.status, 'service')
  const status = traceEventStatus(event)
  return status ? TRACE_STATUS_LABELS[status] : ''
}

export function traceCanvasStatus(state?: TraceNodeState, kind?: NodeKind) {
  if (state?.errorMessage || state?.status === 'error') return 'error'
  // 更新完成不是持续运行，也不是业务成功；服务持续状态由激活标记独立表达。
  return kind === 'service' ? undefined : state?.status
}

export function tracePathIsActive(source?: TraceNodeState, target?: TraceNodeState) {
  return source?.status === 'running' && target?.status === 'running'
}

const ABORT_MODE_LABELS = {
  none: '无打断',
  self: '自身',
  low_priority: '低优先级',
  both: '自身 + 低优先级'
}

function describeActivity(kind: NodeKind, auxiliary: TraceNodeState['auxiliary']) {
  if (kind === 'node') return ''
  if (!auxiliary) return '激活状态未知'

  let label = '未激活'
  if (auxiliary.active) label = kind === 'decorator' ? '监听已激活' : '服务已激活'
  const mode = auxiliary.flowAbortMode
  return mode ? `${label}（${ABORT_MODE_LABELS[mode]}）` : label
}

function describeResult(kind: NodeKind, state: TraceNodeState, status: TraceStatus) {
  if (state.errorMessage) {
    const recentResult = traceStatusLabel(state.status) || '-'
    return `曾发生异常：${state.errorMessage}；最近结果：${recentResult}`
  }
  if (kind === 'decorator' && status === 'success') {
    return state.message === 'ignore_check: bypassed'
      ? '最近一次检查已跳过'
      : '最近一次检查通过（最终判定）'
  }
  if (kind === 'decorator' && status === 'failure') return '最近一次检查未通过（最终判定）'
  return traceStatusLabel(status)
}

export function describeTraceNode(
  kind: NodeKind,
  state: TraceNodeState | undefined,
  status: TraceStatus | undefined
) {
  const activity = describeActivity(kind, state?.auxiliary)
  if (kind === 'service') {
    const result = state?.status ? `最近一次${traceStatusLabel(state.status, kind)}` : ''
    const note = state?.status === 'success' ? '（回调正常返回）' : ''
    const error = state?.errorMessage ? `曾发生异常：${state.errorMessage}` : ''
    return [activity, result + note, error].filter(Boolean).join('；')
  }
  if (!status || !state) return activity || undefined

  const result = describeResult(kind, state, status)
  const duration = state.durationMs === undefined ? '' : ` · ${state.durationMs} ms`
  return [activity, result + duration].filter(Boolean).join('；')
}
