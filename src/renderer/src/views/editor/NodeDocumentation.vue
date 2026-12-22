<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  Plus,
  Edit,
  CopyDocument,
  Refresh,
  Check,
  Close,
  ArrowUp,
  ArrowDown,
  Delete,
  Search,
  FolderAdd,
  Folder
} from '@element-plus/icons-vue'
import {
  flattenDefinitions,
  findDefinitionParentGroup,
  updateDefinition,
  validateDefinitions,
  type DocumentationKind,
  type NodeDefinition,
  type PropertyRegistry
} from '../../../../shared/nodeConfig'
import DocumentText from './components/DocumentText.vue'
import PropertyDefinitionEditor from './components/PropertyDefinitionEditor.vue'
import PropertyTypesEditor from './PropertyTypesEditor.vue'
import AppWindowShell from '@renderer/components/AppWindowShell.vue'
import { useEditorSettingsStore } from '@renderer/stores/editorSettingsStore'

const allCategories: { value: DocumentationKind; label: string }[] = [
  { value: 'decorator', label: '装饰器' },
  { value: 'task', label: '任务节点' },
  { value: 'service', label: '服务' },
  { value: 'property-types', label: '参数类型' }
]
const customWindowChrome = window.api.customWindowChrome
const settings = useEditorSettingsStore()
const canEdit = computed(() => settings.developerMode)
const categories = computed(() =>
  canEdit.value
    ? allCategories
    : allCategories.filter((category) => category.value !== 'property-types')
)
const kind = ref<DocumentationKind>('decorator')
const typeEditor = ref<InstanceType<typeof PropertyTypesEditor>>()
const workspace = ref('')
const source = ref('')
const definitions = ref<NodeDefinition[]>([])
const registry = ref<PropertyRegistry>({})
const selectedName = ref('')
const query = ref('')
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const draft = ref<NodeDefinition | null>(null)
const parentGroupName = ref<string | null>(null)
const isGroupDraft = ref(false)
const originalName = ref<string | null>(null)
const draftBaseline = ref('')
const expanded = ref<number[]>([0])
const expandedGroups = ref(new Set<string>())
watch(canEdit, (enabled) => {
  if (!enabled && kind.value === 'property-types') void changeKind('decorator')
})
const selected = computed(() =>
  flattenDefinitions(definitions.value).find((item) => item.name === selectedName.value)
)
const groups = computed(() => {
  const result: Array<{ name: string; label: string }> = []
  const visit = (items: NodeDefinition[], prefix = '') => {
    for (const item of items) {
      if (item.sub_item === undefined) continue
      const label = prefix ? `${prefix} / ${item.label}` : item.label
      result.push({ name: item.name, label })
      visit(item.sub_item, label)
    }
  }
  visit(definitions.value)
  return result
})
interface MenuRow {
  name: string
  label: string
  depth: number
  isGroup: boolean
}
function matchesDefinition(item: NodeDefinition, term: string) {
  return [
    item.name,
    item.label,
    item.help,
    ...(item.properties ?? []).flatMap((property) => [
      property.name,
      property.label,
      property.tooltip,
      property.help
    ])
  ]
    .join(' ')
    .toLowerCase()
    .includes(term)
}
const visibleRows = computed(() => {
  const term = query.value.trim().toLowerCase()
  const rows: MenuRow[] = []
  const visit = (items: NodeDefinition[], depth: number, inheritedMatch = false) => {
    for (const item of items) {
      const matches = inheritedMatch || !term || matchesDefinition(item, term)
      if (item.sub_item !== undefined) {
        const start = rows.length
        rows.push({ name: item.name, label: item.label, depth, isGroup: true })
        const childStart = rows.length
        visit(item.sub_item, depth + 1, matches)
        const hasMatchingDescendants = rows.length > childStart
        if (!matches && !hasMatchingDescendants) rows.splice(start, rows.length - start)
        else if (term || expandedGroups.value.has(item.name)) continue
        else rows.splice(childStart, rows.length - childStart)
      } else if (matches) {
        rows.push({ name: item.name, label: item.label, depth, isGroup: false })
      }
    }
  }
  visit(definitions.value, 0)
  return rows
})
const dirty = computed(
  () =>
    draft.value !== null &&
    (originalName.value === null || JSON.stringify(draft.value) !== draftBaseline.value)
)
const lockedNames = computed(
  () => new Set(originalName.value === null ? [] : selected.value?.properties?.map((p) => p.name))
)

