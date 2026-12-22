import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FileAccess } from '../src/main/fileAccess'
import { saveNodeDefinition, savePropertyType } from '../src/main/services/nodeDefinitions'
import {
  flattenDefinitions,
  findDefinitionParentGroup,
  updateDefinition,
  validateDefinitions,
  validatePropertyRegistry,
  type NodeDefinition,
  type PropertyRegistry
} from '../src/shared/nodeConfig'
import { renderDocumentMarkdown } from '../src/renderer/src/utils/documentMarkdown'
import { createExportTree } from '../src/renderer/src/domain/treeExport'
import { parseBtFile, stringifyBtFile } from '../src/renderer/src/infrastructure/btFile'
import {
  ICON_COMPOSITE,
  ICON_DECORATOR,
  ICON_PARALLEL,
  ICON_SELECTOR,
  ICON_SEQUENCE,
  ICON_SERVICE,
  ICON_TASK,
  resolveNodeIcon
} from '../src/renderer/src/constants/icons'

const registry: PropertyRegistry = { 'op-select': { type: 'select', options: ['=', '>'] } }
const leaf: NodeDefinition = {
  name: '1',
  label: '比较',
  help: '节点说明',
  customMetadata: { keep: true },
  properties: [{ name: 'op', type: 'op-select', tooltip: '运算符', help: '每个参数独立的详细说明' }]
}

test('共享类型支持新建、修改、删除，检查四类引用、并发和外部冲突', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'bt-types-'))
  try {
    await mkdir(join(workspace, 'node_config'))
    for (const kind of ['composite', 'task', 'decorator', 'service'])
      await writeFile(join(workspace, 'node_config', kind + '.json'), '[]')
    const access = new FileAccess()
    await assert.rejects(
      savePropertyType(access, workspace, null, 'limit', { type: 'number' }, '{}'),
      /未授权/
    )
    await access.grantFile(join(workspace, 'tree.bt'))
    let content = await savePropertyType(
      access,
      workspace,
      null,
      'limit',
      { type: 'number', min: 0, value: 1 },
      '{}'
    )
    const configPath = join(workspace, 'node_config', 'composite.json')
    await writeFile(
      configPath,
      JSON.stringify([
        {
          name: 'group',
          label: '组',
          sub_item: [
            { name: 'sequence', label: '顺序', properties: [{ name: 'count', type: 'limit' }] }
          ]
        }
      ])
    )
    await assert.rejects(
      savePropertyType(access, workspace, 'limit', 'limit', null, content),
      /引用/
    )
    await assert.rejects(
      savePropertyType(access, workspace, 'limit', 'limit', { type: 'string' }, content),
      /引用/
    )
    await assert.rejects(
      savePropertyType(access, workspace, 'limit', 'renamed', { type: 'number' }, content),
      /改名/
    )
    const attempts = await Promise.allSettled([
      savePropertyType(access, workspace, 'limit', 'limit', { type: 'number', min: 1 }, content),
      savePropertyType(access, workspace, 'limit', 'limit', { type: 'number', min: 2 }, content)
    ])
    assert.equal(attempts.filter((r) => r.status === 'fulfilled').length, 1)
    const path = join(workspace, 'node_config', 'property_types.json')
    content = await readFile(path, 'utf8')
    await writeFile(path, content + '\n')
    await assert.rejects(
      savePropertyType(access, workspace, 'limit', 'limit', { type: 'number' }, content),
      /修改/
    )
    await writeFile(configPath, '[]')
    content = await savePropertyType(access, workspace, 'limit', 'limit', null, content + '\n')
    assert.deepEqual(JSON.parse(content), {})
    for (const value of [
      { number: { type: 'number' } },
      { x: { type: 'missing' } },
      { x: { type: 'number', value: 'a' } },
      { x: { type: 'select', options: ['a'], value: 'b' } }
    ])
      assert.throws(() => validatePropertyRegistry(value))
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
})

