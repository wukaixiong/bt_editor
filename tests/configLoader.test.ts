import test from 'node:test'
import assert from 'node:assert/strict'
import { loadWorkspaceConfigs } from '../src/renderer/src/infrastructure/configLoader'
import { stringifyBtFile } from '../src/renderer/src/infrastructure/btFile'
import { validateConfigKind } from '../src/main/ipcValidation'

test('四类配置及子项支持共享参数类型，保存不包含控件元数据', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  let registry: unknown = {
    'op-select': { type: 'select', options: ["'=<'", "'in'"], label: '比较' }
  }
  let type = 'op-select'
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      api: {
        readNodeConfig: async (_workspace: string, kind: string) => {
          validateConfigKind(kind)
          return JSON.stringify(
            kind === 'property-types'
              ? registry
              : [
                  {
                    name: 'group',
                    label: '分类',
                    sub_item: [
                      {
                        name: 'node',
                        label: '节点',
                        help: '节点详细说明',
                        properties: [
                          {
                            name: 'op',
                            type,
                            label: '覆盖标题',
                            tooltip: '参数说明',
                            help: '参数示例'
                          }
                        ]
                      }
                    ]
                  }
                ]
          )
        }
      }
    }
  })
  try {
    const configs = await loadWorkspaceConfigs('test')
    for (const list of [
      configs.compositeCfgs,
      configs.taskCfgs,
      configs.decoratorCfgs,
      configs.serviceCfgs
    ]) {
      const property = list[0].subItem![0].properties![0]
      assert.equal(property.type, 'select')
      assert.equal(property.ref_type, 'op-select')
      assert.equal(property.label, '覆盖标题')
      assert.equal(list[0].subItem![0].help, '节点详细说明')
      assert.equal(property.tooltip, '参数说明')
      assert.equal(property.help, '参数示例')
      assert.deepEqual(property.options, ["'=<'", "'in'"])
    }
    const property = configs.taskCfgs[0].subItem![0].properties![0]
    registry = { 'op-select': { type: 'select', options: ["'=<'", "'in'"], value: "'in'" } }
    const defaults = await loadWorkspaceConfigs('test')
    assert.equal(defaults.taskCfgs[0].subItem![0].properties![0].value, "'in'")
    const saved = JSON.parse(
      stringifyBtFile({
        version: 1,
        edges: [],
        nodes: [
          {
            id: '0',
            type: 'task',
            position: { x: 0, y: 0 },
            data: { name: 'node', properties: [{ ...property, value: "'=<'" }] }
          }
        ]
      } as Parameters<typeof stringifyBtFile>[0])
    )
    assert.deepEqual(saved.nodes[0].data.properties, [{ name: 'op', value: "'=<'" }])
    const inputOptions = {
      inputType: 'textarea',
      autosize: { minRows: 2, maxRows: 6 },
      placeholder: '请输入内容',
      clearable: true,
      maxlength: 500,
      minlength: 1,
      showWordLimit: true,
      rows: 4,
      tooltip: '说明',
      pattern: '^[0-9]+$',
      validationMessage: '只能输入数字'
    }
    registry = { 'multiline-text': { type: 'string', ...inputOptions } }
    type = 'multiline-text'
    const textConfigs = await loadWorkspaceConfigs('test')
    for (const list of [
      textConfigs.compositeCfgs,
      textConfigs.taskCfgs,
      textConfigs.decoratorCfgs,
      textConfigs.serviceCfgs
    ]) {
      const input = list[0].subItem![0].properties![0]
      assert.equal(input.type, 'string')
      for (const [key, value] of Object.entries(inputOptions))
        assert.deepEqual(input[key], key === 'tooltip' ? '参数说明' : value)
      const serialized = JSON.parse(
        stringifyBtFile({
          version: 1,
          edges: [],
          nodes: [
            {
              id: '0',
              type: 'task',
              position: { x: 0, y: 0 },
              data: { name: 'node', properties: [{ ...input, value: 'first\nsecond' }] }
            }
          ]
        } as Parameters<typeof stringifyBtFile>[0])
      )
      assert.deepEqual(serialized.nodes[0].data.properties, [
        { name: 'op', value: 'first\nsecond' }
      ])
    }
    type = 'missing'
    await assert.rejects(loadWorkspaceConfigs('test'), /找不到参数类型/)
    type = 'toString'
    await assert.rejects(loadWorkspaceConfigs('test'), /找不到参数类型/)
    registry = { 'op-select': { type: 'invalid' } }
    await assert.rejects(loadWorkspaceConfigs('test'), /参数类型定义无效/)
    type = 'checked-text'
    registry = { 'checked-text': { type: 'string', pattern: '[' } }
    await assert.rejects(loadWorkspaceConfigs('test'), /参数 op 校验配置错误/)
    registry = { 'checked-text': { type: 'string', minlength: 5, maxlength: 2 } }
    await assert.rejects(loadWorkspaceConfigs('test'), /minlength 不能大于 maxlength/)
    registry = {}
    for (type of ['number', 'string', 'select', 'switch']) {
      const loaded = await loadWorkspaceConfigs('test')
      assert.equal(loaded.taskCfgs[0].subItem![0].properties![0].type, type)
    }
  } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else Reflect.deleteProperty(globalThis, 'window')
  }
})
