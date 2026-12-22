import test from 'node:test'
import './configLoader.test'
import './propertyValidation.test'
import './legacyImport.test'
import './projectConfig.test'
import './ipc.test'
import './trace.test'
import './liveTrace.test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ref } from 'vue'
import type { VueFlowStore } from '@vue-flow/core'
import { useFlowStore } from '../src/renderer/src/stores/flowStore'
import { BtNodeType } from '../src/renderer/src/constants'
import type { NodeCfg } from '../src/renderer/src/models'
import { createPinia, setActivePinia } from 'pinia'
import { createHistoryManager } from '../src/renderer/src/utils/historyManager'
import {
  parseBtFile,
  hydrateBtFileData,
  stringifyBtFile
} from '../src/renderer/src/infrastructure/btFile'
import { validateTreeStructure } from '../src/renderer/src/domain/treeValidation'
import { createExportTree } from '../src/renderer/src/domain/treeExport'
import { saveCurrentBtFile } from '../src/renderer/src/utils/btActions'
import { atomicWriteFile } from '../src/main/atomicWrite'
import { installWindowCloseGuard, confirmWindowClose } from '../src/main/windowClose'

function tree() {
  return parseBtFile(
    JSON.stringify({
      version: 1,
      nodes: [
        { id: '0', type: 'composite', data: { name: 'sequence' } },
        { id: '1', type: 'task', data: { name: 'move', properties: [{ name: 'old', value: 42 }] } }
      ],
      edges: [{ source: '1', target: '0' }]
    })
  )
}

test('新增节点使用当前可视画板中心，随缩放、平移和画板尺寸变化，支持撤销重做', () => {
  setActivePinia(createPinia())
  const store = useFlowStore()
  const dimensions = ref({ width: 800, height: 600 })
  let viewport = { x: 100, y: -50, zoom: 2 }
  store.setVueFlow({
    dimensions,
    project: ({ x, y }: { x: number; y: number }) => ({
      x: (x - viewport.x) / viewport.zoom,
      y: (y - viewport.y) / viewport.zoom
    }),
    onConnect: () => {},
    onNodesChange: () => {}
  } as unknown as VueFlowStore)
  const config = { name: 'example', label: 'Example', properties: [] } as NodeCfg
  store.addRootNode(config)
  store.addNode(BtNodeType.task, config)
  assert.deepEqual(store.nodes[1].position, { x: 150, y: 175 })
  dimensions.value = { width: 1200, height: 400 }
  viewport = { x: -200, y: 100, zoom: 0.5 }
  store.addNode(BtNodeType.composite, config)
  assert.deepEqual(store.nodes[2].position, { x: 1600, y: 200 })
  store.undo()
  assert.equal(store.nodes.length, 2)
  store.redo()
  assert.deepEqual(store.nodes[2].position, { x: 1600, y: 200 })
})

test('撤销分支复用下标后仍然未保存，恢复内容后才变为已保存', () => {
  const state = ref({ value: 'A' })
  const history = createHistoryManager({
    takeSnapshot: () => structuredClone({ ...state.value }),
    applySnapshot: (snapshot) => {
      state.value = { ...snapshot }
    }
  })
  history.resetToCurrentState()
  state.value.value = 'B'
  history.commitChangeImmediately()
  history.markSaved()
  history.undo()
  state.value.value = 'C'
  history.commitChangeImmediately()
  assert.equal(history.hasUnsavedChanges.value, true)
  assert.equal(history.canRedo.value, false)
  state.value.value = 'B'
  assert.equal(history.hasUnsavedChanges.value, false)
})

test('防抖期间修改立即变脏，撤销先提交待处理编辑', () => {
  const state = ref(0)
  const history = createHistoryManager({
    takeSnapshot: () => state.value,
    applySnapshot: (value) => {
      state.value = value
    }
  })
  history.resetToCurrentState()
  state.value = 1
  history.commitChange()
  assert.equal(history.hasUnsavedChanges.value, true)
  history.undo()
  assert.equal(state.value, 0)
  history.redo()
  assert.equal(state.value, 1)
})

