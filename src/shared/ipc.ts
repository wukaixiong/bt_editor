import type { ExportTreeNode } from './bt'
import type { TraceRecording } from './trace'
import type { LiveTraceOptions, LiveTraceNotification, LiveTraceTargetDraft } from './liveTrace'
import type {
  DocumentationKind,
  DocumentKind,
  NodeDefinition,
  PropertyRegistry
} from './nodeConfig'

export interface LiveTraceSettingsContext {
  target?: LiveTraceTargetDraft
  error: string
}

export type ConfigKind = 'composite' | 'task' | 'decorator' | 'service' | 'property-types'
export interface DocumentationContext {
  workspace: string
  kind: DocumentationKind
  name: string
}

export type EditorMenuCommand =
  | 'new'
  | 'open'
  | 'save'
  | 'save-as'
  | 'reload'
  | 'home'
  | 'undo'
  | 'redo'
  | 'layout'
  | 'settings'
  | 'shortcuts'
  | 'devtools'
export type TraceMenuCommand = 'open' | 'live' | 'demo' | 'close' | 'legend'

export type NativeMenuCommand =
  | { type: 'editor'; command: EditorMenuCommand }
  | { type: 'documentation'; kind: DocumentationKind }
  | { type: 'trace'; command: TraceMenuCommand }
export interface NativeMenuState {
  editor: boolean
  developerMode?: boolean
  canUndo?: boolean
  canRedo?: boolean
  openingTrace?: boolean
  hasTraceManifest?: boolean
  traceVisible?: boolean
}
export interface BtFileLocation {
  filePath: string
  workSpace: string
}
export interface BtFileResult extends BtFileLocation {
  content: string
  contentHash: string
}
export interface BtFileSaveResult extends BtFileLocation {
  contentHash: string
  exportError?: string
}
export interface RecentBtProject extends BtFileLocation {
  name: string
  lastOpenedAt: number
}
export type UpdateStatus =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'available'; version: string; releaseNotes?: string }
  | { status: 'not-available' }
  | { status: 'downloading'; percent: number }
  | { status: 'downloaded'; version: string; releaseNotes?: string }
  | { status: 'error'; message: string }

// IPC 参数与返回值在主进程和 preload 之间保持一致。
export interface InvokeContract {
  'check-for-updates': { args: []; result: void }
  'download-update': { args: []; result: void }
  'install-update': { args: []; result: void }
  'get-app-version': { args: []; result: string }
  'get-update-status': { args: []; result: UpdateStatus }
  'open-documentation': { args: [context: DocumentationContext]; result: void }
  'get-documentation-context': { args: []; result: DocumentationContext }
  'close-documentation': { args: []; result: boolean }
  'confirm-save-before-close': { args: []; result: 'save' | 'discard' | 'cancel' }
  'show-save-validation-error': { args: [issues: string[]]; result: void }
  'confirm-discard-documentation': {
    args: [kind: 'definition' | 'property-types']
    result: boolean
  }
  'set-native-menu-state': { args: [state: NativeMenuState]; result: void }
  'save-property-type': {
    args: [
      workspace: string,
      originalName: string | null,
      name: string,
      definition: PropertyRegistry[string] | null,
      expectedContent: string
    ]
    result: string
  }
  'open-live-trace-settings': { args: [error: string]; result: LiveTraceOptions | null }
  'cancel-live-trace-settings': { args: []; result: void }
  'get-live-trace-settings': { args: []; result: LiveTraceSettingsContext }
  'update-live-trace-target': { args: [target: LiveTraceTargetDraft]; result: void }
  'submit-live-trace-settings': { args: [options: LiveTraceOptions]; result: void }
  'connect-live-trace': { args: [options: LiveTraceOptions]; result: void }
  'disconnect-live-trace': { args: []; result: void }
  'ack-live-trace': { args: [connectionId: string, batch: number]; result: void }
  'open-trace-file': { args: []; result: { filePath: string; recording: TraceRecording } | null }
  'save-trace-file': { args: [recording: TraceRecording]; result: { filePath: string } | null }
  'read-node-config': { args: [workSpace: string, kind: ConfigKind]; result: string }
  'save-node-definition': {
    args: [
      workSpace: string,
      kind: DocumentKind,
      originalName: string | null,
      definition: NodeDefinition,
      expectedContent: string,
      parentName: string | null
    ]
    result: string
  }
  'open-bt-file': { args: []; result: BtFileResult | null }
  'open-bt-folder': { args: [filePath: string]; result: string }
  'open-recent-bt-file': { args: [filePath: string]; result: BtFileResult | null }
  'save-bt-file': {
    args: [filePath: string, content: string, tree?: ExportTreeNode, expectedHash?: string]
    result: BtFileSaveResult
  }
  'save-bt-file-as': {
    args: [
      content: string,
      tree?: ExportTreeNode,
      defaultPath?: string,
      expectedPath?: string,
      expectedHash?: string
    ]
    result: BtFileSaveResult | null
  }
  'select-new-bt-file': { args: [defaultPath?: string]; result: BtFileLocation | null }
  'get-recent-bt-projects': { args: []; result: RecentBtProject[] }
  'add-recent-bt-project': { args: [filePath: string]; result: RecentBtProject[] }
  'remove-recent-bt-project': { args: [filePath: string]; result: RecentBtProject[] }
  'clear-recent-bt-projects': { args: []; result: RecentBtProject[] }
  'window-is-maximized': { args: []; result: boolean }
}
export type InvokeChannel = keyof InvokeContract
export type IpcArgs<K extends InvokeChannel> = InvokeContract[K]['args']
export type IpcResult<K extends InvokeChannel> = InvokeContract[K]['result']
export type SendChannel =
  | 'update-status'
  | 'open-dev-tools'
  | 'window-minimize'
  | 'window-maximize'
  | 'window-close'
  | 'confirm-close'
  | 'cancel-close'
