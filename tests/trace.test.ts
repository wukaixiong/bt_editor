import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  applyTraceEvent,
  traceResultIsHistorical,
  traceResultIsStaleInLive,
  createTraceManifest,
  formatTraceCheckDetails,
  parseTrace,
  traceStreamKey,
  type TraceEvent,
  type TraceNodeState
} from '../src/shared/trace'
import { readTraceFile } from '../src/main/services/traceFiles'
import { serializeTraceFile } from '../src/main/services/traceFiles'
import { saveBtFile } from '../src/main/services/btFiles'
import { parseBtFile } from '../src/renderer/src/infrastructure/btFile'
import { createExportTree } from '../src/renderer/src/domain/treeExport'
import { TracePlayback } from '../src/shared/tracePlayback'

test('补保存实时轨迹会写入完整性标记并保持事件内容', () => {
  const content = serializeTraceFile({
    header: {
      ...header,
      capture: { complete: false, reason: 'manual', window: 'subscription' }
    },
    events: [event(0, { event: 'tree_start' }), event(1, { event: 'tree_stop' })]
  })
  const parsed = parseTrace(content)
  assert.deepEqual(
    parsed.events.map((item) => item.event),
    ['tree_start', 'tree_stop']
  )
  assert.deepEqual(parsed.header.capture, {
    complete: false,
    reason: 'manual',
    window: 'subscription'
  })
  assert.match(content, /"type":"bt-trace-end"/)
})
import {
  traceCanvasStatus,
  tracePathIsActive,
  traceEventStatus,
  traceEventStatusLabel,
  traceStatusLabel
} from '../src/renderer/src/utils/tracePresentation'

test('服务更新与任务结果分开展示、筛选，不凭更新事件推断持续激活', () => {
  const statuses = ['running', 'success', 'failure', 'aborted', 'error'] as const
  const labels = ['更新中', '更新完成', '更新未完成', '更新中止', '更新异常']
  const filters = ['updating', 'updated', 'update_incomplete', 'update_aborted', 'error']
  statuses.forEach((status, index) => {
    assert.equal(traceStatusLabel(status, 'service'), labels[index])
    assert.equal(traceEventStatus({ event: 'service_update', status }), filters[index])
    assert.equal(traceEventStatus({ event: 'node_exit', status }), status)
    assert.equal(traceCanvasStatus({ status }, 'service'), status === 'error' ? 'error' : undefined)
    assert.equal(traceCanvasStatus({ status }, 'node'), status)
  })
  assert.equal(traceStatusLabel('success', 'node'), '成功')
  assert.equal(traceStatusLabel('failure', 'decorator'), '失败')
  assert.equal(traceEventStatus({ event: 'error' }), 'error')
  assert.equal(traceEventStatus({ event: 'auxiliary_state' }), undefined)
  assert.equal(traceEventStatusLabel({ event: 'service_update', status: 'error' }), '更新异常')
  assert.equal(
    traceEventStatus({ event: 'auxiliary_state', values: { kind: 'service', active: true } }),
    'active'
  )
  assert.equal(
    traceEventStatusLabel({
      event: 'auxiliary_state',
      values: { kind: 'decorator', active: false }
    }),
    '已停用'
  )

  const states = new Map<string, TraceNodeState>()
  applyTraceEvent(states, event(0, { event: 'service_update', status: 'success' }))
  assert.equal(states.get('4')?.auxiliary, undefined)
  assert.equal(traceCanvasStatus(states.get('4'), 'service'), undefined)
  applyTraceEvent(
    states,
    event(1, { event: 'auxiliary_state', values: { kind: 'service', active: true } })
  )
  applyTraceEvent(
    states,
    event(2, { event: 'service_update', status: 'error', message: 'timeout' })
  )
  applyTraceEvent(states, event(3, { event: 'service_update', status: 'success' }))
  assert.equal(states.get('4')?.auxiliary?.active, true)
  assert.equal(states.get('4')?.status, 'success')
  assert.equal(traceCanvasStatus(states.get('4'), 'service'), 'error')
  assert.equal(traceStatusLabel(states.get('4')?.status, 'service'), '更新完成')
  applyTraceEvent(states, event(4, { event: 'tree_stop', nodeId: undefined }))
  assert.equal(states.get('4')?.auxiliary?.active, false)
  assert.equal(traceCanvasStatus(states.get('4'), 'service'), 'error')
})

