import { app, shell, BrowserWindow, type BrowserWindowConstructorOptions } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import setupIPC, { registerIpcWindow } from './ipc'
import { isAllowedExternalUrl, isTrustedRendererUrl } from './ipcValidation'
import { installWindowCloseGuard, requestWindowClose } from './windowClose'
import type { DocumentationContext } from '../shared/ipc'
import type { FileAccess } from './fileAccess'
import { createNativeMenu } from './nativeMenu'
import { createLiveTraceSettingsWindows } from './liveTraceSettingsWindow'
import { initializeAutoUpdate, isRestartingForUpdate } from './services/autoUpdate'

const entryUrl =
  is.dev && process.env['ELECTRON_RENDERER_URL']
    ? process.env['ELECTRON_RENDERER_URL']
    : pathToFileURL(join(__dirname, '../renderer/index.html')).href
const documentationWindows = new WeakMap<BrowserWindow, BrowserWindow>()
const documentationRequests = new WeakMap<BrowserWindow, symbol>()
let primaryWindow: BrowserWindow | undefined
let nativeMenu: ReturnType<typeof createNativeMenu> | undefined

function createNativeWindow(
  options: BrowserWindowConstructorOptions = {},
  kind: 'editor' | 'documentation' | 'text' = 'editor'
) {
  const window = new BrowserWindow({
    show: false,
    frame: process.platform === 'darwin',
    autoHideMenuBar: true,
    icon,
    ...options,
    webPreferences: {
      session:
        options.parent instanceof BrowserWindow ? options.parent.webContents.session : undefined,
      preload: join(__dirname, '../preload/index.js'),
      additionalArguments: nativeMenu ? ['--kxbt-native-menu'] : [],
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  if (kind === 'text') nativeMenu?.registerTextEditor(window)
  else nativeMenu?.register(window, kind === 'documentation')

  window.webContents.on('will-navigate', (event, url) => {
    if (!isTrustedRendererUrl(url, entryUrl)) event.preventDefault()
  })
  window.webContents.setWindowOpenHandler((details) => {
    if (isAllowedExternalUrl(details.url)) {
      void shell.openExternal(details.url).catch((error) => console.warn('打开外部链接失败', error))
    }
    return { action: 'deny' }
  })
  return window
}

function createWindow() {
  const window = createNativeWindow({ title: 'BtEditor' })
  primaryWindow = window
  installWindowCloseGuard(window)
  registerIpcWindow(window, entryUrl)
  window.once('ready-to-show', () => {
    window.maximize()
    window.show()
  })
  window.once('closed', () => {
    primaryWindow = undefined
  })
  void window.loadURL(entryUrl)
}

async function openDocumentation(
  owner: BrowserWindow,
  context: DocumentationContext,
  access: FileAccess
) {
  const token = Symbol()
  documentationRequests.set(owner, token)
  const previous = documentationWindows.get(owner)
  if (previous && !(await requestWindowClose(previous))) {
    if (!previous.isDestroyed()) previous.focus()
    return
  }
  if (owner.isDestroyed() || documentationRequests.get(owner) !== token) return

  const window = createNativeWindow(
    {
      title: '节点文档',
      width: 1160,
      height: process.platform === 'darwin' ? 790 : 826,
      minWidth: 760,
      minHeight: 520
    },
    'documentation'
  )
  documentationWindows.set(owner, window)
  registerIpcWindow(window, entryUrl, access, { owner, context })
  window.on('page-title-updated', (event) => event.preventDefault())
  window.once('ready-to-show', () => window.show())
  const destroy = () => {
    if (!window.isDestroyed()) window.destroy()
  }
  owner.once('closed', destroy)
  window.once('closed', () => {
    owner.removeListener('closed', destroy)
    if (documentationWindows.get(owner) === window) documentationWindows.delete(owner)
  })
  const url = new URL(entryUrl)
  url.hash = '/documentation'
  try {
    await window.loadURL(url.href)
  } catch (error) {
    if (window.isDestroyed()) return
    window.destroy()
    throw error
  }
}

function closeDocumentation(owner: BrowserWindow) {
  documentationRequests.delete(owner)
  const window = documentationWindows.get(owner)
  return window ? requestWindowClose(window) : Promise.resolve(true)
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  // Set app user model id for windows
  electronApp.setAppUserModelId('com.wukaixiong.bteditor')

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  if (process.platform === 'darwin') nativeMenu = createNativeMenu()
  const liveSettings = createLiveTraceSettingsWindows(entryUrl, (options) =>
    createNativeWindow(options, 'text')
  )
  setupIPC({
    openDocumentation,
    closeDocumentation,
    openLiveTraceSettings: liveSettings.open,
    cancelLiveTraceSettings: liveSettings.cancel,
    updateMenu: nativeMenu?.update
  })
  createWindow()
  initializeAutoUpdate(() => primaryWindow)

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

let quitting = false
app.on('before-quit', (event) => {
  if (isRestartingForUpdate()) return
  if (!primaryWindow || primaryWindow.isDestroyed()) return
  event.preventDefault()
  if (quitting) return
  quitting = true
  void requestWindowClose(primaryWindow).then((closed) => {
    quitting = false
    if (closed) app.quit()
  })
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
