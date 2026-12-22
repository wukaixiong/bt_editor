import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, readdir, rm, cp, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { spawnSync } from 'node:child_process'
import { readBtFile, saveBtFile } from '../src/main/services/btFiles'
import {
  parseBtFile,
  hydrateBtFileData,
  stringifyBtFile
} from '../src/renderer/src/infrastructure/btFile'
import { createExportTree, validateTreeForSave } from '../src/renderer/src/domain/treeExport'
import { loadWorkspaceConfigs } from '../src/renderer/src/infrastructure/configLoader'

test('打开旧树只调用工程转换器；主动保存后才替换文件，新版不再转换', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'bt-import-'))
  try {
    const file = join(directory, 'tree.bt')
    const original = JSON.stringify({ type: 'sequence', nodeId: 5 })
    await writeFile(file, original)
    const before = await stat(file)
    await assert.rejects(readBtFile(file), /import.js/)
    const script = join(directory, 'import.js')
    await writeFile(
      script,
      `exports.onTreeLoad = async ({tree}) => ({
      version: 1, nodes: [{id: '0', type: 'composite', data: {
        name: tree.type, title: 'converted', forceAbortTag: 'all',
        properties: [], decorators: [], services: []
      }}], edges: []
    })`
    )
    const opened = await readBtFile(file)
    assert.equal(await readFile(file, 'utf8'), original)
    assert.equal((await stat(file)).mtimeMs, before.mtimeMs)
    assert.equal(opened.workSpace, directory)
    assert.equal(parseBtFile(opened.content).nodes[0].data.title, 'converted')
    await saveBtFile(file, opened.content, undefined)
    await writeFile(script, 'throw new Error("New format must not invoke import.js")')
    assert.equal((await readBtFile(file)).content, opened.content)
    assert.equal(parseBtFile((await readBtFile(file)).content).nodes[0].data.forceAbortTag, 'all')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('转换失败、无效返回或缺少钩子均不改写旧文件', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'bt-import-errors-'))
  try {
    const file = join(directory, 'tree.bt')
    const original = '{"type":"sequence","nodeId":1}'
    await writeFile(file, original)
    for (const script of [
      'exports.onTreeLoad = () => { throw new Error("mapping failed") }',
      'exports.onTreeLoad = () => null',
      'exports.onTreeLoad = () => undefined',
      'module.exports = {}'
    ]) {
      await writeFile(join(directory, 'import.js'), script)
      await assert.rejects(readBtFile(file))
      assert.equal(await readFile(file, 'utf8'), original)
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('强制打断标记经过编辑格式往返后仍参与节点和装饰器导出', () => {
  const data = parseBtFile(
    JSON.stringify({
      version: 1,
      nodes: [
        {
          id: '0',
          type: 'composite',
          data: {
            name: 'sequence',
            forceAbortTag: 'all',
            decorators: [{ name: '5', index: 1, forceAbortTag: '{self}' }]
          }
        }
      ],
      edges: []
    })
  )
  data.nodes[0].data.decorators[0].forceAbortTag = '{self,other}'
  const reopened = parseBtFile(stringifyBtFile(data))
  const exported = createExportTree(reopened)!
  assert.equal(exported.forceAbortTag, 'all')
  assert.equal(exported.decorators[0].forceAbortTag, '{self,other}')
})

// 显式提供外部工程路径才运行实际旧数据测试；所有保存只发生在临时目录。
const source = process.env.BT_LEGACY_SOURCE
const project = process.env.BT_LEGACY_PROJECT
test('旧工程全量 BT 转换、还原、保存往返及导出语义', { skip: !source || !project }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'bt-legacy-corpus-'))
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  try {
    await cp(join(project!, 'import.js'), join(directory, 'import.js'))
    await cp(join(project!, 'node_config'), join(directory, 'node_config'), { recursive: true })
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        api: {
          readNodeConfig: async (_workspace: string, kind: string) =>
            readFile(
              join(
                directory,
                'node_config',
                kind === 'property-types' ? 'property_types.json' : kind + '.json'
              ),
              'utf8'
            )
        }
      }
    })
    const configs = await loadWorkspaceConfigs(directory)
    const exporter = await readFile(join(project!, 'export.js'), 'utf8')
    const oldExporter = await readFile(join(source!, 'owl-bt.js'), 'utf8')
    const erlFiles: string[] = []
    const files = (await readdir(source!)).filter((file) => file.endsWith('.bt'))
    assert.ok(files.length > 0)
    for (const name of files) {
      const originalPath = join(source!, name)
      const original = await readFile(originalPath)
      const originalStat = await stat(originalPath)
      const originalTree = JSON.parse(original.toString('utf8').replace(/^\uFEFF/, ''))
      const file = join(directory, name)
      await writeFile(file, original)
      const opened = await readBtFile(file)
      assert.deepEqual(await readFile(file), original, name + ': opening must not write')
      const warnings: string[] = []
      const tree = hydrateBtFileData(parseBtFile(opened.content), configs, warnings)
      assert.deepEqual(warnings, [], name + ': configuration warnings')
      const issues = validateTreeForSave(tree)
      // 旧文件本来缺少的必填值必须保持缺失；不能为了让迁移通过而补造值。
      const missingItems: string[] = []
      function inspectOriginal(item: any, kind = 'node') {
        const lists =
          kind === 'decorators'
            ? configs.decoratorCfgs
            : kind === 'services'
              ? configs.serviceCfgs
              : item.type.startsWith('task_')
                ? configs.taskCfgs
                : configs.compositeCfgs
        const key = item.type.replace(/^(task|decorator|service)_/, '')
        function find(items: any[]): any {
          for (const entry of items) {
            if (entry.name === key) return entry
            const nested = find(entry.subItem || [])
            if (nested) return nested
          }
        }
        const config = find(lists)
        const missing = (config?.properties || []).filter((property: any) => {
          const value = (item.properties || []).find((p: any) => p.name === property.name)?.value
          return (
            property.required === true &&
            (value == null || (typeof value === 'string' && value.trim() === ''))
          )
        })
        if (missing.length)
          missingItems.push(
            item.type + '#' + item.nodeId + ': ' + missing.map((p: any) => p.name).join(', ')
          )
        for (const key of ['childNodes', 'decorators', 'services']) {
          for (const child of item[key] || [])
            inspectOriginal(child, key === 'childNodes' ? 'node' : key)
        }
      }
      inspectOriginal(originalTree)
      assert.equal(
        issues.length,
        missingItems.length,
        name + ': unexpected validation issue: ' + issues.join('; ')
      )
      assert.ok(
        issues.every((issue) => issue.includes('缺少必填属性')),
        name + ': unexpected validation type'
      )
      if (issues.length) t.diagnostic(name + ' 原有缺失：' + missingItems.join('; '))
      const flat: any[] = []
      function flatten(item: any) {
        flat.push(item)
        ;(item.childNodes || []).forEach(flatten)
      }
      flatten(originalTree)
      assert.equal(tree.nodes.length, flat.length)
      tree.nodes.forEach((node, index) => {
        assert.equal(node.data.title, flat[index].label ?? '')
        for (const key of ['decorators', 'services'] as const) {
          node.data[key].forEach((item, i) =>
            assert.equal(item.title, flat[index][key][i].label ?? '')
          )
        }
      })
      const exported = createExportTree(tree)!
      compareNode(originalTree, exported)
      const generated = captureExport(exporter, exported, file)
      assert.deepEqual(
        generated,
        captureExport(oldExporter, exported, file),
        name + ': Erlang output contract'
      )
      if (process.env.BT_VALIDATE_ERLANG === '1') {
        await writeFile(generated.path, generated.content, 'utf8')
        erlFiles.push(generated.path)
      }
      assert.match(generated.content, /get_node\(1\) ->/, name + ': missing node definitions')
      // 在临时目录实际保存；不安装 export.js，避免生成业务输出。
      await saveBtFile(file, stringifyBtFile(tree), undefined)
      const reopened = hydrateBtFileData(parseBtFile((await readBtFile(file)).content), configs)
      assert.deepEqual(
        validateTreeForSave(reopened),
        issues,
        name + ': missing values must remain missing'
      )
      assert.deepEqual(createExportTree(reopened), exported, name + ': round trip')
      assert.deepEqual(await readFile(originalPath), original, name + ': source changed')
      assert.equal((await stat(originalPath)).mtimeMs, originalStat.mtimeMs)
    }
    if (erlFiles.length) {
      const result = spawnSync('erlc', ['-o', directory, ...erlFiles], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 60000
      })
      assert.equal(result.error, undefined)
      assert.equal(result.status, 0, result.stdout + result.stderr)
      t.diagnostic('Erlang 编译通过：' + erlFiles.length + ' 个临时模块')
    }
  } finally {
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow)
    else Reflect.deleteProperty(globalThis, 'window')
    await rm(directory, { recursive: true, force: true })
  }
})