function groupPath(
  items: NodeDefinition[],
  name: string,
  ancestors: string[] = []
): string[] | undefined {
  for (const item of items) {
    if (item.sub_item === undefined) continue
    const path = [...ancestors, item.name]
    if (item.name === name) return path
    const nested = groupPath(item.sub_item, name, path)
    if (nested) return nested
  }
  return undefined
}
function expandGroupPath(name: string | null) {
  if (!name) return
  const path = groupPath(definitions.value, name)
  if (path) expandedGroups.value = new Set([...expandedGroups.value, ...path])
}
function toggleGroup(name: string) {
  const next = new Set(expandedGroups.value)
  if (next.has(name)) next.delete(name)
  else next.add(name)
  expandedGroups.value = next
}

let stopClose: (() => void) | undefined
let stopMenu: (() => void) | undefined
let confirmingClose = false
onMounted(async () => {
  stopClose = window.api.onBeforeClose(async () => {
    if (confirmingClose) return
    confirmingClose = true
    try {
      if (await discardDraft()) window.api.confirmClose()
      else window.api.cancelClose()
    } catch (cause) {
      error.value = String(cause)
      window.api.cancelClose()
    } finally {
      confirmingClose = false
    }
  })
  if (window.api.nativeMenu) {
    stopMenu = window.api.onNativeMenuCommand((item) => {
      if (item.type === 'editor' && item.command === 'save') saveCurrentDefinition()
    })
  }
  window.addEventListener('keydown', handleKey)
  try {
    const context = await window.api.getDocumentationContext()
    workspace.value = context.workspace
    kind.value = context.kind === 'property-types' && !canEdit.value ? 'decorator' : context.kind
    await load(context.name)
  } catch (cause) {
    error.value = String(cause)
  }
})
onBeforeUnmount(() => {
  stopClose?.()
  stopMenu?.()
  window.removeEventListener('keydown', handleKey)
})

async function load(name = selectedName.value) {
  if (kind.value === 'property-types') {
    error.value = ''
    return
  }
  if (loading.value || saving.value) return
  loading.value = true
  error.value = ''
  try {
    const raw = await window.api.readNodeConfig(workspace.value, kind.value)
    const types = JSON.parse(await window.api.readNodeConfig(workspace.value, 'property-types'))
    const items = JSON.parse(raw)
    validateDefinitions(items, types)
    source.value = raw
    definitions.value = items
    expandedGroups.value = new Set()
    registry.value = types
    // 指定标识不存在时展示缺失状态，不能误显示其他节点的说明。
    selectedName.value = name || flattenDefinitions(items)[0]?.name || ''
  } catch (cause) {
    error.value = String(cause)
    definitions.value = []
  } finally {
    loading.value = false
  }
}

