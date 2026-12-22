import test from 'node:test'
import assert from 'node:assert/strict'
import { createPinia, setActivePinia } from 'pinia'
import type { BtConfigCollections } from '../src/renderer/src/infrastructure/btFile'
import { hydrateBtFileData, parseBtFile } from '../src/renderer/src/infrastructure/btFile'
import { planConfigSync } from '../src/renderer/src/infrastructure/configSync'
import { useFlowStore } from '../src/renderer/src/stores/flowStore'
import { useLocalStore } from '../src/renderer/src/stores/localStore'

const oldConfigs: BtConfigCollections = {
  compositeCfgs: [{ name: 'sequence', label: '旧顺序', icon: 'old-sequence', properties: [] }],
  taskCfgs: [
    {
      name: 'move',
      label: '移动',
      icon: 'old-move',
      description: '旧说明',
      properties: [{ name: 'speed', type: 'number', label: '速度', min: 0 }]
    }
  ],
  decoratorCfgs: [
    {
      name: 'check',
      label: '检查',
      icon: 'old-check',
      properties: [{ name: 'threshold', type: 'number', label: '阈值', min: 0 }]
    }
  ],
  serviceCfgs: []
}

function rawTree(extraProperties: unknown[] = []) {
  return JSON.stringify({
    version: 1,
    nodes: [
      { id: '0', type: 'composite', data: { name: 'sequence' } },
      {
        id: '1',
        type: 'task',
        data: {
          name: 'move',
          properties: [{ name: 'speed', value: 5 }, ...extraProperties],
          decorators: [{ name: 'check', index: 1, properties: [{ name: 'threshold', value: 10 }] }]
        }
      }
    ],
    edges: [{ source: '1', target: '0' }]
  })
}

function hydrated(configs: BtConfigCollections, extraProperties: unknown[] = []) {
  return hydrateBtFileData(parseBtFile(rawTree(extraProperties)), configs)
}

test('配置同步计划刷新元数据、保留值并列出新增参数和兼容问题', () => {
  const current = hydrated(oldConfigs, [{ name: 'legacy', value: 'keep' }])
  const next: BtConfigCollections = structuredClone(oldConfigs)
  next.compositeCfgs[0] = { ...next.compositeCfgs[0], label: '顺序 v2' }
  next.taskCfgs[0] = {
    name: 'move',
    label: '移动 v2',
    icon: 'new-move',
    description: '新说明',
    properties: [
      { name: 'speed', type: 'number', label: '速度', min: 0, max: 4 },
      { name: 'enabled', type: 'switch', label: '启用', required: true },
      { name: 'mode', type: 'select', label: '模式', options: ['a', 'b'] }
    ]
  }
  next.decoratorCfgs[0] = {
    ...next.decoratorCfgs[0],
    label: '检查 v2',
    properties: [
      { name: 'threshold', type: 'number', label: '阈值', min: 0, max: 20 },
      { name: 'mode', type: 'select', label: '模式', options: ['x'] }
    ]
  }

  const before = JSON.stringify(current)
  const plan = planConfigSync(current.nodes, next)
  assert.equal(JSON.stringify(current), before, '计划不能修改当前树')
  assert.equal(plan.requiresReview, true)
  assert.equal(plan.summary.changedItems, 3)
  assert.equal(plan.summary.addedProperties, 3)
  assert.equal(plan.summary.retainedProperties, 1)
  assert.equal(plan.summary.changedProperties, 2)
  assert.equal(plan.summary.issues, 2)
  assert.equal(plan.summary.missingDefinitions, 0)

  const root = plan.nodes[0]
  const task = plan.nodes[1]
  assert.equal(root.data.label, '顺序 v2')
  assert.equal(task.data.label, '移动 v2')
  assert.equal(task.data.icon, 'new-move')
  assert.deepEqual(
    task.data.properties.map((property) => [property.name, property.value]),
    [
      ['speed', 5],
      ['enabled', null],
      ['mode', null],
      ['legacy', 'keep']
    ]
  )
  const decorator = task.data.decorators[0]
  assert.equal(decorator.label, '检查 v2')
  assert.deepEqual(
    decorator.properties.map((property) => [property.name, property.value]),
    [
      ['threshold', 10],
      ['mode', null]
    ]
  )
  const taskChange = plan.changes.find(
    (change) => change.nodeId === '1' && change.targetType === 'node'
  )!
  assert.deepEqual(taskChange.addedProperties, ['enabled', 'mode'])
  assert.deepEqual(taskChange.retainedProperties, ['legacy'])
  assert.ok(taskChange.issues.some((issue) => issue.code === 'invalid-value'))
  assert.ok(taskChange.issues.some((issue) => issue.code === 'required-empty'))
  assert.deepEqual(
    task.data.properties.find((property) => property.name === 'enabled')?.required,
    true
  )
  assert.equal(task.data.properties.find((property) => property.name === 'speed')?.max, 4)

  const narrowed = structuredClone(oldConfigs)
  narrowed.taskCfgs[0].properties[0].max = 4
  assert.equal(planConfigSync(hydrated(oldConfigs).nodes, narrowed).requiresReview, true)
})

