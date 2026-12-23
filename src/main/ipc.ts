import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron'
import { promises as fs } from 'node:fs'
import { dirname, join } from 'node:path'
import type {
  DocumentationContext,
  InvokeChannel,
  IpcArgs,
  IpcResult,
  LiveTraceSettingsContext,
  NativeMenuState,
  SendChannel
} from '../shared/ipc'
import { cancelWindowClose, confirmWindowClose, installWindowCloseGuard } from './windowClose'
import { FileAccess } from './fileAccess'
import {
  isTrustedRendererUrl,
  pathKey,
  validateBtPath,
  validatePath,
  validateSavePayload
} from './ipcValidation'
import { createRecentProjectsService } from './services/recentProjects'
import { readBtFile, saveBtFile } from './services/btFiles'
import { ensureProjectConfig } from './services/projectConfig'
import { saveNodeDefinition, savePropertyType } from './services/nodeDefinitions'
import { readTraceFile, saveTraceFile } from './services/traceFiles'
import { LiveTraceClient } from './services/liveTrace'
import { LiveTraceArchive } from './services/liveTraceArchive'
import {
  checkForUpdates,
  downloadUpdate,
  getUpdateStatus,
  installUpdate
} from './services/autoUpdate'
import {
  isLiveTraceTargetDraft,
  validateLiveTraceOptions,
  type LiveTraceOptions,
  type LiveTraceTargetDraft
} from '../shared/liveTrace'

async function prepareProject(window: BrowserWindow, filePath: string) {
  const workSpace = dirname(filePath)
  return ensureProjectConfig(
    workSpace,
    join(app.getAppPath(), 'resources', 'node_config'),
    async () => {
      const result = await dialog.showMessageBox(window, {
        type: 'question',
        title: '创建工程配置',
        message: '当前目录缺少 node_config，不是有效的行为树工程目录。是否创建工程配置？',
        detail:
          workSpace +
          '\n\n将创建默认节点配置和示例。示例不能替代原工程的业务配置，不会修改 BT 文件。',
        buttons: ['创建工程配置', '取消'],
        defaultId: 1,
        cancelId: 1,
        noLink: true
      })
      return result.response === 0
    }
  )
}

interface DocumentationWindow {
  owner: BrowserWindow
  context: DocumentationContext
  ready?: boolean
}

interface LiveTraceSettingsWindow {
  context: LiveTraceSettingsContext
  updateTarget(target: LiveTraceTargetDraft): void
  submit(options: LiveTraceOptions): void
}

interface WindowRegistration {
  entryUrl: string
  access: FileAccess
  documentation?: DocumentationWindow
  liveTraceSettings?: LiveTraceSettingsWindow
}

interface DesktopHandlers {
  openDocumentation?(
    window: BrowserWindow,
    context: DocumentationContext,
    access: FileAccess
  ): Promise<void>
  closeDocumentation?(window: BrowserWindow): Promise<boolean>
  openLiveTraceSettings?(window: BrowserWindow, error: string): Promise<LiveTraceOptions | null>
  cancelLiveTraceSettings?(window: BrowserWindow): void
  updateMenu?(window: BrowserWindow, state: NativeMenuState): void
}

const windows = new WeakMap<BrowserWindow, WindowRegistration>()
const documentationInvokes = new Set<InvokeChannel>([
  'window-is-maximized',
  'get-documentation-context',
  'confirm-discard-documentation',
  'read-node-config',
  'save-node-definition',
  'save-property-type'
])
const liveTraceSettingsInvokes = new Set<InvokeChannel>([
  'window-is-maximized',
  'get-live-trace-settings',
  'update-live-trace-target',
  'submit-live-trace-settings'
])
let registered = false
const liveClients = new WeakMap<BrowserWindow, LiveTraceClient>()
const liveRequests = new WeakMap<BrowserWindow, number>()

function liveClient(window: BrowserWindow) {
  let client = liveClients.get(window)
  if (!client) {
    client = new LiveTraceClient((event) => {
      if (!window.isDestroyed() && !window.webContents.isDestroyed())
        window.webContents.send('live-trace', event)
    })
    liveClients.set(window, client)
    const close = () => client!.disconnect()
    window.once('closed', close)
    window.webContents.on('render-process-gone', close)
    window.webContents.on('did-start-navigation', (_event, _url, isInPlace, isMainFrame) => {
      if (isMainFrame && !isInPlace) close()
    })
  }
  return client
}

export function registerIpcWindow(
  window: BrowserWindow,
  entryUrl: string,
  access = new FileAccess(),
  documentation?: DocumentationWindow
) {
  windows.set(window, { entryUrl, access, documentation })
}

export function registerLiveTraceSettingsWindow(
  window: BrowserWindow,
  entryUrl: string,
  liveTraceSettings: LiveTraceSettingsWindow
) {
  windows.set(window, { entryUrl, access: new FileAccess(), liveTraceSettings })
}

