import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopApi, InvokeChannel, IpcArgs, IpcResult, SendChannel } from '../shared/ipc'

function invoke<K extends InvokeChannel>(channel: K, ...args: IpcArgs<K>): Promise<IpcResult<K>> {
  return ipcRenderer.invoke(channel, ...args)
}
function send(channel: SendChannel) {
  ipcRenderer.send(channel)
}

function listen<T>(channel: string, callback: (value: T) => void) {
  const listener = (_event: unknown, value: T) => callback(value)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: DesktopApi = {
  updateSupported: process.platform === 'win32' && !process.defaultApp,
  checkForUpdates: () => invoke('check-for-updates'),
  downloadUpdate: () => invoke('download-update'),
  installUpdate: () => invoke('install-update'),
  getAppVersion: () => invoke('get-app-version'),
  getUpdateStatus: () => invoke('get-update-status'),
  onUpdateStatus: (callback) => listen('update-status', callback),
  nativeMenu: process.platform === 'darwin' && process.argv.includes('--kxbt-native-menu'),
  customWindowChrome: process.platform !== 'darwin',
  openDocumentation: (context) => invoke('open-documentation', context),
  getDocumentationContext: () => invoke('get-documentation-context'),
  closeDocumentation: () => invoke('close-documentation'),
  confirmSaveBeforeClose: () => invoke('confirm-save-before-close'),
  showSaveValidationError: (issues) => invoke('show-save-validation-error', issues),
  confirmDiscardDocumentation: (kind) => invoke('confirm-discard-documentation', kind),
  setNativeMenuState: (state) => invoke('set-native-menu-state', state),
  onNativeMenuCommand: (callback) => listen('native-menu-command', callback),
  onNodeConfigUpdated: (callback) => listen('node-config-updated', callback),
  openLiveTraceSettings: (error) => invoke('open-live-trace-settings', error),
  cancelLiveTraceSettings: () => invoke('cancel-live-trace-settings'),
  getLiveTraceSettings: () => invoke('get-live-trace-settings'),
  updateLiveTraceTarget: (target) => invoke('update-live-trace-target', target),
  submitLiveTraceSettings: (options) => invoke('submit-live-trace-settings', options),
  connectLiveTrace: (options) => invoke('connect-live-trace', options),
  disconnectLiveTrace: () => invoke('disconnect-live-trace'),
  acknowledgeLiveTrace: (id, batch) => invoke('ack-live-trace', id, batch),
  onLiveTrace: (callback) => {
    const listener = (_event: unknown, value: Parameters<typeof callback>[0]) => callback(value)
    ipcRenderer.on('live-trace', listener)
    return () => ipcRenderer.removeListener('live-trace', listener)
  },
  openTraceFile: () => invoke('open-trace-file'),
  saveTraceFile: (recording) => invoke('save-trace-file', recording),
  readNodeConfig: (workSpace, kind) => invoke('read-node-config', workSpace, kind),
  saveNodeDefinition: (workSpace, kind, originalName, definition, expectedContent, parentName) =>
    invoke(
      'save-node-definition',
      workSpace,
      kind,
      originalName,
      definition,
      expectedContent,
      parentName
    ),
  savePropertyType: (workspace, originalName, name, definition, expectedContent) =>
    invoke('save-property-type', workspace, originalName, name, definition, expectedContent),
  openBtFile: () => invoke('open-bt-file'),
  openBtFolder: (filePath) => invoke('open-bt-folder', filePath),
  openRecentBtFile: (filePath) => invoke('open-recent-bt-file', filePath),
  saveBtFile: (filePath, content, tree, expectedHash) =>
    invoke('save-bt-file', filePath, content, tree, expectedHash),
  saveBtFileAs: (content, tree, defaultPath, expectedPath, expectedHash) =>
    invoke('save-bt-file-as', content, tree, defaultPath, expectedPath, expectedHash),
  selectNewBtFile: (defaultPath) => invoke('select-new-bt-file', defaultPath),
  getRecentBtProjects: () => invoke('get-recent-bt-projects'),
  addRecentBtProject: (filePath) => invoke('add-recent-bt-project', filePath),
  removeRecentBtProject: (filePath) => invoke('remove-recent-bt-project', filePath),
  clearRecentBtProjects: () => invoke('clear-recent-bt-projects'),
  isMaximized: () => invoke('window-is-maximized'),
  openDevTools: () => send('open-dev-tools'),
  minimizeWindow: () => send('window-minimize'),
  maximizeWindow: () => send('window-maximize'),
  closeWindow: () => send('window-close'),
  confirmClose: () => send('confirm-close'),
  cancelClose: () => send('cancel-close'),
  onBeforeClose: (callback) => {
    // 不把 Electron 事件对象传给渲染层。
    const listener = () => callback()
    ipcRenderer.on('before-close-request', listener)
    return () => ipcRenderer.removeListener('before-close-request', listener)
  }
}
contextBridge.exposeInMainWorld('api', api)
