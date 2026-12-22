import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import assert from 'node:assert/strict'

app.whenReady().then(async () => {
  const window = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: join(process.cwd(), 'out/preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  const failures = []
  window.webContents.on('preload-error', (_event, _path, error) => failures.push(error.message))
  window.webContents.on('render-process-gone', (_event, details) => failures.push(details.reason))
  ipcMain.handle('get-recent-bt-projects', () => [])
  ipcMain.handle('window-is-maximized', () => false)
  try {
    await window.loadFile(join(process.cwd(), 'out/renderer/index.html'))
    const result = await window.webContents.executeJavaScript(`(async () => ({
      api: typeof window.api.openBtFile,
      genericIpc: typeof window.electron,
      node: typeof window.require,
      files: await window.api.getRecentBtProjects(),
      text: document.body.innerText
    }))()`)
    assert.equal(result.api, 'function')
    assert.equal(result.genericIpc, 'undefined')
    assert.equal(result.node, 'undefined')
    assert.deepEqual(result.files, [])
    assert.match(result.text, /打开项目/)
    assert.deepEqual(failures, [])
    console.log('Electron sandbox smoke test passed')
    app.exit(0)
  } catch (error) {
    console.error(error)
    app.exit(1)
  }
})
setTimeout(() => {
  console.error('Electron smoke test timed out')
  app.exit(1)
}, 30000)