function requireWindow(event: IpcMainInvokeEvent | IpcMainEvent) {
  const window = BrowserWindow.fromWebContents(event.sender)
  const registration = window && windows.get(window)
  if (
    !registration ||
    event.senderFrame !== event.sender.mainFrame ||
    !isTrustedRendererUrl(event.senderFrame.url, registration.entryUrl)
  ) {
    throw new Error('拒绝来自非应用主页面的 IPC 请求')
  }
  return { window, ...registration }
}

function handle<K extends InvokeChannel>(
  channel: K,
  handler: (
    context: ReturnType<typeof requireWindow>,
    ...args: IpcArgs<K>
  ) => IpcResult<K> | Promise<IpcResult<K>>
) {
  ipcMain.handle(channel, (event, ...args: unknown[]) => {
    const context = requireWindow(event)
    if (context.documentation && !documentationInvokes.has(channel)) {
      throw new Error('文档窗口只允许访问工程节点配置')
    }
    if (context.liveTraceSettings && !liveTraceSettingsInvokes.has(channel)) {
      throw new Error('实时轨迹窗口只允许访问连接设置')
    }
    return handler(context, ...(args as IpcArgs<K>))
  })
}

function on(channel: SendChannel, handler: (window: BrowserWindow) => void) {
  ipcMain.on(channel, (event) => {
    try {
      const context = requireWindow(event)
      if (
        context.liveTraceSettings &&
        !['window-close', 'window-minimize', 'window-maximize'].includes(channel)
      )
        return
      handler(context.window)
    } catch (error) {
      console.warn(`[IPC:${channel}]`, error)
    }
  })
}

