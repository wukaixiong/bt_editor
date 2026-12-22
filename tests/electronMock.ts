export const mockState = {
  root: '',
  sender: null as any,
  openResult: { canceled: true, filePaths: [] as string[] },
  saveResult: { canceled: true, filePath: undefined as string | undefined },
  messageResponse: 0,
  messageCalls: [] as any[],
  openCalls: [] as any[],
  saveCalls: [] as any[],
  openedPaths: [] as string[],
  handlers: new Map<string, (...args: any[]) => any>(),
  events: new Map<string, (...args: any[]) => any>(),
  exposed: new Map<string, any>(),
  rendererListeners: new Map<string, (...args: any[]) => any>()
}
export const app = { getPath: () => mockState.root, getAppPath: () => process.cwd() }
export const BrowserWindow = { fromWebContents: (sender: any) => sender.owner }
export const shell = {
  openPath: async (path: string) => {
    mockState.openedPaths.push(path)
    return ''
  }
}
export const dialog = {
  showOpenDialog: async (_window: unknown, options: unknown) => {
    mockState.openCalls.push(options)
    return mockState.openResult
  },
  showSaveDialog: async (_window: unknown, options: unknown) => {
    mockState.saveCalls.push(options)
    return mockState.saveResult
  },
  showMessageBox: async (_window: unknown, options: unknown) => {
    mockState.messageCalls.push(options)
    return { response: mockState.messageResponse }
  }
}
export const ipcMain = {
  handle: (channel: string, handler: (...args: any[]) => any) =>
    mockState.handlers.set(channel, handler),
  on: (channel: string, handler: (...args: any[]) => any) => mockState.events.set(channel, handler)
}
export const contextBridge = {
  exposeInMainWorld: (key: string, value: unknown) => mockState.exposed.set(key, value)
}
export const ipcRenderer = {
  async invoke(channel: string, ...args: unknown[]) {
    return mockState.handlers.get(channel)!(
      { sender: mockState.sender, senderFrame: mockState.sender.mainFrame },
      ...args
    )
  },
  send(channel: string) {
    mockState.events.get(channel)!({
      sender: mockState.sender,
      senderFrame: mockState.sender.mainFrame
    })
  },
  on(channel: string, listener: (...args: any[]) => any) {
    mockState.rendererListeners.set(channel, listener)
  },
  removeListener(channel: string) {
    mockState.rendererListeners.delete(channel)
  }
}