test('轨迹连线只在父子节点都处于 running 时激活', () => {
  assert.equal(tracePathIsActive({ status: 'running' }, { status: 'running' }), true)
  assert.equal(tracePathIsActive({ status: 'running' }, { status: 'success' }), false)
  assert.equal(tracePathIsActive({ status: 'failure' }, { status: 'running' }), false)
  assert.equal(tracePathIsActive(undefined, { status: 'running' }), false)
})

test('trace separates exceptions from final results and ages only completed states', () => {
  const states = new Map<string, TraceNodeState>()
  const event = (event: TraceEvent['event'], time: number, status?: TraceEvent['status']) =>
    applyTraceEvent(states, {
      sessionId: 's',
      actorId: 'a',
      seq: time,
      time,
      event,
      nodeId: '1',
      status
    })
  event('node_enter', 0)
  assert.equal(traceResultIsHistorical(states.get('1'), 900), false)
  event('error', 10)
  event('node_exit', 20, 'success')
  assert.equal(states.get('1')?.status, 'success')
  assert.equal(states.get('1')?.errorMessage, '执行异常')
  assert.equal(states.get('1')?.durationMs, 20)
  assert.equal(traceResultIsHistorical(states.get('1'), 900), false)
  event('node_enter', 30)
  assert.equal(states.get('1')?.errorMessage, undefined)
  event('node_exit', 40, 'failure')
  assert.equal(traceResultIsHistorical(states.get('1'), 839), false)
  assert.equal(traceResultIsHistorical(states.get('1'), 840), true)
  event('error', 900)
  event('decorator_check', 901, 'success')
  assert.equal(states.get('1')?.errorMessage, '执行异常')
  applyTraceEvent(states, {
    sessionId: 's',
    actorId: 'a',
    seq: 1000,
    time: 1000,
    event: 'tree_start'
  })
  assert.equal(states.size, 0)
})

test('live follow hides a previous completed branch but keeps running and error states', () => {
  assert.equal(traceResultIsStaleInLive({ status: 'success', updatedAt: 10 }, 20), true)
  assert.equal(traceResultIsStaleInLive({ status: 'running', updatedAt: 10 }, 20), false)
  assert.equal(
    traceResultIsStaleInLive({ status: 'failure', updatedAt: 10, errorMessage: '异常' }, 20),
    false
  )
  assert.equal(traceResultIsStaleInLive({ status: 'success', updatedAt: 30 }, 20), false)
})

const tree = createExportTree(
  parseBtFile(
    JSON.stringify({
      version: 1,
      nodes: [
        { id: '0', type: 'composite', data: { name: 'sequence' } },
        {
          id: '99',
          type: 'task',
          data: {
            name: 'move',
            decorators: [{ name: 'check' }],
            services: [{ name: 'sense' }],
            properties: [{ name: 'speed', value: 3 }]
          }
        }
      ],
      edges: [{ source: '99', target: '0' }]
    })
  )
)!
const header = {
  type: 'bt-trace',
  version: 1,
  treeId: 'tree.bt',
  treeVersion: 'sha256:' + 'a'.repeat(64)
}
function event(seq = 0, changes: Partial<TraceEvent> = {}): TraceEvent {
  return {
    sessionId: 'session',
    actorId: 'a',
    seq,
    time: seq * 10,
    event: 'node_enter',
    nodeId: '4',
    ...changes
  }
}
const encode = (...events: TraceEvent[]) =>
  [header, ...events].map((value) => JSON.stringify(value)).join('\n')