async function discardDraft() {
  if (kind.value === 'property-types') return (await typeEditor.value?.confirmLeave()) ?? true
  if (saving.value || loading.value) return false
  if (dirty.value) {
    if (customWindowChrome) {
      try {
        await ElMessageBox.confirm('节点配置有未保存的修改，是否放弃？', '未保存的节点配置', {
          type: 'warning',
          confirmButtonText: '放弃修改',
          cancelButtonText: '继续编辑',
          closeOnClickModal: false,
          distinguishCancelAndClose: true,
          customClass: 'close-confirm-dialog'
        })
      } catch {
        return false
      }
    } else if (!(await window.api.confirmDiscardDocumentation('definition'))) return false
  }
  draft.value = null
  isGroupDraft.value = false
  return true
}
async function changeKind(value: string | number | boolean | undefined) {
  if (!(await discardDraft())) return
  kind.value = value as DocumentationKind
  query.value = ''
  await load('')
}
async function select(name: string) {
  if (await discardDraft()) selectedName.value = name
}
async function reload() {
  if (await discardDraft()) await load()
}
async function edit(mode: 'edit' | 'new' | 'copy') {
  if (!canEdit.value) return
  if (!(await discardDraft())) return
  const item = selected.value
  if (mode !== 'new' && !item) return
  originalName.value = mode === 'edit' ? item!.name : null
  isGroupDraft.value = false
  parentGroupName.value =
    mode === 'edit' ? findDefinitionParentGroup(definitions.value, item!.name) : null
  draft.value =
    mode === 'new' ? { name: '', label: '', properties: [] } : JSON.parse(JSON.stringify(item))
  if (!draft.value!.properties) draft.value!.properties = []
  if (mode === 'copy') {
    draft.value!.name = ''
    draft.value!.label += ' 副本'
  }
  draftBaseline.value = JSON.stringify(draft.value)
  expanded.value = [0]
}
async function addGroup() {
  if (!canEdit.value) return
  if (!(await discardDraft())) return
  originalName.value = null
  parentGroupName.value = null
  isGroupDraft.value = true
  draft.value = { name: '', label: '', icon: '', sub_item: [] }
  draftBaseline.value = JSON.stringify(draft.value)
  expanded.value = []
}
function addProperty() {
  if (!canEdit.value || !draft.value) return
  draft.value!.properties!.push({ name: '', type: 'string', tooltip: '' })
  expanded.value = [draft.value!.properties!.length - 1]
}
function moveProperty(index: number, delta: number) {
  const properties = draft.value!.properties!
  const target = index + delta
  if (target < 0 || target >= properties.length) return
  ;[properties[index], properties[target]] = [properties[target], properties[index]]
  expanded.value = [target]
}
async function save() {
  if (!canEdit.value) return
  if (kind.value === 'property-types') return
  if (!draft.value || saving.value || loading.value) return
  error.value = ''
  try {
    const item = JSON.parse(JSON.stringify(draft.value)) as NodeDefinition
    validateDefinitions([item], registry.value)
    validateDefinitions(
      updateDefinition(JSON.parse(source.value), originalName.value, item, parentGroupName.value),
      registry.value
    )
    saving.value = true
    const raw = await window.api.saveNodeDefinition(
      workspace.value,
      kind.value,
      originalName.value,
      item,
      source.value,
      parentGroupName.value
    )
    source.value = raw
    definitions.value = JSON.parse(raw)
    const savedGroup = isGroupDraft.value
    const parentName = parentGroupName.value
    if (!savedGroup) selectedName.value = item.name
    query.value = ''
    draft.value = null
    isGroupDraft.value = false
    expandGroupPath(parentName)
    ElMessage.success(savedGroup ? '分组已保存' : '节点配置已保存')
  } catch (cause) {
    error.value = String(cause)
  } finally {
    saving.value = false
  }
}
function handleKey(event: KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    saveCurrentDefinition()
  }
}
function saveCurrentDefinition() {
  if (!canEdit.value) return
  if (kind.value === 'property-types') void typeEditor.value?.persist()
  else void save()
}
function resolved(property: NonNullable<NodeDefinition['properties']>[number]) {
  return { ...registry.value[property.type || ''], ...property }
}
</script>

