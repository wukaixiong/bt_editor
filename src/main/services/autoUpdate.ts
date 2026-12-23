import { app, type BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { UpdateStatus } from '../../shared/ipc'
import { approveWindowCloseForUpdate } from '../windowClose'

let getWindow: (() => BrowserWindow | undefined) | undefined
let checkInProgress = false
let restartForUpdate = false
let updateDownloaded = false
let currentStatus: UpdateStatus = { status: 'idle' }

function send(status: UpdateStatus) {
  currentStatus = status
  const window = getWindow?.()
  if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) {
    window.webContents.send('update-status', status)
  }
}

export function getUpdateStatus() {
  return currentStatus
}

function releaseNotesText(notes: string | Array<{ note: string }> | null | undefined) {
  if (typeof notes === 'string') return notes
  if (Array.isArray(notes)) return notes.map((item) => item.note).filter(Boolean).join('\n')
  return undefined
}

function updateErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  if (/\b404\b/.test(message)) {
    return 'GitHub 更新源返回 404。请确认仓库和 Release 可公开访问，并且包含 latest.yml。'
  }
  return '连接更新源失败，请检查网络后重试。'
}

export function initializeAutoUpdate(getMainWindow: () => BrowserWindow | undefined) {
  getWindow = getMainWindow
  if (process.platform !== 'win32' || !app.isPackaged) return

  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.allowPrerelease = false
  autoUpdater.on('checking-for-update', () => send({ status: 'checking' }))
  autoUpdater.on('update-available', (info) => {
    checkInProgress = false
    send({
      status: 'available',
      version: info.version,
      releaseNotes: releaseNotesText(info.releaseNotes)
    })
  })
  autoUpdater.on('update-not-available', () => {
    checkInProgress = false
    send({ status: 'not-available' })
  })
  autoUpdater.on('download-progress', ({ percent }) => {
    send({ status: 'downloading', percent: Math.max(0, Math.min(100, percent)) })
  })
  autoUpdater.on('update-downloaded', (info) => {
    updateDownloaded = true
    send({
      status: 'downloaded',
      version: info.version,
      releaseNotes: releaseNotesText(info.releaseNotes)
    })
  })
  autoUpdater.on('error', (error) => {
    checkInProgress = false
    send({ status: 'error', message: updateErrorMessage(error) })
  })
}

export async function checkForUpdates() {
  if (process.platform !== 'win32' || !app.isPackaged) {
    return
  }
  if (checkInProgress) return
  checkInProgress = true
  try {
    await autoUpdater.checkForUpdates()
  } catch (error) {
    checkInProgress = false
    send({ status: 'error', message: updateErrorMessage(error) })
  }
}

export async function downloadUpdate() {
  try {
    await autoUpdater.downloadUpdate()
  } catch (error) {
    send({ status: 'error', message: updateErrorMessage(error) })
  }
}

export function installUpdate(window: BrowserWindow) {
  if (!updateDownloaded) return false
  restartForUpdate = true
  approveWindowCloseForUpdate(window)
  autoUpdater.quitAndInstall(false, true)
  return true
}

export function isRestartingForUpdate() {
  return restartForUpdate
}