test('附属激活独立于检查结果，快照、取消激活、树停止与回放跳转一致', () => {
  const events = [
    event(0, {
      event: 'auxiliary_state',
      values: { kind: 'decorator', active: true, flowAbortMode: 'low_priority', reason: 'snapshot' }
    }),
    event(1, {
      event: 'decorator_check',
      status: 'failure',
      values: { rawPassed: false, finalPassed: false }
    }),
    event(2, { event: 'error', message: '检查异常' }),
    event(3, {
      event: 'auxiliary_state',
      values: { kind: 'decorator', active: false, flowAbortMode: 'low_priority' }
    }),
    event(4, { event: 'auxiliary_state', nodeId: '5', values: { kind: 'service', active: true } }),
    event(5, { event: 'tree_stop', nodeId: undefined })
  ]
  const parsed = parseTrace(encode(...events))
  const playback = new TracePlayback()
  playback.reset(parsed.events)
  assert.equal(playback.seek(0).get('4')?.status, undefined)
  const checked = playback.seek(1).get('4')!
  assert.equal(checked.auxiliary?.active, true)
  assert.equal(checked.status, 'failure')
  const inactive = playback.seek(3).get('4')!
  assert.equal(inactive.auxiliary?.active, false)
  assert.equal(inactive.errorMessage, '检查异常')
  assert.deepEqual(inactive.values, { rawPassed: false, finalPassed: false })
  assert.equal(inactive.updatedAt, 20)
  assert.equal(playback.seek(5).get('5')?.auxiliary?.active, false)
  assert.equal(playback.seek(1).get('4')?.auxiliary?.active, true)
  playback.reset([event(0, { event: 'decorator_check', status: 'success' })])
  assert.equal(playback.seek(0).get('4')?.auxiliary, undefined)
})

test('附属激活协议拒绝缺失状态、错误类型及混用执行状态', () => {
  for (const values of [
    undefined,
    {},
    { kind: 'task', active: true },
    { kind: 'service', active: 'true' },
    { kind: 'service', active: true, flowAbortMode: 'self' },
    { kind: 'decorator', active: true, flowAbortMode: 'bad' }
  ]) {
    assert.throws(() => parseTrace(encode(event(0, { event: 'auxiliary_state', values }))))
  }
  const values = { kind: 'service', active: true }
  assert.throws(() =>
    parseTrace(encode(event(0, { event: 'auxiliary_state', values, status: 'running' })))
  )
  assert.throws(() =>
    parseTrace(encode(event(0, { event: 'auxiliary_state', values, nodeId: undefined })))
  )
  assert.deepEqual(formatTraceCheckDetails({ rawResult: 'failure', finalResult: 'success' }), [
    { label: '原始结果', value: '失败' },
    { label: '最终结果', value: '成功' }
  ])
  assert.equal(
    formatTraceCheckDetails({ rawPassed: false, inverse: true, finalPassed: true }).length,
    3
  )
})

test('通用 checks 详情不依赖血量类型，支持原因码、取反及格式异常降级', () => {
  const result = formatTraceCheckDetails({
    checks: [
      {
        name: '技能冷却',
        actual: 300,
        operator: '<=',
        expected: 0,
        passed: false,
        reasonCode: 'skill_cooldown',
        message: '冷却尚未结束'
      },
      null,
      { name: '无结果的错误数据' }
    ],
    rawPassed: false,
    inverse: true,
    finalPassed: true
  })
  assert.equal(result[0].value, '300 <= 0：未通过')
  assert.equal(result[1].value, 'skill_cooldown')
  assert.equal(result.at(-1)?.value, '通过')
})