<template>
  <AppWindowShell title="节点文档">
    <div class="documentation">
      <div class="document-toolbar">
        <el-radio-group
          :model-value="kind"
          :disabled="loading || saving"
          @update:model-value="changeKind"
          ><el-radio-button
            v-for="category in categories"
            :key="category.value"
            :value="category.value"
            >{{ category.label }}</el-radio-button
          ></el-radio-group
        >
        <span class="workspace" :title="workspace">{{ workspace }}</span>
        <el-button
          :icon="Refresh"
          :title="kind === 'property-types' ? '重新加载类型' : '重新加载'"
          :aria-label="kind === 'property-types' ? '重新加载类型' : '重新加载'"
          :disabled="loading || saving || typeEditor?.isBusy"
          @click="kind === 'property-types' ? typeEditor?.reloadTypes() : reload()"
        />
        <el-button
          v-if="canEdit && kind === 'property-types'"
          :icon="Plus"
          :disabled="typeEditor?.isBusy"
          @click="typeEditor?.addType()"
          >新增类型</el-button
        >
        <el-button
          v-if="canEdit && kind !== 'property-types'"
          :icon="Plus"
          :disabled="loading || saving || (!!error && !definitions.length)"
          @click="edit('new')"
          >新增</el-button
        >
        <el-button
          v-if="canEdit && kind !== 'property-types'"
          :icon="FolderAdd"
          :disabled="loading || saving || (!!error && !definitions.length)"
          @click="addGroup"
          >新增分组</el-button
        >
      </div>
      <p class="document-sync-hint">
        {{
          canEdit
            ? '开发者模式下可编辑文档。保存后当前打开的行为树会同步新的定义。'
            : '当前为只读浏览模式，开启开发者模式后可编辑文档。'
        }}
      </p>
      <PropertyTypesEditor
        v-if="kind === 'property-types'"
        ref="typeEditor"
        :workspace="workspace"
        :readonly="!canEdit"
      />
      <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon />
      <div v-if="kind !== 'property-types'" v-loading="loading" class="document-layout">
        <aside class="document-list">
          <el-input
            v-model="query"
            :prefix-icon="Search"
            clearable
            aria-label="搜索节点文档"
            placeholder="编号、名称、参数"
          />
          <nav aria-label="节点文档列表">
            <button
              v-for="item in visibleRows"
              :key="item.name"
              type="button"
              class="document-list-row"
              :class="{
                active: !item.isGroup && item.name === selectedName,
                'is-group': item.isGroup,
                'is-node': !item.isGroup
              }"
              :style="{ '--depth': item.depth }"
              :aria-expanded="item.isGroup ? expandedGroups.has(item.name) : undefined"
              :title="`${item.name} · ${item.label}`"
              :disabled="saving"
              @click="item.isGroup ? toggleGroup(item.name) : select(item.name)"
            >
              <span v-if="item.isGroup" class="group-caret" aria-hidden="true"></span>
              <el-icon v-if="item.isGroup" class="group-icon"><Folder /></el-icon>
              <code :title="item.name">{{ item.name }}</code>
              <span class="document-list-label" :title="item.label">{{ item.label }}</span>
            </button>
            <el-empty v-if="!visibleRows.length" description="没有匹配的节点" :image-size="48" />
          </nav>
        </aside>
        <main class="document-body">
          <template v-if="draft">
            <div class="document-heading">
              <h2>
                {{
                  isGroupDraft
                    ? '新增分组'
                    : originalName === null
                      ? '新增节点定义'
                      : '编辑节点定义'
                }}
              </h2>
              <div>
                <el-button :icon="Close" :disabled="saving" @click="discardDraft">取消</el-button
                ><el-button type="primary" :icon="Check" :loading="saving" @click="save"
                  >保存配置</el-button
                >
              </div>
            </div>
            <el-form label-position="top" :disabled="saving" class="definition-form">
              <el-form-item :label="isGroupDraft ? '父分组' : '所属分组'">
                <el-select
                  v-model="parentGroupName"
                  clearable
                  :placeholder="isGroupDraft ? '顶层分组' : '顶层节点'"
                >
                  <el-option
                    v-for="group in groups"
                    :key="group.name"
                    :label="group.label"
                    :value="group.name"
                  />
                </el-select>
              </el-form-item>
              <div class="identity-fields">
                <el-form-item :label="isGroupDraft ? '分组标识' : '节点标识'"
                  ><el-input v-model="draft.name" :disabled="originalName !== null" /></el-form-item
                ><el-form-item :label="isGroupDraft ? '分组名称' : '节点名称'"
                  ><el-input v-model="draft.label" /></el-form-item
                ><el-form-item label="图标"><el-input v-model="draft.icon" /></el-form-item>
              </div>
              <el-form-item v-if="!isGroupDraft" label="画布摘要模板"
                ><el-input v-model="draft.description"
              /></el-form-item>
              <el-form-item v-if="!isGroupDraft" label="节点详细说明"
                ><el-input
                  v-model="draft.help"
                  type="textarea"
                  :autosize="{ minRows: 3, maxRows: 12 }"
              /></el-form-item>
              <div v-if="!isGroupDraft" class="document-heading">
                <h3>参数定义</h3>
                <el-button :icon="Plus" @click="addProperty">新增参数</el-button>
              </div>
              <el-collapse v-if="!isGroupDraft" v-model="expanded"
                ><el-collapse-item
                  v-for="(property, index) in draft.properties"
                  :key="index"
                  :name="index"
                  ><template #title
                    ><div class="parameter-heading">
                      <span>{{ property.name || '新参数' }}</span
                      ><span class="property-type">{{ property.type }}</span>
                      <div class="parameter-actions" @click.stop>
                        <el-button
                          :icon="ArrowUp"
                          title="上移参数"
                          aria-label="上移参数"
                          :disabled="index === 0"
                          @click="moveProperty(index, -1)"
                        /><el-button
                          :icon="ArrowDown"
                          title="下移参数"
                          aria-label="下移参数"
                          :disabled="index === draft.properties!.length - 1"
                          @click="moveProperty(index, 1)"
                        /><el-button
                          v-if="!lockedNames.has(property.name)"
                          :icon="Delete"
                          title="移除新增参数"
                          aria-label="移除新增参数"
                          @click="draft.properties!.splice(index, 1)"
                        />
                      </div></div></template
                  ><PropertyDefinitionEditor
                    v-model="draft.properties![index]"
                    :locked="lockedNames.has(property.name)"
                    :registry="registry" /></el-collapse-item
              ></el-collapse>
            </el-form>
          </template>
          <template v-else-if="selected">
            <div class="document-heading">
              <h2>
                <code>{{ selected.name }}</code> {{ selected.label }}
              </h2>
              <div>
                <template v-if="canEdit">
                  <el-button :icon="CopyDocument" @click="edit('copy')">复制</el-button
                  ><el-button :icon="Edit" @click="edit('edit')">编辑</el-button>
                </template>
              </div>
            </div>
            <DocumentText v-if="selected.help" :text="selected.help" />
            <p v-else class="muted">节点说明待补充</p>
            <h3>参数说明</h3>
            <p v-if="!selected.properties?.length" class="muted">无自定义参数</p>
            <section
              v-for="property in selected.properties"
              :key="property.name"
              class="parameter-document"
            >
              <div class="parameter-title">
                <h4>
                  {{ property.label || property.name }}
                  <code v-if="property.label">{{ property.name }}</code>
                </h4>
                <el-tag size="small" effect="plain">{{ property.type || 'string' }}</el-tag
                ><el-tag v-if="resolved(property).required" size="small" type="warning"
                  >必填</el-tag
                >
              </div>
              <p class="parameter-description">
                {{ resolved(property).tooltip || '参数说明待补充' }}
              </p>
              <DocumentText :text="resolved(property).help" />
              <dl class="parameter-rules">
                <template
                  v-for="field in [
                    'min',
                    'max',
                    'precision',
                    'suffix',
                    'minlength',
                    'maxlength',
                    'pattern',
                    'validationMessage'
                  ]"
                  :key="field"
                  ><template v-if="resolved(property)[field] !== undefined"
                    ><dt>{{ field }}</dt>
                    <dd>{{ resolved(property)[field] }}</dd></template
                  ></template
                >
              </dl>
              <div v-if="resolved(property).options" class="parameter-options">
                <strong>可选值</strong>
                <pre>{{ JSON.stringify(resolved(property).options, null, 2) }}</pre>
              </div>
            </section>
          </template>
          <el-empty
            v-else-if="!loading"
            :description="selectedName ? `未找到标识为 ${selectedName} 的节点文档` : '暂无节点文档'"
          />
        </main>
      </div>
    </div>
  </AppWindowShell>
