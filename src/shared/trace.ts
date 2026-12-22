import type { ExportTreeNode } from './bt'

export const TRACE_MAX_BYTES = 16 * 1024 * 1024
export const TRACE_MAX_EVENTS = 100_000
export const TRACE_EVENTS = [
  'tree_start',
  'tree_stop',
  'tick_start',
  'tick_end',
  'node_enter',
  'node_exit',
  'decorator_check',
  'service_update',
  'auxiliary_state',
  'property_change',
  'error'
] as const
export type TraceEventKind = (typeof TRACE_EVENTS)[number]
export type TraceStatus = 'running' | 'success' | 'failure' | 'aborted' | 'error'
export type TraceAuxiliaryKind = 'decorator' | 'service'
export type TraceAbortMode = 'none' | 'self' | 'low_priority' | 'both'
export interface TraceAuxiliaryState {
  kind: TraceAuxiliaryKind
  active: boolean
  flowAbortMode?: TraceAbortMode
}
export interface TraceHeader {
  type: 'bt-trace'
  version: 1
  treeId: string
  treeVersion: string
  capture?: { complete: boolean; reason: string; window: 'subscription' }
}
export interface TraceEvent {
  origin?: { stream: number; sessionId: string; actorId: string; seq: number; time: number }
  sessionId: string
  actorId: string
  seq: number
  time: number
  tick?: number
  event: TraceEventKind
  nodeId?: string
  status?: TraceStatus
  durationMs?: number
  snapshot?: boolean
  message?: string
  values?: Record<string, unknown>
}

export interface TraceCheckDetail {
  label: string
  value: string
}

export interface TraceCheck {
  name: string
  actual: unknown
  operator: string
  expected: unknown
  passed: boolean
  reasonCode?: string
  message?: string
}

export function formatTraceCheckDetails(
  values: Record<string, unknown> | undefined
): TraceCheckDetail[] {
  if (!values) return []

  const rows: TraceCheckDetail[] = []
  const add = (label: string, value: unknown) => {
    if (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value)))
      rows.push({ label, value: String(value).slice(0, 512) })
  }
  if (Array.isArray(values.checks)) {
    for (const [index, check] of values.checks.slice(0, 20).entries()) {
      if (!isRecord(check) || typeof check.name !== 'string' || typeof check.passed !== 'boolean')
        continue
      const name = `${index + 1}. ${check.name.slice(0, 80)}`
      add(
        name,
        `${formatTraceValue(check.actual)} ${formatTraceValue(check.operator)} ${formatTraceValue(check.expected)}：${check.passed ? '通过' : '未通过'}`
      )
      if (typeof check.reasonCode === 'string') add(`${name} 原因码`, check.reasonCode)
      if (typeof check.message === 'string') add(`${name} 说明`, check.message)
    }
  }
  if (values.kind === 'decorator' || values.kind === 'service') {
    add('节点类型', values.kind === 'decorator' ? '装饰器' : '服务')
    if (typeof values.active === 'boolean') add('激活状态', values.active ? '已激活' : '未激活')
    const modes: Record<string, string> = {
      none: '无打断',
      self: '自身',
      low_priority: '低优先级',
      both: '自身 + 低优先级'
    }
    if (typeof values.flowAbortMode === 'string')
      add('打断配置', modes[values.flowAbortMode] ?? values.flowAbortMode)
    const reasons: Record<string, string> = {
      registered: '注册监听',
      unregistered: '取消监听',
      snapshot: '接入快照'
    }
    if (typeof values.reason === 'string') add('变化来源', reasons[values.reason] ?? values.reason)
  }
  const results: Record<string, string> = {
    success: '成功',
    failure: '失败',
    running: '运行中',
    aborted: '中止',
    error: '异常'
  }
  if (typeof values.rawResult === 'string')
    add('原始结果', results[values.rawResult] ?? values.rawResult)
  if (typeof values.finalResult === 'string')
    add('最终结果', results[values.finalResult] ?? values.finalResult)
  const target =
    values.target === 'self' ? '自身' : values.target === 'other' ? '其他怪物' : undefined
  if (target) add('判断对象', target)
  add('目标怪物实例', values.targetMonId)
  add('目标怪物类型', values.targetTypeId)
  add('当前血量', values.hp)
  add('血量上限', values.hpLimit)
  add('血条层数', values.hpLayer)
  if (typeof values.hpPercent === 'number' && Number.isFinite(values.hpPercent))
    add('当前血量百分比', `${values.hpPercent}%`)
  if (
    values.actual !== undefined &&
    values.operator !== undefined &&
    values.expected !== undefined
  ) {
    add(
      '比较条件',
      `${formatTraceValue(values.actual)} ${formatTraceValue(values.operator)} ${formatTraceValue(values.expected)}`
    )
  }
  if (values.reason === 'target_not_found') add('判断原因', '未找到目标怪物')
  else if (values.reason === 'condition_met') add('判断原因', '条件成立')
  else if (values.reason === 'condition_not_met') add('判断原因', '条件不成立')
  if (typeof values.rawPassed === 'boolean') add('原始判断', values.rawPassed ? '通过' : '未通过')
  if (typeof values.inverse === 'boolean') add('取反', values.inverse ? '是' : '否')
  if (typeof values.finalPassed === 'boolean')
    add('最终结果', values.finalPassed ? '通过' : '未通过')
  return rows
}