test('节点最近五次执行随回放位置更新，同一次执行共用序号', () => {
  const events = [event(0, { event: 'tree_start', nodeId: undefined })]
  for (let index = 0; index < 6; index++) {
    events.push(event(events.length, { event: 'node_enter' }))
    events.push(
      event(events.length, { event: 'node_exit', status: index % 2 ? 'failure' : 'success' })
    )
  }

  const playback = new TracePlayback()
  playback.reset(events)
  const first = playback.seek(1).get('4')?.recentRuns
  assert.deepEqual(first, [{ seq: 1, status: 'running' }])
  assert.deepEqual(playback.seek(2).get('4')?.recentRuns, [{ seq: 1, status: 'success' }])
  assert.deepEqual(playback.seek(12).get('4')?.recentRuns, [
    { seq: 3, status: 'failure' },
    { seq: 5, status: 'success' },
    { seq: 7, status: 'failure' },
    { seq: 9, status: 'success' },
    { seq: 11, status: 'failure' }
  ])
  assert.deepEqual(first, [{ seq: 1, status: 'running' }])
  assert.deepEqual(playback.seek(1).get('4')?.recentRuns, first)
  assert.equal(playback.seek(0).get('4')?.recentRuns, undefined)
})

test('中途退出、执行异常和树停止保持执行记录一致，辅助节点不写入记录', () => {
  const states = new Map<string, TraceNodeState>()
  applyTraceEvent(states, event(0, { event: 'node_exit', status: 'failure' }))
  applyTraceEvent(states, event(1, { event: 'node_enter' }))
  applyTraceEvent(states, event(2, { event: 'error', message: 'callback failed' }))
  assert.deepEqual(states.get('4')?.recentRuns, [
    { seq: 0, status: 'failure' },
    { seq: 1, status: 'error' }
  ])
  applyTraceEvent(states, event(3, { event: 'node_exit', status: 'failure' }))
  applyTraceEvent(states, event(4, { event: 'node_enter' }))
  applyTraceEvent(states, event(5, { event: 'decorator_check', nodeId: '2', status: 'success' }))
  applyTraceEvent(states, event(6, { event: 'service_update', nodeId: '3', status: 'running' }))
  applyTraceEvent(states, event(7, { event: 'tree_stop', nodeId: undefined }))
  assert.deepEqual(states.get('4')?.recentRuns, [
    { seq: 0, status: 'failure' },
    { seq: 1, status: 'failure' },
    { seq: 4, status: 'aborted' }
  ])
  assert.equal(states.get('2')?.recentRuns, undefined)
  assert.equal(states.get('3')?.recentRuns, undefined)
  applyTraceEvent(states, event(8, { event: 'tree_start', nodeId: undefined }))
  assert.equal(states.size, 0)
})

test('检查点回放随机前后跳转与全量规约一致，重置清理旧流状态', () => {
  const events = Array.from({ length: 6000 }, (_, seq) =>
    event(seq, {
      event: 'property_change',
      nodeId: String(seq % 11),
      values: { count: seq }
    })
  )
  const playback = new TracePlayback()
  playback.reset(events)
  for (const target of [5999, 5100, 1000, 4000, -1, 2500, 5999, 0]) {
    const expected = new Map<string, TraceNodeState>()
    for (let i = 0; i <= target; i++) applyTraceEvent(expected, events[i])
    assert.deepEqual(playback.seek(target), expected)
  }
  playback.reset([event(0)], new Map([['base', { status: 'running' }]]))
  assert.deepEqual(playback.seek(-1), new Map([['base', { status: 'running' }]]))
})

test('中途快照的耗时标记为已观察时长，兼容旧消息且显式 durationMs 优先', () => {
  for (const snapshot of [
    { snapshot: true },
    { message: 'capture snapshot; earlier history unknown' }
  ]) {
    const states = new Map<string, TraceNodeState>()
    applyTraceEvent(states, event(0, snapshot))
    applyTraceEvent(states, event(2, { event: 'node_exit', status: 'success' }))
    assert.equal(states.get('4')?.durationMs, 20)
    assert.equal(states.get('4')?.durationEstimated, true)
    applyTraceEvent(states, event(3, snapshot))
    applyTraceEvent(states, event(4, { event: 'node_exit', status: 'success', durationMs: 100 }))
    assert.equal(states.get('4')?.durationMs, 100)
    assert.equal(states.get('4')?.durationEstimated, false)
  }
})

