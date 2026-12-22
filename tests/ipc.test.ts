import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile, rm, readdir, access } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { FileAccess } from '../src/main/fileAccess'
import {
  validateSavePayload,
  isTrustedRendererUrl,
  isAllowedExternalUrl
} from '../src/main/ipcValidation'
import { readBtFile, saveBtFile } from '../src/main/services/btFiles'
import { createRecentProjectsService } from '../src/main/services/recentProjects'
import setupIPC, { registerIpcWindow } from '../src/main/ipc'
import { mockState } from './electronMock'
import '../src/preload/index'
import type { DesktopApi } from '../src/shared/ipc'
import type { ExportTreeNode } from '../src/shared/bt'

const content = JSON.stringify({
  version: 1,
  nodes: [
    {
      id: '0',
      type: 'composite',
      data: { name: 'sequence', properties: [], decorators: [], services: [] }
    }
  ],
  edges: []
})

test('IPC 参数检查拒绝非 JSON、错误版本、无效导出对象和任意协议', () => {
  assert.doesNotThrow(() => validateSavePayload(content, undefined))
  for (const value of [null, 1, '{}', 'broken', content.replace('"version":1', '"version":2')]) {
    assert.throws(() => validateSavePayload(value, undefined))
  }
  assert.throws(() => validateSavePayload(content, 'script'))
  assert.equal(
    isTrustedRendererUrl('http://localhost:5173/#/editor', 'http://localhost:5173'),
    true
  )
  assert.equal(isTrustedRendererUrl('http://localhost:5173/other', 'http://localhost:5173'), false)
  assert.equal(isTrustedRendererUrl('https://evil.example/', 'http://localhost:5173'), false)
  assert.equal(isAllowedExternalUrl('file:///C:/Windows/system32/cmd.exe'), false)
  assert.equal(isAllowedExternalUrl('javascript:alert(1)'), false)
  assert.equal(isAllowedExternalUrl('https://example.com/'), true)
})