test('配置同步正确识别缺失定义、非法值及未配置工程', () => {
  const current = hydrated(oldConfigs)
  const plan = planConfigSync(current.nodes, {
    compositeCfgs: [],
    taskCfgs: [],
    decoratorCfgs: [],
    serviceCfgs: []
  })
  assert.equal(plan.requiresReview, true)
  assert.equal(plan.summary.missingDefinitions, 3)
  assert.ok(plan.changes.every((change) => change.issues[0]?.code === 'missing-definition'))
  assert.deepEqual(plan.nodes, current.nodes)

  const retained = planConfigSync(
    hydrated(oldConfigs, [{ name: 'legacy', value: 'keep' }]).nodes,
    oldConfigs
  )
  assert.equal(retained.summary.retainedProperties, 1)
  assert.equal(retained.requiresReview, false)
  assert.equal(retained.changes.length, 1)

  const requiredConfigs = structuredClone(oldConfigs)
  requiredConfigs.taskCfgs[0].properties[0].required = true
  const invalidNodes = hydrated(requiredConfigs).nodes
  invalidNodes[1].data.properties[0].value = null
  const renamedConfigs = structuredClone(requiredConfigs)
  renamedConfigs.taskCfgs[0].label = '移动（仅改展示名）'
  const preexistingIssue = planConfigSync(invalidNodes, renamedConfigs)
  assert.equal(preexistingIssue.summary.issues, 1)
  assert.equal(preexistingIssue.requiresReview, false)
})

test('仅展示或参数提示变化时同步不弄脏文档，也不增加撤销步骤', () => {
  setActivePinia(createPinia())
  const local = useLocalStore()
  local.applyWorkspaceConfigs('workspace', { ...oldConfigs, propertyTypes: {} })
  const store = useFlowStore()
  const current = hydrated(oldConfigs)
  store.nodes = current.nodes
  store.edges = current.edges
  const initialPlan = planConfigSync(store.nodes, oldConfigs)
  store.applyConfigSync(initialPlan.nodes, oldConfigs)
  store.resetHistoryToCurrentState()
  const historyVersion = store.historyVersion

  const metadataOnly: BtConfigCollections = structuredClone(oldConfigs)
  metadataOnly.compositeCfgs[0].label = '顺序（展示更新）'
  metadataOnly.taskCfgs[0].label = '移动（展示更新）'
  metadataOnly.taskCfgs[0].description = '新的画布摘要'
  metadataOnly.taskCfgs[0].properties[0].label = '移动速度'
  metadataOnly.taskCfgs[0].properties[0].tooltip = '新的参数提示'
  const plan = planConfigSync(store.nodes, metadataOnly)
  assert.equal(plan.requiresReview, false)
  assert.equal(plan.summary.addedProperties, 0)
  assert.equal(plan.summary.issues, 0)

  store.applyConfigSync(plan.nodes, metadataOnly)
  assert.equal(store.nodes[0].data.label, '顺序（展示更新）')
  assert.equal(store.nodes[1].data.properties[0].label, '移动速度')
  assert.equal(store.hasUnsavedChanges, false)
  assert.equal(store.historyVersion, historyVersion + 1)
  assert.equal(store.canUndo, false)
})

test('配置同步后撤销和重做保留新配置，不恢复旧标签和旧参数结构', () => {
  setActivePinia(createPinia())
  const local = useLocalStore()
  local.applyWorkspaceConfigs('workspace', { ...oldConfigs, propertyTypes: {} })
  const store = useFlowStore()
  const current = hydrated(oldConfigs)
  store.nodes = current.nodes
  store.edges = current.edges
  store.applyConfigSync(planConfigSync(store.nodes, oldConfigs).nodes, oldConfigs)
  store.resetHistoryToCurrentState()

  const before = JSON.parse(JSON.stringify(store.nodes[1].data))
  store.nodes[1].data.title = '任务标题'
  const after = JSON.parse(JSON.stringify(store.nodes[1].data))
  store.recordHistoryPatch({
    undo: () => {
      const target = store.getNodeById('1')
      if (target) target.data = structuredClone(before)
    },
    redo: () => {
      const target = store.getNodeById('1')
      if (target) target.data = structuredClone(after)
    }
  })

  const next: BtConfigCollections = structuredClone(oldConfigs)
  next.taskCfgs[0] = {
    ...next.taskCfgs[0],
    label: '移动 v2',
    icon: 'new-move',
    description: '新说明',
    properties: [
      { name: 'speed', type: 'number', label: '速度', min: 0 },
      { name: 'limit', type: 'number', label: '上限' }
    ]
  }
  const plan = planConfigSync(store.nodes, next)
  assert.equal(plan.requiresReview, true)
  store.applyConfigSync(plan.nodes, next)
  assert.equal(store.nodes[1].data.title, '任务标题')
  assert.equal(store.nodes[1].data.label, '移动 v2')
  assert.deepEqual(
    store.nodes[1].data.properties.map((property) => [property.name, property.value]),
    [
      ['speed', 5],
      ['limit', null]
    ]
  )
  assert.equal(store.hasUnsavedChanges, true)

  store.undo()
  assert.equal(store.nodes[1].data.title, undefined)
  assert.equal(store.nodes[1].data.label, '移动 v2')
  assert.equal(store.nodes[1].data.icon, 'new-move')
  assert.deepEqual(
    store.nodes[1].data.properties.map((property) => property.name),
    ['speed', 'limit']
  )
  store.redo()
  assert.equal(store.nodes[1].data.title, '任务标题')
  assert.equal(store.nodes[1].data.label, '移动 v2')
  assert.equal(store.nodes[1].data.icon, 'new-move')
  assert.deepEqual(
    store.nodes[1].data.properties.map((property) => property.name),
    ['speed', 'limit']
  )
})