test('录制文件完整性标记可往返，拒绝尾标记后的事件或非法元数据', () => {
  const capture = { complete: true, reason: 'timeout', window: 'subscription' }
  const end = JSON.stringify({ type: 'bt-trace-end', capture })
  assert.deepEqual(parseTrace(encode(event()) + '\n' + end).header.capture, capture)
  assert.throws(
    () => parseTrace(encode(event()) + '\n' + end + '\n' + JSON.stringify(event(1))),
    /结束标记/
  )
  assert.throws(
    () =>
      parseTrace(encode(event()) + '\n' + JSON.stringify({ type: 'bt-trace-end', capture: {} })),
    /完整性/
  )
  assert.throws(() => parseTrace(encode(event(0, { snapshot: 'bad' as never }))), /snapshot/)
})

test('轨迹验证行号、版本、必需参数、重复序号和倒退时间', () => {
  assert.equal(parseTrace('\uFEFF' + encode(event()) + '\n').events.length, 1)
  assert.throws(() => parseTrace(encode(event(0, { event: 'node_exit' }))), /第 2 行.*最终状态/)
  assert.throws(() => parseTrace(encode(event(0, { nodeId: undefined }))), /nodeId/)
  assert.throws(() => parseTrace(encode(event(1), event(1))), /第 3 行.*递增/)
  assert.throws(() => parseTrace(encode(event(1), event(2, { time: 0 }))), /倒退/)
  assert.throws(() => parseTrace(encode(event(0, { event: 'service_update' }))), /status/)
  assert.throws(() => parseTrace(encode(event(0, { event: 'property_change' }))), /values/)
  assert.throws(
    () => parseTrace(JSON.stringify({ ...header, version: 2 }) + '\n' + JSON.stringify(event())),
    /文件头/
  )
  assert.throws(() => parseTrace(encode(event()) + '\n{'), /第 3 行/)
  assert.throws(() => parseTrace(' '.repeat(16 * 1024 * 1024 + 1)), /16 MB/)
})

test('多个 session 和 actor 的序号独立，序号空洞保留给界面提示', () => {
  const recording = parseTrace(
    encode(event(5), event(0, { actorId: 'b' }), event(9), event(0, { sessionId: 'another' }))
  )
  assert.equal(recording.events.length, 4)
  assert.notEqual(
    traceStreamKey({ sessionId: 'a/b', actorId: 'c' }),
    traceStreamKey({ sessionId: 'a', actorId: 'b/c' })
  )
})

test('血量检查详情按当前事件格式化，支持层数、取反及找不到目标', () => {
  assert.deepEqual(
    formatTraceCheckDetails({
      kind: 'hp_layer_percent',
      target: 'other',
      targetMonId: '2001',
      hp: 35,
      hpLimit: 100,
      hpLayer: 2,
      hpPercent: 35,
      actual: [2, 35],
      operator: 'in',
      expected: [
        [1, 20],
        [2, 60]
      ],
      reason: 'condition_met',
      rawPassed: true,
      inverse: true,
      finalPassed: false
    }),
    [
      { label: '判断对象', value: '其他怪物' },
      { label: '目标怪物实例', value: '2001' },
      { label: '当前血量', value: '35' },
      { label: '血量上限', value: '100' },
      { label: '血条层数', value: '2' },
      { label: '当前血量百分比', value: '35%' },
      { label: '比较条件', value: '[2, 35] in [[1, 20], [2, 60]]' },
      { label: '判断原因', value: '条件成立' },
      { label: '原始判断', value: '通过' },
      { label: '取反', value: '是' },
      { label: '最终结果', value: '未通过' }
    ]
  )
  assert.deepEqual(
    formatTraceCheckDetails({
      kind: 'hp_percent',
      target: 'other',
      targetTypeId: 9,
      reason: 'target_not_found'
    }),
    [
      { label: '判断对象', value: '其他怪物' },
      { label: '目标怪物类型', value: '9' },
      { label: '判断原因', value: '未找到目标怪物' }
    ]
  )
  assert.deepEqual(formatTraceCheckDetails({ arbitrary: 'value' }), [])
})