test('文件版本、节点 ID、根节点、连线、环和多父节点校验', () => {
  const valid = tree()
  assert.deepEqual(validateTreeStructure(valid.nodes, valid.edges), [])
  const invalid = [
    { ...valid, version: 2 },
    { ...valid, nodes: [...valid.nodes, valid.nodes[1]] },
    { ...valid, nodes: valid.nodes.slice(1), edges: [] },
    { ...valid, edges: [{ source: '9', target: '0' }] },
    { ...valid, edges: [...valid.edges, ...valid.edges] },
    { ...valid, edges: [{ source: '0', target: '1' }] },
    { ...valid, edges: [{ source: '1', target: '1' }] },
    { ...valid, nodes: [{ id: '0', type: 'unknown', data: { name: 'x' } }] }
  ]
  for (const file of invalid) assert.throws(() => parseBtFile(JSON.stringify(file)))
  assert.throws(() =>
    createExportTree({ ...valid, edges: [{ id: 'x', source: '0', target: '0' }] })
  )
  assert.equal(parseBtFile('\uFEFF' + stringifyBtFile(valid)).nodes.length, 2)
})

test('配置删字段或缺失时，原值往返不丢失并产生诊断', () => {
  const warnings: string[] = []
  const hydrated = hydrateBtFileData(
    tree(),
    {
      compositeCfgs: [],
      taskCfgs: [
        { name: 'move', label: 'Move', properties: [{ name: 'new', value: null }] } as any
      ],
      decoratorCfgs: [],
      serviceCfgs: []
    },
    warnings
  )
  const reopened = parseBtFile(stringifyBtFile(hydrated))
  assert.equal(reopened.nodes[1].data.properties.find((p) => p.name === 'old')?.value, 42)
  assert.equal(warnings.length, 2)
  assert.equal(hydrated.nodes[0].data.label, 'sequence')
})