export default function setupIPC(desktop: DesktopHandlers = {}) {
  if (registered) return
  registered = true
  handle('get-app-version', () => app.getVersion())
  handle('get-update-status', () => getUpdateStatus())
  handle('check-for-updates', async () => {
    await checkForUpdates()
  })
  handle('download-update', async () => {
    await downloadUpdate()
  })
  handle('install-update', ({ window }) => {
    installUpdate(window)
  })
  handle('open-documentation', async ({ window, access }, request) => {
    if (
      !request ||
      !['composite', 'task', 'decorator', 'service', 'property-types'].includes(request.kind) ||
      typeof request.name !== 'string' ||
      request.name.length > 1024
    ) {
      throw new Error('无效的文档定位请求')
    }
    const workspace = validatePath(request.workspace)
    const scoped = await access.forDocumentation(workspace)
    await desktop.openDocumentation?.(
      window,
      { workspace, kind: request.kind, name: request.name },
      scoped
    )
  })
  handle('get-documentation-context', ({ documentation, window }) => {
    if (!documentation) throw new Error('当前窗口没有文档授权')
    // The renderer subscribes to the close protocol before requesting its context.
    if (!documentation.ready) {
      installWindowCloseGuard(window)
      documentation.ready = true
    }
    return documentation.context
  })
  handle('close-documentation', ({ window }) => desktop.closeDocumentation?.(window) ?? true)
  handle('open-bt-folder', async ({ access }, filePath) => {
    const authorizedPath = await access.requireFile(filePath)
    return shell.openPath(dirname(authorizedPath))
  })
  handle('confirm-save-before-close', async ({ window }) => {
    const { response } = await dialog.showMessageBox(window, {
      type: 'warning',
      title: '未保存的修改',
      message: '是否保存当前行为树的修改？选择“不保存”将丢失未保存的修改。',
      buttons: ['保存', '不保存', '取消'],
      defaultId: 0,
      cancelId: 2,
      noLink: true
    })
    return response === 0 ? 'save' : response === 1 ? 'discard' : 'cancel'
  })
  handle('show-save-validation-error', async ({ window }, issues) => {
    if (
      !Array.isArray(issues) ||
      !issues.length ||
      !issues.every((issue) => typeof issue === 'string')
    )
      throw new Error('无效的保存校验信息')
    await dialog.showMessageBox(window, {
      type: 'warning',
      title: '无法保存',
      message: '无法保存',
      detail: '请先处理以下问题：\n\n' + issues.map((issue) => '• ' + issue).join('\n'),
      buttons: ['知道了'],
      defaultId: 0,
      cancelId: 0,
      noLink: true
    })
  })
  handle('confirm-discard-documentation', async ({ window, documentation }, kind) => {
    if (!documentation || (kind !== 'definition' && kind !== 'property-types')) {
      throw new Error('无效的文档关闭请求')
    }
    const name = kind === 'definition' ? '节点配置' : '参数类型'
    const { response } = await dialog.showMessageBox(window, {
      type: 'warning',
      title: `未保存的${name}`,
      message: `${name}有未保存的修改，是否放弃？`,
      buttons: ['继续编辑', '放弃修改'],
      defaultId: 0,
      cancelId: 0,
      noLink: true
    })
    return response === 1
  })
  handle('set-native-menu-state', ({ window }, state) => desktop.updateMenu?.(window, state))
  handle('open-live-trace-settings', ({ window }, error) => {
    if (typeof error !== 'string' || error.length > 4096) throw new Error('无效的连接错误信息')
    return desktop.openLiveTraceSettings?.(window, error) ?? null
  })
  handle('cancel-live-trace-settings', ({ window }) => desktop.cancelLiveTraceSettings?.(window))
  handle('get-live-trace-settings', ({ liveTraceSettings }) => {
    if (!liveTraceSettings) throw new Error('当前窗口没有实时轨迹设置')
    return liveTraceSettings.context
  })
  handle('update-live-trace-target', ({ liveTraceSettings }, target) => {
    if (!liveTraceSettings) throw new Error('当前窗口没有实时轨迹设置')
    if (!isLiveTraceTargetDraft(target)) throw new Error('无效的采集目标')
    const { sceneId, lineId, monId, seconds, recordToFile } = target
    liveTraceSettings.updateTarget({ sceneId, lineId, monId, seconds, recordToFile })
  })
  handle('submit-live-trace-settings', ({ liveTraceSettings }, input) => {
    if (!liveTraceSettings) throw new Error('当前窗口没有实时轨迹设置')
    liveTraceSettings.submit(validateLiveTraceOptions(input))
  })
  handle('connect-live-trace', async ({ window }, input) => {
    const options = validateLiveTraceOptions(input)
    const request = (liveRequests.get(window) ?? 0) + 1
    liveRequests.set(window, request)
    let archive: LiveTraceArchive | undefined
    if (options.recordToFile) {
      const result = await dialog.showOpenDialog(window, {
        title: '选择轨迹录制目录',
        properties: ['openDirectory', 'createDirectory']
      })
      if (result.canceled || !result.filePaths[0]) throw new Error('已取消轨迹录制')
      if (window.isDestroyed() || liveRequests.get(window) !== request) return
      archive = await LiveTraceArchive.create(result.filePaths[0])
    }
    if (window.isDestroyed() || liveRequests.get(window) !== request) {
      await archive?.finish('connection_cancelled', false)
      return
    }
    try {
      liveClient(window).connect(options, archive)
    } catch (error) {
      await archive?.finish('connection_failed', false)
      throw error
    }
  })
  handle('disconnect-live-trace', ({ window }) => {
    liveRequests.set(window, (liveRequests.get(window) ?? 0) + 1)
    liveClients.get(window)?.disconnect()
  })
  handle('ack-live-trace', ({ window }, id, batch) =>
    liveClients.get(window)?.acknowledge(id, batch)
  )
  const recent = createRecentProjectsService(
    join(app.getPath('userData'), 'recent-bt-projects.json')
  )

  handle('read-node-config', async ({ access }, workSpace, kind) => {
    try {
      const path = await access.configPath(workSpace, kind)
      return (await fs.readFile(path, 'utf8')).replace(/^\uFEFF/, '')
    } catch (error) {
      // 类型注册表是可选配置；其他读取错误不能静默忽略。
      if (kind === 'property-types' && (error as NodeJS.ErrnoException).code === 'ENOENT') {
        return '{}'
      }
      throw error
    }
  })

  handle('open-bt-file', async ({ window, access }) => {
    const result = await dialog.showOpenDialog(window, {
      title: '打开行为树',
      defaultPath: await recent.latestWorkspace(),
      properties: ['openFile'],
      filters: [{ name: 'Behavior Tree', extensions: ['bt', 'json'] }]
    })
    if (result.canceled || !result.filePaths[0]) return null
    const filePath = await access.grantFile(result.filePaths[0])
    await fs.access(filePath)
    if (!(await prepareProject(window, filePath))) return null
    return readBtFile(await access.requireFile(filePath))
  })

  handle('open-trace-file', async ({ window }) => {
    const result = await dialog.showOpenDialog(window, {
      title: '打开轨迹',
      defaultPath: await recent.latestWorkspace(),
      properties: ['openFile'],
      filters: [{ name: 'Behavior Tree Trace', extensions: ['jsonl'] }]
    })
    if (result.canceled || !result.filePaths[0]) return null
    return readTraceFile(result.filePaths[0])
  })

  handle('save-trace-file', async ({ window }, recording) => {
    const workspace = await recent.latestWorkspace()
    const result = await dialog.showSaveDialog(window, {
      title: '保存轨迹',
      defaultPath: workspace ? join(workspace, 'trace.jsonl') : undefined,
      filters: [{ name: 'Behavior Tree Trace', extensions: ['jsonl'] }]
    })
    if (result.canceled || !result.filePath) return null
    return saveTraceFile(validatePath(result.filePath), recording)
  })

  handle(
    'save-node-definition',
    async (
      { access, documentation },
      workspace,
      kind,
      originalName,
      definition,
      expectedContent,
      parentName
    ) => {
      const result = await saveNodeDefinition(
        access,
        workspace,
        kind,
        originalName,
        definition,
        expectedContent,
        parentName
      )
      notifyConfigUpdate(documentation)
      return result
    }
  )
  handle(
    'save-property-type',
    async (
      { access, documentation },
      workspace,
      originalName,
      name,
      definition,
      expectedContent
    ) => {
      const result = await savePropertyType(
        access,
        workspace,
        originalName,
        name,
        definition,
        expectedContent
      )
      notifyConfigUpdate(documentation)
      return result
    }
  )

  handle('open-recent-bt-file', async ({ window, access }, value) => {
    const filePath = validateBtPath(value)
    if (!(await recent.list()).some((item) => pathKey(item.filePath) === pathKey(filePath))) {
      throw new Error('文件不在最近打开记录中，请通过文件对话框选择')
    }
    try {
      await access.grantFile(filePath)
      await fs.access(filePath)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') await recent.remove(filePath)
      throw error
    }
    if (!(await prepareProject(window, filePath))) return null
    return readBtFile(await access.requireFile(filePath))
  })

  handle('save-bt-file', async ({ access }, value, content, tree, expectedHash) => {
    validateSavePayload(content, tree)
    if (expectedHash !== undefined && !/^[a-f0-9]{64}$/.test(expectedHash)) {
      throw new Error('无效的行为树文件版本标识')
    }
    const path = await access.requireFile(value)
    return saveBtFile(path, content, tree, expectedHash)
  })

  handle(
    'save-bt-file-as',
    async ({ window, access }, content, tree, defaultPath, expectedPath, expectedHash) => {
      validateSavePayload(content, tree)
      if (expectedHash !== undefined && !/^[a-f0-9]{64}$/.test(expectedHash)) {
        throw new Error('无效的行为树文件版本标识')
      }
      const result = await dialog.showSaveDialog(window, {
        title: '保存行为树',
        defaultPath: defaultPath === undefined ? undefined : validatePath(defaultPath),
        filters: [{ name: 'Behavior Tree', extensions: ['bt'] }]
      })
      if (result.canceled || !result.filePath) return null
      const path = await access.grantFile(result.filePath)
      if (!(await prepareProject(window, path))) return null
      const authorizedPath = await access.requireFile(path)
      const sameAsCurrentFile =
        expectedPath !== undefined &&
        pathKey(authorizedPath) === pathKey(validateBtPath(expectedPath))
      if (sameAsCurrentFile && expectedHash === undefined) {
        throw new Error('无法验证当前行为树版本，请重新打开文件后再保存')
      }
      return saveBtFile(authorizedPath, content, tree, sameAsCurrentFile ? expectedHash : undefined)
    }
  )

  handle('select-new-bt-file', async ({ window, access }, defaultPath) => {
    const result = await dialog.showSaveDialog(window, {
      title: '新建行为树',
      defaultPath:
        defaultPath === undefined ? await recent.latestWorkspace() : validatePath(defaultPath),
      filters: [{ name: 'Behavior Tree', extensions: ['bt'] }]
    })
    if (result.canceled || !result.filePath) return null
    const filePath = await access.grantFile(result.filePath)
    if (!(await prepareProject(window, filePath))) return null
    await access.requireFile(filePath)
    return { filePath, workSpace: dirname(filePath) }
  })

  handle('get-recent-bt-projects', () => recent.list())
  handle('add-recent-bt-project', async ({ access }, filePath) =>
    recent.add(await access.requireFile(filePath))
  )
  handle('remove-recent-bt-project', (_context, filePath) =>
    recent.remove(validateBtPath(filePath))
  )
  handle('clear-recent-bt-projects', () => recent.clear())
  handle('window-is-maximized', ({ window }) => window.isMaximized())
  on('open-dev-tools', (window) => window.webContents.openDevTools())
  on('window-minimize', (window) => window.minimize())
  on('window-maximize', (window) =>
    window.isMaximized() ? window.unmaximize() : window.maximize()
  )
  on('window-close', (window) => window.close())
  on('confirm-close', confirmWindowClose)
  on('cancel-close', cancelWindowClose)
}

function notifyConfigUpdate(documentation?: DocumentationWindow) {
  if (
    documentation &&
    !documentation.owner.isDestroyed() &&
    !documentation.owner.webContents.isDestroyed()
  ) {
    documentation.owner.webContents.send('node-config-updated', documentation.context.workspace)
  }
}