function captureExport(script: string, tree: unknown, path: string) {
  const sandbox = { module: { exports: {} as any } }
  runInNewContext(script, sandbox, { timeout: 1000 })
  let result: { path: string; content: string; encoding: string } | undefined
  assert.equal(
    sandbox.module.exports.onTreeSave({
      tree: structuredClone(tree),
      path,
      fs: {
        writeFileSync(path: string, content: string, encoding: string) {
          assert.equal(result, undefined, 'export should write one file')
          result = { path, content, encoding }
        }
      }
    }),
    true
  )
  assert.ok(result)
  return result
}

function compareProperties(old: any, converted: any) {
  for (const property of old.properties || []) {
    const actual = converted.properties.find((entry: any) => entry.name === property.name)
    assert.ok(actual, old.type + '.' + property.name)
    const expected =
      actual.type === 'number' && property.value !== null && property.value !== ''
        ? Number(property.value)
        : property.value
    assert.deepEqual(actual.value, expected, old.type + '.' + property.name)
  }
}

function compareNode(old: any, converted: any) {
  assert.equal(converted.nodeId, old.nodeId, old.type + ': exported priority')
  assert.equal(converted.type, old.type)
  assert.equal(converted.decoratorLoop, old.decoratorLoop ?? false)
  assert.equal(converted.cannotAbort, old.cannotAbort ?? false)
  assert.equal(converted.finishOnce, old.finishOnce ?? false)
  assert.equal(converted.forceResult, String(old.forceResult ?? '0'))
  assert.equal(converted.forceAbortTag, old.forceAbortTag ?? '')
  if (old.type.startsWith('task_')) compareProperties(old, converted)
  else assert.deepEqual(converted.properties, [])
  for (const kind of ['decorators', 'services']) {
    assert.equal(converted[kind].length, (old[kind] || []).length)
    for (const [index, item] of (old[kind] || []).entries()) {
      const actual = converted[kind][index]
      assert.equal(actual.nodeId, item.nodeId, item.type + ': exported priority')
      assert.equal(actual.type, item.type)
      assert.equal(actual.firstTickTime, item.firstTickTime ?? 0)
      assert.equal(actual.timeBetweenTicks, item.timeBetweenTicks ?? 0)
      assert.equal(actual.randomDeviation, item.randomDeviation ?? 0)
      if (kind === 'decorators') {
        assert.equal(actual.abortMode, String(item.abortMode ?? '0'))
        assert.equal(actual.inverseCheckCondition, item.inverseCheckCondition ?? false)
        assert.equal(actual.ignoreCheck, item.ignoreCheck ?? false)
        assert.equal(actual.forceAbortTag, item.forceAbortTag ?? '')
      }
      compareProperties(item, actual)
    }
  }
  assert.equal((converted.childNodes || []).length, (old.childNodes || []).length)
  for (const [index, child] of (old.childNodes || []).entries())
    compareNode(child, converted.childNodes[index])
}
