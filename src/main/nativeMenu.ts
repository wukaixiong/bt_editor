import { app, BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron'
import type { EditorMenuCommand, NativeMenuCommand, NativeMenuState } from '../shared/ipc'

interface MenuContext {
  documentation: boolean
  state: NativeMenuState
}

type Enabled = (context: MenuContext) => boolean

export function createNativeMenu() {
  const textEditors = new WeakSet<BrowserWindow>()
  const contexts = new WeakMap<BrowserWindow, MenuContext>()
  const available = new Map<string, Enabled>()
  const editor: Enabled = (context) => context.state.editor === true
  const owner: Enabled = (context) => !context.documentation

  function action(
    id: string,
    label: string,
    command: NativeMenuCommand,
    enabled: Enabled = editor,
    accelerator?: string
  ): MenuItemConstructorOptions {
    available.set(id, enabled)
    return {
      id,
      label,
      accelerator,
      enabled: false,
      click(_item, focusedWindow) {
        const window =
          focusedWindow instanceof BrowserWindow ? focusedWindow : BrowserWindow.getFocusedWindow()
        const context = window && contexts.get(window)
        if (window && context && enabled(context) && !window.webContents.isDestroyed()) {
          window.webContents.send('native-menu-command', command)
        }
      }
    }
  }

  const edit = (
    command: EditorMenuCommand,
    label: string,
    enabled?: Enabled,
    accelerator?: string
  ) => action(command, label, { type: 'editor', command }, enabled, accelerator)
  const menu = Menu.buildFromTemplate([
    { role: 'appMenu' },
    {
      label: '文件',
      submenu: [
        edit('new', '新建', owner, 'Command+N'),
        edit('open', '打开…', owner, 'Command+O'),
        edit('save', '保存', (context) => editor(context) || context.documentation, 'Command+S'),
        edit('save-as', '另存为…'),
        { type: 'separator' },
        edit('home', '首页'),
        { role: 'close', label: '关闭窗口' }
      ]
    },
    {
      label: '编辑',
      submenu: [
        edit('undo', '撤销', (context) => editor(context) && context.state.canUndo === true),
        edit('redo', '重做', (context) => editor(context) && context.state.canRedo === true),
        edit('reload', '从磁盘重新加载'),
        { type: 'separator' },
        edit('layout', '整理布局')
      ]
    },
    {
      label: '工具',
      submenu: [
        edit('settings', '设置…'),
        edit('shortcuts', '键盘快捷键'),
        edit('devtools', '开发者工具')
      ]
    },
    {
      label: '文档',
      submenu: [
        action('doc-decorator', '装饰器', { type: 'documentation', kind: 'decorator' }),
        action('doc-task', '任务节点', { type: 'documentation', kind: 'task' }),
        action('doc-service', '服务', { type: 'documentation', kind: 'service' }),
        { type: 'separator' },
        action(
          'doc-types',
          '参数类型',
          { type: 'documentation', kind: 'property-types' },
          (context) => editor(context) && context.state.developerMode === true
        )
      ]
    },
    {
      label: '轨迹',
      submenu: [
        action(
          'trace-open',
          '打开轨迹…',
          { type: 'trace', command: 'open' },
          (context) => editor(context) && context.state.openingTrace !== true
        ),
        action('trace-live', '实时轨迹', { type: 'trace', command: 'live' }),
        action(
          'trace-demo',
          '演示轨迹（模拟）',
          { type: 'trace', command: 'demo' },
          (context) => editor(context) && context.state.hasTraceManifest === true
        ),
        action(
          'trace-close',
          '关闭轨迹',
          { type: 'trace', command: 'close' },
          (context) => editor(context) && context.state.traceVisible === true
        ),
        { type: 'separator' },
        action('trace-legend', '轨迹说明', { type: 'trace', command: 'legend' })
      ]
    },
    { role: 'windowMenu', label: '窗口' }
  ])

  const textMenu = Menu.buildFromTemplate([
    { role: 'appMenu' },
    { label: '文件', submenu: [{ role: 'close', label: '关闭窗口' }] },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' }
      ]
    },
    { role: 'windowMenu', label: '窗口' }
  ])

  function refresh() {
    const window = BrowserWindow.getFocusedWindow()
    const activeMenu = window && textEditors.has(window) ? textMenu : menu
    if (Menu.getApplicationMenu() !== activeMenu) Menu.setApplicationMenu(activeMenu)
    const context = window && contexts.get(window)
    const propertyTypesItem = menu.getMenuItemById('doc-types')
    if (propertyTypesItem)
      propertyTypesItem.visible = Boolean(context?.state.developerMode === true)
    for (const [id, enabled] of available) {
      const item = menu.getMenuItemById(id)
      if (item) item.enabled = Boolean(context && enabled(context))
    }
  }

  Menu.setApplicationMenu(menu)
  app.on('browser-window-focus', refresh)
  return {
    registerTextEditor(window: BrowserWindow) {
      textEditors.add(window)
      window.once('closed', () => setImmediate(refresh))
    },
    register(window: BrowserWindow, documentation: boolean) {
      contexts.set(window, { documentation, state: { editor: false } })
      // A native sheet can return focus without a browser-window-focus event.
      window.on('sheet-end', () => setImmediate(refresh))
      window.once('closed', () => {
        contexts.delete(window)
        setImmediate(refresh)
      })
    },
    update(window: BrowserWindow, state: NativeMenuState) {
      const context = contexts.get(window)
      if (!context || context.documentation || !state) return
      context.state = state
      refresh()
    }
  }
}
