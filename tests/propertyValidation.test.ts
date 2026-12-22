import test from 'node:test'
import assert from 'node:assert/strict'
import {
  getPropertyValidationError,
  validatePropertyRules
} from '../src/renderer/src/domain/propertyValidation'
import {
  getTreeSaveValidationDetails,
  validateTreeForSave
} from '../src/renderer/src/domain/treeExport'
import { parseBtFile } from '../src/renderer/src/infrastructure/btFile'
import type { CustomProperty } from '../src/shared/bt'

test('文本校验支持必填、长度、正则和自定义提示，不改写值', () => {
  const field: CustomProperty = {
    name: 'id',
    type: 'string',
    required: true,
    minlength: 2,
    maxlength: 4,
    pattern: '^[0-9]+$'
  }
  for (const value of [null, '', '  ']) {
    assert.equal(getPropertyValidationError({ ...field, value }), '不能为空')
    assert.equal(getPropertyValidationError({ ...field, required: false, value }), undefined)
  }
  assert.match(getPropertyValidationError({ ...field, value: '1' })!, /至少/)
  assert.match(getPropertyValidationError({ ...field, value: '12345' })!, /最多/)
  assert.match(getPropertyValidationError({ ...field, value: 'abc' })!, /格式/)
  const input = { ...field, value: '0012' }
  assert.equal(getPropertyValidationError(input), undefined)
  assert.equal(input.value, '0012')
  assert.equal(
    getPropertyValidationError({ ...field, value: '', validationMessage: '请填写 ID' }),
    '请填写 ID'
  )
  assert.equal(
    getPropertyValidationError({ name: 'count', type: 'number', required: true, value: 0 }),
    undefined
  )
  assert.equal(
    getPropertyValidationError({ name: 'flag', type: 'switch', required: true, value: false }),
    undefined
  )
  assert.equal(
    getPropertyValidationError({ name: 'text', type: 'string', pattern: '^a\\nb$', value: 'a\nb' }),
    undefined
  )
})

test('非法校验配置直接报错', () => {
  for (const rule of [
    { pattern: '[' },
    { pattern: 123 },
    { minlength: -1 },
    { maxlength: 1.5 },
    { minlength: 4, maxlength: 2 },
    { validationMessage: 123 }
  ]) {
    assert.throws(() => validatePropertyRules({ name: 'value', ...rule } as CustomProperty))
  }
})

test('保存校验覆盖组合、任务、装饰器和服务', () => {
  const tree = parseBtFile(
    JSON.stringify({
      version: 1,
      nodes: [
        { id: '0', type: 'composite', data: { name: 'sequence' } },
        { id: '1', type: 'task', data: { name: 'task' } }
      ],
      edges: [{ source: '1', target: '0' }]
    })
  )
  const invalid = () => [
    {
      name: 'id',
      type: 'string',
      value: 'abc',
      pattern: '^[0-9]+$',
      validationMessage: '请输入数字 ID'
    }
  ]
  tree.nodes[0].data.properties = invalid()
  tree.nodes[1].data.properties = invalid()
  tree.nodes[1].data.decorators = [{ name: 'check', index: 1, properties: invalid() }] as any
  tree.nodes[1].data.services = [{ name: 'service', index: 1, properties: invalid() }] as any
  const issues = validateTreeForSave(tree)
  assert.equal(issues.length, 4)
  assert.ok(issues.every((issue) => issue.includes('请输入数字 ID')))
  assert.ok(issues.some((issue) => issue.includes('装饰器')))
  assert.ok(issues.some((issue) => issue.includes('服务')))
  const details = getTreeSaveValidationDetails(tree)
  assert.equal(details.length, 4)
  assert.deepEqual(
    details.map((issue) => issue.nodeId),
    ['0', '1', '1', '1']
  )
})

test('保存阻塞详情能定位未连接节点和空组合节点', () => {
  const tree = parseBtFile(
    JSON.stringify({
      version: 1,
      nodes: [
        { id: '0', type: 'composite', data: { name: 'sequence', label: '根节点' } },
        { id: '1', type: 'composite', data: { name: 'sequence', label: '空分支' } },
        { id: '2', type: 'task', data: { name: 'task', label: '游离任务' } }
      ],
      edges: []
    })
  )
  const details = getTreeSaveValidationDetails(tree)
  assert.deepEqual(
    details.map((issue) => issue.nodeId),
    ['1', '2', '0', '1']
  )
  assert.ok(details.some((issue) => /空分支.*没有子节点/.test(issue.message)))
  assert.ok(details.some((issue) => /游离任务.*未连接到根节点/.test(issue.message)))
})