test('状态规约保留跨 tick 运行、耗时、变量，停止中止，重启清理', () => {
  const states = new Map<string, TraceNodeState>()
  applyTraceEvent(states, event())
  applyTraceEvent(states, event(1, { event: 'tick_start', nodeId: undefined }))
  assert.equal(states.get('4')?.status, 'running')
  applyTraceEvent(states, event(2, { event: 'property_change', values: { hp: 10 } }))
  applyTraceEvent(states, event(3, { event: 'node_exit', status: 'success' }))
  assert.deepEqual(states.get('4')?.values, { hp: 10 })
  assert.equal(states.get('4')?.durationMs, 30)
  applyTraceEvent(states, event(4))
  assert.equal(states.get('4')?.durationMs, undefined)
  applyTraceEvent(states, event(5, { event: 'tree_stop', nodeId: undefined }))
  assert.equal(states.get('4')?.status, 'aborted')
  applyTraceEvent(states, event(6, { event: 'tree_start', nodeId: undefined }))
  assert.equal(states.size, 0)
})

test('版本指纹忽略展示配置，参数、顺序与附件改变会更改版本', async () => {
  const original = await createTraceManifest('tree.bt', tree)
  assert.deepEqual(
    original.nodes.map((node) => [node.nodeId, node.kind]),
    [
      ['1', 'node'],
      ['4', 'node'],
      ['2', 'decorator'],
      ['3', 'service']
    ]
  )
  const changed = structuredClone(tree)
  changed.childNodes![0].properties[0].tooltip = '帮助'
  changed.childNodes![0].properties[0].label = '速度'
  assert.equal((await createTraceManifest('tree.bt', changed)).treeVersion, original.treeVersion)
  changed.childNodes![0].properties[0].value = 10
  assert.notEqual((await createTraceManifest('tree.bt', changed)).treeVersion, original.treeVersion)
  const attachmentChanged = structuredClone(tree)
  attachmentChanged.childNodes![0].services = []
  assert.notEqual(
    (await createTraceManifest('tree.bt', attachmentChanged)).treeVersion,
    original.treeVersion
  )
  const reordered = structuredClone(tree)
  reordered.childNodes!.push({
    ...structuredClone(reordered.childNodes![0]),
    nodeId: 5,
    decorators: [],
    services: []
  })
  const before = await createTraceManifest('tree.bt', reordered)
  reordered.childNodes!.reverse()
  assert.notEqual((await createTraceManifest('tree.bt', reordered)).treeVersion, before.treeVersion)
})

test('导出脚本可使用 ctx.trace 生成任意语言的轨迹头，文件读入后匹配版本', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'bt-trace-'))
  try {
    const file = join(directory, 'tree.bt')
    await writeFile(
      join(directory, 'export.js'),
      'exports.onTreeSave = ({fs, path, trace}) => fs.writeFileSync(path + ".trace.jsonl", JSON.stringify(trace) + "\\n" + JSON.stringify({sessionId:"s",actorId:"a",seq:0,time:0,event:"node_enter",nodeId:"4"}))'
    )
    assert.equal((await saveBtFile(file, '{}', tree)).exportError, undefined)
    const result = await readTraceFile(file + '.trace.jsonl')
    assert.equal(
      result.recording.header.treeVersion,
      (await createTraceManifest('tree.bt', tree)).treeVersion
    )
    assert.equal(result.recording.events[0].nodeId, '4')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