function formatTraceValue(value: unknown, depth = 0): string {
  if (depth > 3) return '?'
  if (Array.isArray(value))
    return `[${value
      .slice(0, 2)
      .map((item) => formatTraceValue(item, depth + 1))
      .join(', ')}${value.length > 2 ? ', ...' : ''}]`
  if (typeof value === 'string') return value.slice(0, 256)
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return '?'
}
export interface TraceRecording {
  header: TraceHeader
  events: TraceEvent[]
}
export interface TraceManifest extends TraceHeader {
  nodes: Array<{ nodeId: string; kind: 'node' | 'decorator' | 'service'; type: string }>
}

// 对导出结构计算版本；显示名称、控件参数等配置元数据不影响运行版本。
export function traceTreeContent(tree: ExportTreeNode): string {
  return JSON.stringify(tree, (key, value) => {
    if (key === 'properties' && Array.isArray(value)) {
      return value
        .map((item) => ({ name: item.name, value: item.value }))
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    }
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((name) => [name, value[name]])
      )
    }
    return value
  })
}

export async function createTraceManifest(
  treeId: string,
  tree: ExportTreeNode
): Promise<TraceManifest> {
  const bytes = new TextEncoder().encode(traceTreeContent(tree))
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  const treeVersion =
    'sha256:' +
    Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
  const nodes: TraceManifest['nodes'] = []
  const visit = (node: ExportTreeNode) => {
    nodes.push({ nodeId: String(node.nodeId), kind: 'node', type: node.type })
    for (const item of node.decorators ?? [])
      nodes.push({ nodeId: String(item.nodeId), kind: 'decorator', type: item.type })
    for (const item of node.services ?? [])
      nodes.push({ nodeId: String(item.nodeId), kind: 'service', type: item.type })
    for (const child of node.childNodes ?? []) visit(child)
  }
  visit(tree)
  return { type: 'bt-trace', version: 1, treeId, treeVersion, nodes }
}

export function traceStreamKey(event: Pick<TraceEvent, 'sessionId' | 'actorId'>) {
  return JSON.stringify([event.sessionId, event.actorId])
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 256
}
function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