test('文件授权只允许选定文件和四种配置，不允许其他窗口或路径穿越', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'bt-access-test-'))
  try {
    await mkdir(join(directory, 'node_config'))
    await writeFile(join(directory, 'node_config', 'task.json'), '[]')
    const path = join(directory, 'tree.bt')
    const access = new FileAccess()
    await assert.rejects(access.requireFile(path), /未授权/)
    await access.grantFile(path)
    assert.equal(await access.requireFile(path), path)
    await assert.rejects(access.requireFile(join(directory, 'other.bt')), /未授权/)
    await assert.rejects(new FileAccess().requireFile(path), /未授权/)
    assert.equal(await readFile(await access.configPath(directory, 'task'), 'utf8'), '[]')
    await assert.rejects(access.configPath(directory, '../secret'), /无效/)
    await assert.rejects(access.configPath(tmpdir(), 'task'), /未授权/)
    await assert.rejects(access.grantFile(join(directory, 'export.js')), /仅支持/)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('真实 preload 方法经过 IPC 注册、来源校验和文件授权后才能读写', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'bt-ipc-test-'))
  try {
    mockState.root = directory
    assert.equal(mockState.handlers.size, 0)
    setupIPC()
    const count = mockState.handlers.size
    setupIPC()
    assert.equal(mockState.handlers.size, count)
    assert.equal(mockState.handlers.has('read-file'), false)
    assert.equal(mockState.handlers.has('write-file'), false)
    assert.equal(mockState.exposed.has('electron'), false)
    const api = mockState.exposed.get('api') as DesktopApi
    assert.equal('readFile' in api, false)
    const frame = { url: 'http://localhost:5173/#/home' }
    const sender: any = { mainFrame: frame }
    const window: any = { webContents: sender, isMaximized: () => true }
    sender.owner = window
    mockState.sender = sender
    await assert.rejects(api.isMaximized(), /非应用/)
    await assert.rejects(api.openTraceFile(), /非应用/)
    registerIpcWindow(window, 'http://localhost:5173/')
    assert.equal(await api.isMaximized(), true)
    const issues = ['节点 5（巡逻 <测试>） 缺少必填属性：idle', '节点 6 缺少必填属性：name']
    await api.showSaveValidationError(issues)
    assert.deepEqual(mockState.messageCalls.at(-1), {
      type: 'warning',
      title: '无法保存',
      message: '无法保存',
      detail: '请先处理以下问题：\n\n• ' + issues.join('\n• '),
      buttons: ['知道了'],
      defaultId: 0,
      cancelId: 0,
      noLink: true
    })
    await assert.rejects(api.showSaveValidationError([1] as never), /无效的保存校验信息/)
    const filePath = join(directory, 'tree.bt')
    await writeFile(filePath, content)
    await mkdir(join(directory, 'node_config'))
    await writeFile(join(directory, 'node_config', 'task.json'), '\uFEFF[]')
    await assert.rejects(api.saveBtFile(filePath, content), /未授权/)
    await assert.rejects(api.openBtFolder(filePath), /未授权/)
    await assert.rejects(api.openRecentBtFile(filePath), /最近打开/)
    mockState.openResult = { canceled: false, filePaths: [filePath] }
    assert.equal((await api.openBtFile())?.filePath, filePath)
    assert.equal(await api.openBtFolder(filePath), '')
    assert.equal(mockState.openedPaths.at(-1), directory)
    assert.equal(mockState.openCalls.at(-1).defaultPath, undefined)
    assert.equal(await api.readNodeConfig(directory, 'task'), '[]')
    assert.equal(await api.readNodeConfig(directory, 'property-types'), '{}')
    const registry = JSON.stringify({ 'op-select': { type: 'select', options: ["'=<'"] } })
    await writeFile(join(directory, 'node_config', 'property_types.json'), registry)
    assert.equal(await api.readNodeConfig(directory, 'property-types'), registry)
    assert.equal((await api.saveBtFile(filePath, content)).filePath, filePath)
    await api.addRecentBtProject(filePath)
    mockState.openResult = { canceled: true, filePaths: [] }
    assert.equal(await api.openBtFile(), null)
    assert.equal(await api.openTraceFile(), null)
    assert.equal(mockState.openCalls.at(-1).defaultPath, directory)
    await assert.rejects(
      api.connectLiveTrace({
        id: 'record-test',
        url: 'tcp://127.0.0.1:17702',
        token: '',
        sceneId: 1,
        lineId: 1,
        monId: '1',
        seconds: 30,
        recordToFile: true
      }),
      /已取消轨迹录制/
    )
    assert.deepEqual(mockState.openCalls.at(-1).properties, ['openDirectory', 'createDirectory'])
    assert.equal(await api.selectNewBtFile(), null)
    assert.equal(mockState.saveCalls.at(-1).defaultPath, directory)
    const explicitPath = join(directory, 'explicit.bt')
    assert.equal(await api.selectNewBtFile(explicitPath), null)
    assert.equal(mockState.saveCalls.at(-1).defaultPath, explicitPath)
    assert.equal((await api.openRecentBtFile(filePath)).content, content)
    assert.equal((await api.getRecentBtProjects()).length, 1)
    await api.removeRecentBtProject(filePath)
    assert.equal((await api.getRecentBtProjects()).length, 0)
    const missingConfigDir = join(directory, 'uninitialized-open')
    await mkdir(missingConfigDir)
    const existingFile = join(missingConfigDir, 'existing.bt')
    await writeFile(existingFile, content)
    mockState.openResult = { canceled: false, filePaths: [existingFile] }
    mockState.messageResponse = 1
    assert.equal(await api.openBtFile(), null)
    assert.deepEqual(await readdir(missingConfigDir), ['existing.bt'])
    assert.equal(await readFile(existingFile, 'utf8'), content)
    assert.equal(mockState.messageCalls.at(-1).cancelId, 1)
    mockState.messageResponse = 0
    assert.equal((await api.openBtFile())?.content, content)
    assert.equal((await readdir(join(missingConfigDir, 'node_config'))).length, 6)
    const promptCount = mockState.messageCalls.length
    await api.openBtFile()
    assert.equal(mockState.messageCalls.length, promptCount)

    await api.addRecentBtProject(existingFile)
    await rm(join(missingConfigDir, 'node_config'), { recursive: true })
    mockState.messageResponse = 1
    assert.equal(await api.openRecentBtFile(existingFile), null)
    assert.ok((await api.getRecentBtProjects()).some((item) => item.filePath === existingFile))
    assert.deepEqual(await readdir(missingConfigDir), ['existing.bt'])
    mockState.messageResponse = 0
    assert.equal((await api.openRecentBtFile(existingFile))?.content, content)
    await api.removeRecentBtProject(existingFile)

    const newDir = join(directory, 'new-project')
    await mkdir(newDir)
    const newFile = join(newDir, 'new.bt')
    mockState.saveResult = { canceled: false, filePath: newFile }
    mockState.messageResponse = 1
    assert.equal(await api.selectNewBtFile(), null)
    assert.deepEqual(await readdir(newDir), [])
    mockState.messageResponse = 0
    assert.deepEqual(await api.selectNewBtFile(), { filePath: newFile, workSpace: newDir })
    await assert.rejects(access(newFile), { code: 'ENOENT' })
    assert.equal((await readdir(join(newDir, 'node_config'))).length, 6)
    assert.equal((await api.saveBtFile(newFile, content)).filePath, newFile)

    const saveAsDir = join(directory, 'save-as-project')
    await mkdir(saveAsDir)
    const saveAsFile = join(saveAsDir, 'copy.bt')
    mockState.saveResult = { canceled: false, filePath: saveAsFile }
    mockState.messageResponse = 1
    assert.equal(await api.saveBtFileAs(content), null)
    assert.deepEqual(await readdir(saveAsDir), [])
    mockState.messageResponse = 0
    assert.equal((await api.saveBtFileAs(content))?.filePath, saveAsFile)
    assert.equal(await readFile(saveAsFile, 'utf8'), content)
    assert.equal((await readdir(join(saveAsDir, 'node_config'))).length, 6)
    await assert.rejects(api.saveBtFile(filePath, 'invalid'), /JSON/)
    assert.throws(
      () =>
        mockState.handlers.get('window-is-maximized')!({ sender, senderFrame: { url: frame.url } }),
      /非应用/
    )
    frame.url = 'https://evil.example/'
    await assert.rejects(api.isMaximized(), /非应用/)
    await assert.rejects(api.connectLiveTrace({} as never), /非应用/)
    await assert.rejects(api.disconnectLiveTrace(), /非应用/)
    await assert.rejects(api.acknowledgeLiveTrace('other-window', 1), /非应用/)
    frame.url = 'http://localhost:5173/#/editor'
    let eventArgs: unknown[] = []
    const cleanup = api.onBeforeClose((...args: unknown[]) => {
      eventArgs = args
    })
    mockState.rendererListeners.get('before-close-request')!({ sender: 'must not leak' })
    assert.deepEqual(eventArgs, [])
    cleanup()
    assert.equal(mockState.rendererListeners.size, 0)
    let liveEvent: unknown
    const stopLiveListener = api.onLiveTrace((event) => {
      liveEvent = event
    })
    const notification = { connectionId: 'test', type: 'closed', reason: 'test' }
    mockState.rendererListeners.get('live-trace')!({ sender: 'must not leak' }, notification)
    assert.deepEqual(liveEvent, notification)
    stopLiveListener()
    assert.equal(mockState.rendererListeners.size, 0)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('最近工程目录跨服务实例保留，并跳过失效目录', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'bt-recent-directory-'))
  try {
    const storagePath = join(directory, 'recent.json')
    const recent = createRecentProjectsService(storagePath)
    assert.equal(await recent.latestWorkspace(), undefined)
    await recent.add(join(directory, 'tree.bt'))
    const newerDirectory = join(directory, 'newer')
    await mkdir(newerDirectory)
    await recent.add(join(newerDirectory, 'new.bt'))
    const restored = createRecentProjectsService(storagePath)
    assert.equal(await restored.latestWorkspace(), newerDirectory)
    await rm(newerDirectory, { recursive: true })
    assert.equal(await restored.latestWorkspace(), directory)
    await restored.clear()
    assert.equal(await restored.latestWorkspace(), undefined)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('保存时自动执行导出脚本，脚本返回 false 时报告导出失败', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'bt-export-test-'))
  try {
    const filePath = join(directory, 'tree.bt')
    const scriptPath = join(directory, 'export.js')
    await writeFile(
      scriptPath,
      'exports.onTreeSave = ({fs, path}) => { fs.writeFileSync(path + ".exported", "ok") }'
    )
    const tree = {
      nodeId: 1,
      type: 'sequence',
      properties: [],
      decorators: [],
      services: []
    } as unknown as ExportTreeNode
    assert.equal((await saveBtFile(filePath, content, tree)).exportError, undefined)
    assert.equal(await readFile(filePath + '.exported', 'utf8'), 'ok')
    await writeFile(scriptPath, 'exports.onTreeSave = () => false')
    assert.match((await saveBtFile(filePath, content, tree)).exportError!, /false/)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('保存前检测文件版本，外部修改或删除时保留磁盘内容', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'bt-conflict-test-'))
  try {
    const filePath = join(directory, 'tree.bt')
    await writeFile(filePath, '{"version":1}')
    const opened = await readBtFile(filePath)
    await writeFile(filePath, '{"version":1,"external":true}')

    await assert.rejects(saveBtFile(filePath, content, undefined, opened.contentHash), /外部修改/)
    assert.equal(await readFile(filePath, 'utf8'), '{"version":1,"external":true}')

    await rm(filePath)
    await assert.rejects(saveBtFile(filePath, content, undefined, opened.contentHash), /外部修改/)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
