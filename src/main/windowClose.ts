import type { BrowserWindow } from 'electron'

const approvedWindows = new WeakSet<BrowserWindow>()
const pending = new WeakMap<
  BrowserWindow,
  { result: Promise<boolean>; finish: (closed: boolean) => void }
>()

export function installWindowCloseGuard(window: BrowserWindow) {
  window.on('close', (event) => {
    if (approvedWindows.delete(window)) return
    event.preventDefault()
    window.webContents.send('before-close-request')
  })
}

export function confirmWindowClose(window: BrowserWindow) {
  approvedWindows.add(window)
  window.close()
}

export function approveWindowCloseForUpdate(window: BrowserWindow) {
  approvedWindows.add(window)
}

export function cancelWindowClose(window: BrowserWindow) {
  pending.get(window)?.finish(false)
}

export function requestWindowClose(window: BrowserWindow) {
  if (window.isDestroyed()) return Promise.resolve(true)
  const previous = pending.get(window)
  if (previous) return previous.result

  let resolve: (value: boolean) => void
  const result = new Promise<boolean>((done) => {
    resolve = done
  })
  const onClosed = () => finish(true)
  function finish(closed: boolean) {
    pending.delete(window)
    window.removeListener('closed', onClosed)
    resolve(closed)
  }
  pending.set(window, { result, finish })
  window.once('closed', onClosed)
  window.close()
  return result
}