export function parseTrace(content: string): TraceRecording {
  if (new TextEncoder().encode(content).length > TRACE_MAX_BYTES)
    throw new Error('轨迹文件不能超过 16 MB')
  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/)
  let header: TraceHeader | undefined
  const events: TraceEvent[] = []
  const streams = new Map<string, TraceEvent>()
  let ended = false
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].trim()
    if (!line) continue
    try {
      if (line.length > 65536) throw new Error('单行轨迹过长')
      const value: unknown = JSON.parse(line)
      if (!isRecord(value)) throw new Error('必须是 JSON 对象')
      if (ended) throw new Error('录制结束标记后不能包含其他数据')
      if (!header) {
        if (
          value.type !== 'bt-trace' ||
          value.version !== 1 ||
          !isText(value.treeId) ||
          typeof value.treeVersion !== 'string' ||
          !/^sha256:[a-f0-9]{64}$/.test(value.treeVersion)
        ) {
          throw new Error('缺少有效的 bt-trace v1 文件头或树版本')
        }
        header = {
          type: 'bt-trace',
          version: 1,
          treeId: value.treeId,
          treeVersion: value.treeVersion
        }
        if (value.capture !== undefined) header.capture = parseCapture(value.capture)
        continue
      }
      if (value.type === 'bt-trace-end') {
        header.capture = parseCapture(value.capture)
        ended = true
        continue
      }
      if (
        !isText(value.sessionId) ||
        !isText(value.actorId) ||
        !Number.isSafeInteger(value.seq) ||
        !isNumber(value.seq) ||
        !isNumber(value.time) ||
        !TRACE_EVENTS.includes(value.event as TraceEventKind)
      ) {
        throw new Error('sessionId、actorId、seq、time 或 event 无效')
      }
      if (value.nodeId !== undefined && !isText(value.nodeId))
        throw new Error('nodeId 必须是非空字符串')
      if (
        [
          'node_enter',
          'node_exit',
          'decorator_check',
          'service_update',
          'auxiliary_state',
          'property_change'
        ].includes(value.event as string) &&
        !isText(value.nodeId)
      ) {
        throw new Error('节点事件必须指定 nodeId')
      }
      if (
        value.status !== undefined &&
        !['running', 'success', 'failure', 'aborted', 'error'].includes(value.status as string)
      )
        throw new Error('status 无效')
      if (
        value.event === 'node_exit' &&
        !['success', 'failure', 'aborted'].includes(value.status as string)
      )
        throw new Error('node_exit 需要最终状态')
      if (
        value.event === 'decorator_check' &&
        !['success', 'failure'].includes(value.status as string)
      )
        throw new Error('decorator_check 需要 success 或 failure')
      if (value.event === 'service_update' && value.status === undefined)
        throw new Error('service_update 需要 status')
      if (value.event === 'auxiliary_state') {
        const data = value.values
        if (
          !isRecord(data) ||
          !['decorator', 'service'].includes(data.kind as string) ||
          typeof data.active !== 'boolean' ||
          value.status !== undefined ||
          (data.flowAbortMode !== undefined &&
            (data.kind !== 'decorator' ||
              !['none', 'self', 'low_priority', 'both'].includes(data.flowAbortMode as string)))
        )
          throw new Error(
            'auxiliary_state 需要 kind、布尔 active 和可选的 flowAbortMode，不使用 status'
          )
      }
      if (value.tick !== undefined && (!isNumber(value.tick) || !Number.isSafeInteger(value.tick)))
        throw new Error('tick 无效')
      if (value.durationMs !== undefined && !isNumber(value.durationMs))
        throw new Error('durationMs 无效')
      if (value.snapshot !== undefined && typeof value.snapshot !== 'boolean')
        throw new Error('snapshot 必须是布尔值')
      if (
        value.message !== undefined &&
        (typeof value.message !== 'string' || value.message.length > 8192)
      )
        throw new Error('message 无效或过长')
      if (value.values !== undefined && !isRecord(value.values))
        throw new Error('values 必须是 JSON 对象')
      if (value.event === 'property_change' && !isRecord(value.values))
        throw new Error('property_change 需要 values')
      const event = value as unknown as TraceEvent
      const key = traceStreamKey(event)
      const previous = streams.get(key)
      // 不重排原始日志，避免掩盖漏包、重复事件和错误的后端时钟。
      if (previous && (event.seq <= previous.seq || event.time < previous.time))
        throw new Error('同一实例的 seq 必须递增，time 不能倒退')
      streams.set(key, event)
      events.push(event)
      if (events.length > TRACE_MAX_EVENTS) throw new Error('轨迹事件不能超过 100000 条')
    } catch (error) {
      throw new Error(
        `轨迹第 ${index + 1} 行：${error instanceof Error ? error.message : String(error)}`
      )
    }
  }
  if (!header || !events.length) throw new Error('轨迹缺少文件头或事件')
  return { header, events }
}

function parseCapture(value: unknown): NonNullable<TraceHeader['capture']> {
  if (
    !isRecord(value) ||
    typeof value.complete !== 'boolean' ||
    typeof value.reason !== 'string' ||
    value.reason.length > 256 ||
    value.window !== 'subscription'
  )
    throw new Error('录制完整性信息无效')
  return { complete: value.complete, reason: value.reason, window: 'subscription' }
}

const TRACE_RUN_HISTORY_LIMIT = 5

export interface TraceRun {
  seq: number
  status: TraceStatus
}