test('节点定义保留分组和未知字段，禁止改标识、删参数、重复和无效类型', () => {
  const original = [{ name: 'group', label: '分组', sub_item: [leaf] }]
  const draft = structuredClone(leaf)
  draft.properties![0].tooltip = '新的参数说明'
  const updated = updateDefinition(original, '1', draft)
  validateDefinitions(updated, registry)
  assert.equal(updated[0].sub_item![0].properties![0].type, 'op-select')
  assert.deepEqual(updated[0].sub_item![0].customMetadata, { keep: true })
  assert.equal(original[0].sub_item[0].properties![0].tooltip, '运算符')
  assert.throws(() => updateDefinition(original, '1', { ...draft, name: '2' }), /标识/)
  assert.throws(() => updateDefinition(original, '1', { ...draft, properties: [] }), /不能删除/)
  assert.throws(
    () => validateDefinitions(updateDefinition(original, null, draft), registry),
    /重复/
  )
  for (const property of [
    { name: 'x', type: 'missing' },
    { name: 'x', type: 'toString' },
    { name: 'x', type: 'string', pattern: '[' },
    { name: 'x', type: 'number', min: 9, max: 1 },
    { name: 'x', type: 'select', options: [false] }
  ]) {
    assert.throws(() => validateDefinitions([{ ...leaf, properties: [property] }], registry))
  }
  const newDefinition = { ...draft, name: '2' }
  const added = updateDefinition(original, null, newDefinition)
  validateDefinitions(added, registry)
  assert.equal(flattenDefinitions(added).length, 2)
  const withoutHelp = structuredClone(draft)
  delete withoutHelp.help
  assert.equal(flattenDefinitions(updateDefinition(original, '1', withoutHelp))[0].help, undefined)
})

test('内置节点图标统一映射，自定义图标和旧配置图标保持兼容', () => {
  assert.equal(resolveNodeIcon('composite', 'selector'), ICON_SELECTOR)
  assert.equal(resolveNodeIcon('composite', 'sequence'), ICON_SEQUENCE)
  assert.equal(resolveNodeIcon('composite', 'simple_parallel', 'random'), ICON_PARALLEL)
  assert.equal(resolveNodeIcon('composite', 'sequence', 'list-ol'), ICON_SEQUENCE)
  assert.equal(resolveNodeIcon('composite', 'simple_parallel'), ICON_PARALLEL)
  assert.equal(resolveNodeIcon('composite', 'my_composite'), ICON_COMPOSITE)
  assert.equal(resolveNodeIcon('task', 'my_task'), ICON_TASK)
  assert.equal(resolveNodeIcon('decorator', 'my_decorator'), ICON_DECORATOR)
  assert.equal(resolveNodeIcon('service', 'my_service'), ICON_SERVICE)
  assert.equal(resolveNodeIcon('task', 'my_task', 'star'), 'star')
})

test('文档配置支持新增嵌套分组、空分组及调整节点所属分组', () => {
  const original: NodeDefinition[] = [
    { name: 'group-a', label: '分组 A', icon: 'folder', sub_item: [leaf] },
    { name: 'group-empty', label: '空分组', icon: 'folder', sub_item: [] }
  ]
  const nested = updateDefinition(
    original,
    null,
    { name: 'group-b', label: '分组 B', icon: 'folder', sub_item: [] },
    'group-a'
  )
  assert.equal(nested[0].sub_item?.[1].name, 'group-b')
  assert.deepEqual(nested[1].sub_item, [])
  assert.deepEqual(findDefinitionParentGroup(nested, '1'), 'group-a')

  const moved = updateDefinition(nested, leaf.name, { ...leaf }, 'group-b')
  assert.deepEqual(nested[0].sub_item?.[0].name, leaf.name)
  assert.equal(moved[0].sub_item?.length, 1)
  assert.equal(moved[0].sub_item?.[0].sub_item?.[0].name, leaf.name)
  assert.equal(findDefinitionParentGroup(moved, leaf.name), 'group-b')
  assert.equal(flattenDefinitions(moved).length, 1)
  validateDefinitions(moved, registry)
})

test('组合节点配置可通过文档服务保存', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'bt-doc-composite-'))
  try {
    await mkdir(join(workspace, 'node_config'))
    const path = join(workspace, 'node_config', 'composite.json')
    const originalItems: NodeDefinition[] = [
      {
        name: 'flow',
        label: '流程分组',
        sub_item: [{ name: 'sequence', label: '顺序', icon: 'list', properties: [] }]
      }
    ]
    const original = JSON.stringify(originalItems)
    await writeFile(path, original)
    await writeFile(join(workspace, 'node_config', 'property_types.json'), '{}')
    const access = new FileAccess()
    await access.grantFile(join(workspace, 'tree.bt'))
    const draft = structuredClone(originalItems[0].sub_item![0])
    draft.label = '顺序执行'
    draft.help = '按子节点顺序依次执行。'
    const saved = await saveNodeDefinition(
      access,
      workspace,
      'composite',
      'sequence',
      draft,
      original,
      'flow'
    )
    const parsed = JSON.parse(saved)
    assert.equal(parsed[0].sub_item[0].name, 'sequence')
    assert.equal(parsed[0].sub_item[0].label, '顺序执行')
    assert.equal(parsed[0].sub_item[0].help, '按子节点顺序依次执行。')
    assert.equal(await readFile(path, 'utf8'), saved)
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
})

