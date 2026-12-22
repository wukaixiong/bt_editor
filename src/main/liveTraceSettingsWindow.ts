import { Menu, type BrowserWindow, type BrowserWindowConstructorOptions } from 'electron'
import type { LiveTraceOptions, LiveTraceTargetDraft } from '../shared/liveTrace'
import { registerLiveTraceSettingsWindow } from './ipc'

export function createLiveTraceSettingsWindows(
  entryUrl: string,
  createWindow: (options: BrowserWindowConstructorOptions) => BrowserWindow
) {
  const windows = new WeakMap<BrowserWindow, BrowserWindow>()
  const drafts = new WeakMap<BrowserWindow, LiveTraceTargetDraft>()
  const trackedOwners = new WeakSet<BrowserWindow>()

  function cancel(owner: BrowserWindow) {
    windows.get(owner)?.destroy()
  }

  function open(owner: BrowserWindow, error: string) {
    const previous = windows.get(owner)
    if (previous) {
      previous.focus()
      return Promise.resolve(null)
    }
    if (!trackedOwners.has(owner)) {
      trackedOwners.add(owner)
      owner.once('closed', () => cancel(owner))
      owner.webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
        if (!isMainFrame || isSameDocument) return
        cancel(owner)
        drafts.delete(owner)
      })
      owner.webContents.on('render-process-gone', () => {
        cancel(owner)
        drafts.delete(owner)
      })
    }

    return new Promise<LiveTraceOptions | null>((resolve, reject) => {
      const window = createWindow({
        parent: owner,
        title: '实时轨迹',
        width: 560,
        height: process.platform === 'darwin' ? 585 : 621,
        minWidth: 420,
        minHeight: 385
      })
      windows.set(owner, window)
      let result: LiveTraceOptions | null = null
      registerLiveTraceSettingsWindow(window, entryUrl, {
        context: { target: drafts.get(owner), error },
        updateTarget: (target) => drafts.set(owner, target),
        submit: (options) => {
          result = options
          const { sceneId, lineId, monId, seconds, recordToFile } = options
          drafts.set(owner, { sceneId, lineId, monId, seconds, recordToFile: !!recordToFile })
          window.close()
        }
      })
      window.on('page-title-updated', (event) => event.preventDefault())
      window.once('ready-to-show', () => window.show())
      window.once('closed', () => {
        windows.delete(owner)
        resolve(result)
      })
      window.webContents.on('render-process-gone', () => {
        reject(new Error('实时轨迹窗口意外关闭'))
        window.destroy()
      })
      window.webContents.on('context-menu', (_event, { isEditable, editFlags }) => {
        if (!isEditable) return
        Menu.buildFromTemplate([
          { label: '剪切', role: 'cut', enabled: editFlags.canCut },
          { label: '复制', role: 'copy', enabled: editFlags.canCopy },
          { label: '粘贴', role: 'paste', enabled: editFlags.canPaste },
          { type: 'separator' },
          { label: '全选', role: 'selectAll', enabled: editFlags.canSelectAll }
        ]).popup({ window })
      })
      const url = new URL(entryUrl)
      url.hash = '/live-trace-settings'
      void window.loadURL(url.href).catch((error: unknown) => {
        if (window.isDestroyed()) return
        reject(error)
        window.destroy()
      })
    })
  }

  return { open, cancel }
}