type InvokeMethod<K extends InvokeChannel> = (...args: IpcArgs<K>) => Promise<IpcResult<K>>

export interface DesktopApi {
  updateSupported: boolean
  checkForUpdates: InvokeMethod<'check-for-updates'>
  downloadUpdate: InvokeMethod<'download-update'>
  installUpdate: InvokeMethod<'install-update'>
  getAppVersion: InvokeMethod<'get-app-version'>
  getUpdateStatus: InvokeMethod<'get-update-status'>
  onUpdateStatus: (callback: (status: UpdateStatus) => void) => () => void
  nativeMenu: boolean
  customWindowChrome: boolean
  openDocumentation: InvokeMethod<'open-documentation'>
  getDocumentationContext: InvokeMethod<'get-documentation-context'>
  closeDocumentation: InvokeMethod<'close-documentation'>
  confirmSaveBeforeClose: InvokeMethod<'confirm-save-before-close'>
  showSaveValidationError: InvokeMethod<'show-save-validation-error'>
  confirmDiscardDocumentation: InvokeMethod<'confirm-discard-documentation'>
  setNativeMenuState: InvokeMethod<'set-native-menu-state'>
  onNativeMenuCommand: (callback: (command: NativeMenuCommand) => void) => () => void
  onNodeConfigUpdated: (callback: (workspace: string) => void) => () => void
  savePropertyType: InvokeMethod<'save-property-type'>
  openLiveTraceSettings: InvokeMethod<'open-live-trace-settings'>
  cancelLiveTraceSettings: InvokeMethod<'cancel-live-trace-settings'>
  getLiveTraceSettings: InvokeMethod<'get-live-trace-settings'>
  updateLiveTraceTarget: InvokeMethod<'update-live-trace-target'>
  submitLiveTraceSettings: InvokeMethod<'submit-live-trace-settings'>
  connectLiveTrace: InvokeMethod<'connect-live-trace'>
  disconnectLiveTrace: InvokeMethod<'disconnect-live-trace'>
  acknowledgeLiveTrace: InvokeMethod<'ack-live-trace'>
  onLiveTrace: (callback: (event: LiveTraceNotification) => void) => () => void
  openTraceFile: InvokeMethod<'open-trace-file'>
  saveTraceFile: InvokeMethod<'save-trace-file'>
  readNodeConfig: InvokeMethod<'read-node-config'>
  saveNodeDefinition: InvokeMethod<'save-node-definition'>
  openBtFile: InvokeMethod<'open-bt-file'>
  openBtFolder: InvokeMethod<'open-bt-folder'>
  openRecentBtFile: InvokeMethod<'open-recent-bt-file'>
  saveBtFile: InvokeMethod<'save-bt-file'>
  saveBtFileAs: InvokeMethod<'save-bt-file-as'>
  selectNewBtFile: InvokeMethod<'select-new-bt-file'>
  getRecentBtProjects: InvokeMethod<'get-recent-bt-projects'>
  addRecentBtProject: InvokeMethod<'add-recent-bt-project'>
  removeRecentBtProject: InvokeMethod<'remove-recent-bt-project'>
  clearRecentBtProjects: InvokeMethod<'clear-recent-bt-projects'>
  isMaximized: InvokeMethod<'window-is-maximized'>
  openDevTools: () => void
  minimizeWindow: () => void
  maximizeWindow: () => void
  closeWindow: () => void
  confirmClose: () => void
  cancelClose: () => void
  onBeforeClose: (callback: () => void) => () => void
}