export interface TraceNodeState {
  status?: TraceStatus
  recentRuns?: readonly TraceRun[]
  auxiliary?: TraceAuxiliaryState
  // 异常与最终结果独立保存，同一轮退出或检查结果不能掩盖异常。
  errorMessage?: string
  updatedAt?: number
  enteredAt?: number
  durationMs?: number
  durationEstimated?: boolean
  enteredAtKnown?: boolean
  message?: string
  values?: Record<string, unknown>
}
function withTraceRun(state: TraceNodeState, run: TraceRun, replaceLatest = false) {
  const runs = state.recentRuns ?? []
  const latest = runs.at(-1)
  // 回放检查点共享旧状态，更新一次执行时也创建新记录。
  if (latest && replaceLatest) return [...runs.slice(0, -1), { ...run, seq: latest.seq }]
  return [...runs.slice(1 - TRACE_RUN_HISTORY_LIMIT), run]
}

export function applyTraceEvent(states: Map<string, TraceNodeState>, event: TraceEvent) {
  if (event.event === 'tree_start') states.clear()
  if (event.event === 'tree_stop') {
    for (const [id, state] of states) {
      const next = { ...state }
      if (state.status === 'running') {
        if (state.enteredAt !== undefined)
          next.recentRuns = withTraceRun(state, { seq: event.seq, status: 'aborted' }, true)
        next.status = 'aborted'
        next.enteredAt = undefined
        next.updatedAt = event.time
      }
      if (state.auxiliary) next.auxiliary = { ...state.auxiliary, active: false }
      states.set(id, next)
    }
  }
  if (event.nodeId === undefined) return
  const previous = states.get(event.nodeId) ?? {}
  const state = { ...previous }
  if (event.event === 'auxiliary_state') {
    // 激活生命周期不覆盖上次检查结果、异常、耗时或业务详情。
    const data = event.values!
    state.auxiliary = {
      kind: data.kind as TraceAuxiliaryKind,
      active: data.active as boolean,
      ...(data.flowAbortMode === undefined
        ? {}
        : { flowAbortMode: data.flowAbortMode as TraceAbortMode })
    }
    states.set(event.nodeId, state)
    return
  }
  if (
    ['node_enter', 'node_exit', 'error', 'decorator_check', 'service_update'].includes(event.event)
  )
    state.updatedAt = event.time
  if (event.event === 'node_enter') {
    state.recentRuns = withTraceRun(
      previous,
      { seq: event.seq, status: 'running' },
      previous.status === 'running'
    )
    state.status = 'running'
    state.errorMessage = undefined
    state.enteredAt = event.time
    state.enteredAtKnown = !(event.snapshot || event.message?.startsWith('capture snapshot;'))
    state.durationMs = undefined
    state.durationEstimated = undefined
    state.message = undefined
  } else if (event.event === 'node_exit') {
    if (event.status)
      state.recentRuns = withTraceRun(
        previous,
        { seq: event.seq, status: event.status },
        previous.enteredAt !== undefined
      )
    state.status = event.status
    state.durationMs =
      event.durationMs ??
      (previous.enteredAt === undefined ? undefined : event.time - previous.enteredAt)
    state.durationEstimated = event.durationMs === undefined && previous.enteredAtKnown === false
    state.enteredAt = undefined
  } else if (event.event === 'error') {
    if (previous.enteredAt !== undefined)
      state.recentRuns = withTraceRun(previous, { seq: event.seq, status: 'error' }, true)
    state.status = 'error'
    state.errorMessage = event.message || '执行异常'
  } else if (event.event === 'decorator_check' || event.event === 'service_update') {
    state.status = event.status
    if (event.status === 'error') state.errorMessage = event.message || '更新异常'
  }
  if (event.durationMs !== undefined) {
    state.durationMs = event.durationMs
    state.durationEstimated = false
  }
  if (event.message !== undefined) state.message = event.message
  if (event.values) state.values = { ...previous.values, ...event.values }
  states.set(event.nodeId, state)
}

export function traceResultIsHistorical(state: TraceNodeState | undefined, time: number) {
  return (
    !!state?.status &&
    state.status !== 'running' &&
    !state.errorMessage &&
    state.status !== 'error' &&
    state.updatedAt !== undefined &&
    time - state.updatedAt >= 800
  )
}

// 实时跟随时，新的执行入口已经开始后，旧轮次的终态不再代表当前画面。
// running 和 error 不能被清掉：前者是生命周期，后者是需要保留的诊断信息。
export function traceResultIsStaleInLive(
  state: TraceNodeState | undefined,
  latestExecutionStart: number | undefined
) {
  return (
    !!state?.status &&
    state.status !== 'running' &&
    !state.errorMessage &&
    latestExecutionStart !== undefined &&
    state.updatedAt !== undefined &&
    state.updatedAt < latestExecutionStart
  )
}