function deferred() {
  let resolve!: (value: any) => void
  let reject!: (error: Error) => void
  const promise = new Promise<any>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

function saveFixture() {
  setActivePinia(createPinia())
  const current = tree()
  let saved: any
  const flow: any = {
    ...current,
    documentVersion: 1,
    exportTree() {
      return structuredClone({ version: 1, nodes: this.nodes, edges: this.edges })
    },
    arrangeLayout() {
      return true
    },
    markSaved(value: any) {
      saved = value
    }
  }
  const local: any = {
    btFilePath: 'test.bt',
    setBtFilePath() {
      return true
    },
    async setWorkSpace() {
      return true
    }
  }
  return { flow, local, getSaved: () => saved }
}

test('保存只标记写入的快照，连续保存串行执行', async () => {
  const { flow, local, getSaved } = saveFixture()
  const started = deferred()
  const firstWrite = deferred()
  const calls: string[] = []
  ;(globalThis as any).window = {
    api: {
      async saveBtFile(_path: string, content: string) {
        calls.push(content)
        if (calls.length === 1) {
          started.resolve(null)
          await firstWrite.promise
        }
        return { filePath: 'test.bt', workSpace: '.' }
      }
    }
  }
  const first = saveCurrentBtFile(flow, local)
  await started.promise
  flow.nodes[1].data.title = 'new edit'
  const second = saveCurrentBtFile(flow, local)
  assert.equal(calls.length, 1)
  firstWrite.resolve(null)
  await first
  assert.notEqual(getSaved().nodes[1].data.title, 'new edit')
  await second
  assert.equal(calls.length, 2)
  assert.equal(JSON.parse(calls[1]).nodes[1].data.title, 'new edit')
})

test('异步保存失败不回滚等待期间的新修改', async () => {
  const { flow, local, getSaved } = saveFixture()
  const started = deferred()
  const write = deferred()
  ;(globalThis as any).window = {
    api: {
      saveBtFile() {
        started.resolve(null)
        return write.promise
      }
    }
  }
  const saving = saveCurrentBtFile(flow, local)
  await started.promise
  flow.nodes[1].data.title = 'keep me'
  write.reject(new Error('disk error'))
  await assert.rejects(saving, /disk error/)
  assert.equal(flow.nodes[1].data.title, 'keep me')
  assert.equal(getSaved(), undefined)
})

test('导出失败仍记录已成功保存的 BT 快照', async () => {
  const { flow, local, getSaved } = saveFixture()
  ;(globalThis as any).window = {
    api: {
      async saveBtFile() {
        return { filePath: 'test.bt', workSpace: '.', exportError: 'export failed' }
      }
    }
  }
  const result = await saveCurrentBtFile(flow, local)
  assert.equal(result?.exportError, 'export failed')
  assert.ok(getSaved())
})

test('取消另存为不会标记保存，切换文档后旧请求不能改新文档状态', async () => {
  const { flow, local, getSaved } = saveFixture()
  local.btFilePath = ''
  ;(globalThis as any).window = {
    api: {
      async saveBtFileAs() {
        return null
      }
    }
  }
  assert.equal(await saveCurrentBtFile(flow, local), null)
  assert.equal(getSaved(), undefined)

  local.btFilePath = 'test.bt'
  const started = deferred()
  const write = deferred()
  ;(globalThis as any).window = {
    api: {
      saveBtFile() {
        started.resolve(null)
        return write.promise
      }
    }
  }
  const saving = saveCurrentBtFile(flow, local)
  await started.promise
  flow.documentVersion++
  write.resolve({ filePath: 'old.bt', workSpace: '.' })
  await saving
  assert.equal(getSaved(), undefined)
})

test('异步保存的旧快照不会覆盖当前编辑及其撤销历史', () => {
  const state = ref({ value: 'A' })
  const history = createHistoryManager({
    takeSnapshot: () => ({ ...state.value }),
    applySnapshot: (snapshot) => {
      state.value = { ...snapshot }
    }
  })
  history.resetToCurrentState()
  state.value.value = 'B'
  history.commitChangeImmediately()
  const written = { ...state.value }
  state.value.value = 'C'
  history.markSaved(written)
  assert.equal(history.hasUnsavedChanges.value, true)
  history.undo()
  assert.equal(state.value.value, 'B')
  assert.equal(history.hasUnsavedChanges.value, false)
})

test('原子替换成功以及替换失败时清理临时文件', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'bt-editor-test-'))
  try {
    const path = join(directory, 'tree.bt')
    await writeFile(path, 'old')
    await atomicWriteFile(path, 'new')
    assert.equal(await readFile(path, 'utf8'), 'new')
    const blocked = join(directory, 'blocked.bt')
    await mkdir(blocked)
    await writeFile(join(blocked, 'keep'), 'original')
    await assert.rejects(atomicWriteFile(blocked, 'invalid'))
    assert.equal(await readFile(join(blocked, 'keep'), 'utf8'), 'original')
    assert.deepEqual((await readdir(directory)).sort(), ['blocked.bt', 'tree.bt'])
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('所有原生关闭请求先询问，批准仅放行一次', () => {
  let handler: any
  let requests = 0
  let blocked = false
  const window: any = {
    on(_event: string, callback: any) {
      handler = callback
    },
    webContents: {
      send() {
        requests++
      }
    },
    close() {
      blocked = false
      handler({
        preventDefault() {
          blocked = true
        }
      })
    }
  }
  installWindowCloseGuard(window)
  window.close()
  assert.equal(blocked, true)
  assert.equal(requests, 1)
  confirmWindowClose(window)
  assert.equal(blocked, false)
  window.close()
  assert.equal(blocked, true)
})
import './configSync.test'
import './nodeDefinitions.test'