test('文档配置写入受授权、分类、快照与并发检查约束，不修改 BT 文件', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'bt-doc-config-'))
  try {
    await mkdir(join(workspace, 'node_config'))
    const path = join(workspace, 'node_config', 'decorator.json')
    const original = JSON.stringify([leaf])
    await writeFile(path, original)
    await writeFile(
      join(workspace, 'node_config', 'property_types.json'),
      '\uFEFF' + JSON.stringify(registry)
    )
    const btFile = join(workspace, 'unchanged.bt')
    await writeFile(btFile, 'untouched')
    const access = new FileAccess()
    const draft = structuredClone(leaf)
    draft.help = '更新后的文档'
    await assert.rejects(
      saveNodeDefinition(access, workspace, 'decorator', '1', draft, original),
      /未授权/
    )
    await access.grantFile(btFile)
    await assert.rejects(
      saveNodeDefinition(access, workspace, '../outside', '1', draft, original),
      /只允许/
    )
    await assert.rejects(
      saveNodeDefinition(access, workspace, 'property-types', '1', draft, original),
      /只允许/
    )
    await assert.rejects(
      saveNodeDefinition(
        access,
        workspace,
        'decorator',
        '1',
        { ...draft, properties: [] },
        original
      ),
      /不能删除/
    )
    assert.equal(await readFile(path, 'utf8'), original)
    const attempts = await Promise.allSettled([
      saveNodeDefinition(access, workspace, 'decorator', '1', draft, original),
      saveNodeDefinition(
        access,
        workspace,
        'decorator',
        '1',
        { ...draft, help: '竞争写入' },
        original
      )
    ])
    assert.equal(attempts.filter((result) => result.status === 'fulfilled').length, 1)
    assert.equal(attempts.filter((result) => result.status === 'rejected').length, 1)
    const saved = await readFile(path, 'utf8')
    assert.notEqual(saved, original)
    assert.deepEqual(JSON.parse(saved)[0].customMetadata, leaf.customMetadata)
    await assert.rejects(
      saveNodeDefinition(access, workspace, 'decorator', '1', draft, original),
      /修改/
    )
    assert.equal(await readFile(btFile, 'utf8'), 'untouched')
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
})

test('Markdown 支持参数表和代码，不执行 HTML、不加载图片或外部链接', () => {
  const html = renderDocumentMarkdown(
    '| 参数 | 含义 |\n| --- | --- |\n| arg1 | 列表 |\n\n```erlang\n[{1,2}]\n```\n\n<script>alert(1)</script>\n\n![图](https://example.com/x.png)\n\n[链接](javascript:alert(1))'
  )
  assert.match(html, /<table>/)
  assert.match(html, /<code class="language-erlang">/)
  assert.doesNotMatch(html, /<script|<img|<a /)
  assert.match(html, /&lt;script&gt;/)
})

test('节点及每个参数的说明不进入 BT 或导出脚本数据', () => {
  const data = parseBtFile(
    JSON.stringify({
      version: 1,
      edges: [],
      nodes: [
        {
          id: '0',
          type: 'composite',
          data: {
            name: 'sequence',
            help: '节点文档',
            properties: [
              { name: 'value', value: 0, type: 'number', tooltip: '参数文档', help: '参数示例' }
            ],
            decorators: [
              {
                name: '1',
                help: '装饰器文档',
                properties: [{ name: 'op', value: '=', tooltip: '比较说明', help: '比较示例' }]
              }
            ]
          }
        }
      ]
    })
  )
  const saved = stringifyBtFile(data)
  assert.doesNotMatch(saved, /help|tooltip|文档|示例/)
  const tree = createExportTree(data)!
  assert.equal(tree.properties[0].value, 0)
  assert.equal(tree.properties[0].type, 'number')
  assert.doesNotMatch(JSON.stringify(tree), /help|tooltip|文档|示例/)
})