</template>

<style scoped>
.documentation {
  box-sizing: border-box;
  height: 100%;
  padding: 16px 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  letter-spacing: 0;
  text-align: left;
  background: var(--ui-panel);
  color: var(--ui-text);
}
.document-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.workspace {
  flex: 1;
  min-width: 40px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.document-sync-hint {
  margin: -4px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.6;
  text-align: left;
}
.document-layout {
  flex: 1;
  display: grid;
  grid-template-columns: 280px minmax(0, 1fr);
  min-height: 0;
  border-top: 1px solid var(--el-border-color);
  background: var(--ui-panel);
}
.document-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
  padding: 14px 14px 0 0;
  border-right: 1px solid var(--ui-border);
  background: var(--ui-panel);
}
.document-list nav {
  overflow: auto;
  scrollbar-width: none;
}
.document-list nav::-webkit-scrollbar,
.document-body::-webkit-scrollbar {
  display: none;
  width: 0;
  height: 0;
}
.document-list nav button {
  display: grid;
  grid-template-columns: 12px 16px minmax(60px, 0.9fr) minmax(0, 1.1fr);
  grid-template-rows: 1fr;
  align-items: center;
  column-gap: 6px;
  width: 100%;
  padding: 8px 8px 8px calc(8px + var(--depth, 0) * 14px);
  border: 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
  background: none;
  color: var(--el-text-color-regular);
  text-align: left;
  font: inherit;
  cursor: pointer;
  text-align: left;
  min-width: 0;
}
.document-list nav button.is-group {
  display: flex;
  gap: 10px;
  font-weight: 600;
}
.document-list nav button.is-group .group-caret,
.document-list nav button.is-group .group-icon {
  flex: 0 0 auto;
}
.document-list nav button.is-group code {
  flex: 0 1 auto;
  max-width: 45%;
}
.document-list nav button.is-group .document-list-label {
  flex: 1 1 0;
}
.document-list nav button.is-node {
  display: flex;
  gap: 10px;
}
.group-caret {
  grid-column: 1;
  grid-row: 1;
  justify-self: center;
  width: 0;
  height: 0;
  border-top: 4px solid transparent;
  border-bottom: 4px solid transparent;
  border-left: 5px solid var(--el-text-color-secondary);
  transition: transform 120ms ease;
}
.is-group[aria-expanded='true'] .group-caret {
  transform: rotate(90deg);
}
.group-icon {
  grid-column: 2;
  grid-row: 1;
  color: var(--el-color-warning);
}
.document-list nav code {
  grid-column: 3;
  grid-row: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--el-text-color-secondary);
}
.document-list nav .group-icon + code {
  grid-column: 3;
}
.document-list-label {
  grid-column: 4;
  grid-row: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
  font-weight: 400;
}
.document-list nav .document-list-row.is-node code {
  flex: 0 1 auto;
  max-width: 45%;
}
.document-list nav .document-list-row.is-node .document-list-label {
  flex: 1 1 0;
}
.document-list nav .active {
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}
.document-body {
  overflow: auto;
  min-width: 0;
  padding: 16px 4px 24px 22px;
  background: var(--ui-panel);
  scrollbar-width: none;
}
.definition-form :deep(.el-textarea__inner) {
  font-size: 14px;
  font-weight: 400;
  line-height: 1.7;
}
.definition-form :deep(.el-collapse) {
  border-top: 0;
  border-bottom: 0;
}
.definition-form :deep(.el-collapse-item) {
  margin-top: 10px;
  border-left: 2px solid var(--ui-accent-solid);
  background: var(--ui-popup);
}
.definition-form :deep(.el-collapse-item__header) {
  min-height: 44px;
  padding: 0 12px;
  border-top: 1px solid var(--ui-border-strong);
  border-bottom: 1px solid var(--ui-border-soft);
  background: var(--ui-popup);
  color: var(--ui-text-subtle);
}
.definition-form :deep(.el-collapse-item__wrap) {
  border-bottom: 0;
  background: var(--ui-popup);
}
.definition-form :deep(.el-collapse-item__content) {
  padding: 14px;
  color: var(--ui-text);
}
.document-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;
  flex-wrap: wrap;
}
h2 {
  font-size: 18px;
  margin: 0;
  overflow-wrap: anywhere;
}
h3 {
  font-size: 15px;
  margin: 18px 0 12px;
}
h4 {
  font-size: 14px;
  margin: 0;
  overflow-wrap: anywhere;
}
.document-heading code,
h4 code {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.identity-fields {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}
.parameter-heading {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-width: 0;
  flex-wrap: wrap;
}
.parameter-heading > span {
  overflow-wrap: anywhere;
}
.parameter-actions {
  margin-left: auto;
  display: flex;
  gap: 4px;
  padding-right: 12px;
}
.parameter-actions .el-button {
  margin: 0;
  width: 28px;
  height: 28px;
  padding: 0;
}
.property-type,
.muted {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.parameter-document {
  margin-top: 10px;
  padding: 12px 14px 14px;
  border-top: 1px solid var(--ui-border-strong);
  border-left: 2px solid var(--ui-accent-solid);
  background: var(--ui-popup);
  font-size: 13px;
}
.parameter-title {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
.parameter-description {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.7;
}
.parameter-rules {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 4px 16px;
  font-size: 12px;
}
.parameter-rules dt {
  color: var(--el-text-color-secondary);
}
.parameter-rules dd {
  margin: 0;
  overflow-wrap: anywhere;
}
.parameter-options pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: 12px;
}
@media (max-width: 700px) {
  .document-layout {
    grid-template-columns: 220px minmax(0, 1fr);
  }
  .document-body {
    padding-left: 12px;
  }
  .identity-fields {
    grid-template-columns: minmax(0, 1fr);
  }
  .workspace {
    display: none;
  }
}
@media (max-width: 480px) {
  .document-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .document-list {
    max-height: 140px;
    padding: 8px 0;
    border-right: 0;
  }
  .document-body {
    padding-left: 0;
  }
}
</style>
