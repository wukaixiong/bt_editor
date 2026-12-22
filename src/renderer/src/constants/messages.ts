export const APP_MESSAGES = {
  openSuccess: '打开成功',
  openFailed: '打开失败',
  saveSuccess: '保存成功',
  saveFailed: '保存失败',
  layoutArranged: '布局已整理',
  newFailed: '新建失败',
  noOpenedBtFile: '未打开行为树',
  noCompositeConfig: 'node_config/composite.json 中没有可用的组合节点配置',
  newSuccess: '新建成功',
  unsavedConfirmTitle: '未保存的修改',
  unsavedConfirmMessage: '是否保存当前行为树的修改？选择“不保存”将丢失未保存的修改。',
  invalidBtFile: 'Invalid bt file: nodes and edges are required'
}

export const CLIPBOARD_MESSAGES = {
  copiedNode: '已复制节点',
  copiedSubtree: '已复制子树',
  copiedDecorator: '已复制装饰器',
  copiedService: '已复制服务',
  pastedNode: '已粘贴节点',
  pastedSubtree: '已粘贴子树',
  pastedDecorator: '已粘贴装饰器',
  pastedService: '已粘贴服务',
  noSelectionToCopy: '请先选中要复制的节点、装饰器或服务',
  noClipboardToPaste: '没有可粘贴的内容',
  selectNodeToPasteAttachment: '请先选中任务或复合节点后再粘贴装饰器/服务'
}

export const TREE_EDIT_MESSAGES = {
  selectedSubtree: '已选择子树，可拖动整体移动',
  deletedSubtree: '已删除子树',
  cannotDeleteRoot: '根节点不能删除'
}

export function createDetachedNodesMessage(nodeIds: string[]) {
  return `存在未连接到行为树的节点：${nodeIds.join(', ')}，请先连接或删除后再保存`
}

export function createEmptyCompositeNodesMessage(nodeIds: string[]) {
  return `存在没有子节点的复合节点：${nodeIds.join(', ')}，请先添加子节点后再保存`
}

export function createRequiredPropertyMessage(target: string, propertyNames: string[]) {
  return `${target} 缺少必填属性：${propertyNames.join(', ')}`
}

export function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback
}
