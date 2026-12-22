<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Edit, CopyDocument, Delete, Search, Check, Close } from '@element-plus/icons-vue'
import type { CustomProperty } from '../../../../shared/bt'
import {
  findPropertyTypeReferences,
  PROPERTY_CONTROLS,
  validatePropertyRegistry,
  type NodeDefinition,
  type PropertyRegistry
} from '../../../../shared/nodeConfig'
import PropertyDefinitionEditor from './components/PropertyDefinitionEditor.vue'
import CustomProperties from './components/CustomProperties.vue'
import DocumentText from './components/DocumentText.vue'

const props = defineProps<{ workspace: string; readonly?: boolean }>()
const customWindowChrome = window.api.customWindowChrome
watch(
  () => props.readonly,
  (readonly) => {
    if (readonly && draft.value) {
      draft.value = null
      original.value = null
    }
  }
)
const source = ref('{}')
const registry = ref<PropertyRegistry>({})
const configs = ref<
  Partial<Record<'composite' | 'task' | 'decorator' | 'service', NodeDefinition[]>>
>({})
const selected = ref('')
const query = ref('')
const draft = ref<CustomProperty | null>(null)
const original = ref<string | null>(null)
const baseline = ref('')
const busy = ref(false)
const loaded = ref(false)
const isBusy = computed(() => busy.value || !loaded.value)
const error = ref('')
const preview = ref<CustomProperty[]>([])
const labels = { composite: '组合节点', task: '任务', decorator: '装饰器', service: '服务' }
const builtins: PropertyRegistry = {
  number: { type: 'number', label: '数字', tooltip: '数值参数，支持范围、小数位数和单位后缀。' },
  string: { type: 'string', label: '文本', tooltip: '文本参数，支持输入形式、长度和正则校验。' },
  select: {
    type: 'select',
    label: '选择',
    options: [],
    tooltip: '选项参数，支持文本、数字和布尔选项值。'
  },
  switch: { type: 'switch', label: '开关', tooltip: '布尔参数，取值为 true 或 false。' }
}
const isBuiltin = (name: string) => (PROPERTY_CONTROLS as readonly string[]).includes(name)
// 内置项仅用于展示和复制，不进入工程注册表或保存快照。
const allTypes = computed(() => ({ ...builtins, ...registry.value }))
const builtinSelected = computed(() => isBuiltin(selected.value))
const items = computed(() =>
  Object.entries(allTypes.value).filter(([name, value]) =>
    `${name} ${value.label || ''} ${value.help || ''}`
      .toLowerCase()
      .includes(query.value.trim().toLowerCase())
  )
)
const references = computed(() =>
  findPropertyTypeReferences(
    configs.value,
    draft.value ? (original.value ?? draft.value.name) : selected.value
  )
)
const current = computed(
  () =>
    draft.value ??
    (selected.value ? { ...allTypes.value[selected.value], name: selected.value } : null)
)
const defaultProperties = computed(() => (draft.value ? [draft.value] : []))
watch(
  current,
  (value) => {
    preview.value = value
      ? [JSON.parse(JSON.stringify({ ...value, name: value.label || value.name || '预览' }))]
      : []
  },
  { deep: true }
)

async function confirmLeave() {
  if (busy.value) return false
  if (draft.value && (original.value === null || JSON.stringify(draft.value) !== baseline.value)) {
    if (customWindowChrome) {
      try {
        await ElMessageBox.confirm('参数类型有未保存的修改，是否放弃？', '未保存的参数类型', {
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
    } else if (!(await window.api.confirmDiscardDocumentation('property-types'))) return false
  }
  draft.value = null
  return true
}
async function load() {
  if (!(await confirmLeave())) return
  busy.value = true
  loaded.value = false
  error.value = ''
  try {
    const raw = await window.api.readNodeConfig(props.workspace, 'property-types')
    const types = JSON.parse(raw)
    validatePropertyRegistry(types)
    const next: typeof configs.value = {}
    for (const kind of ['composite', 'task', 'decorator', 'service'] as const)
      next[kind] = JSON.parse(await window.api.readNodeConfig(props.workspace, kind))
    source.value = raw
    registry.value = types
    configs.value = next
    if (!Object.hasOwn(allTypes.value, selected.value)) selected.value = 'number'
    loaded.value = true
  } catch (cause) {
    error.value = String(cause)
  } finally {
    busy.value = false
  }
}
function addType() {
  if (props.readonly) return
  void edit('new')
}
async function choose(name: string) {
  if (await confirmLeave()) {
    selected.value = name
    original.value = null
  }
}
async function edit(mode: 'new' | 'copy' | 'edit') {
  if (props.readonly) return
  if (mode === 'edit' && builtinSelected.value) return
  if (!(await confirmLeave())) return
  original.value = mode === 'edit' ? selected.value : null
  draft.value =
    mode === 'new'
      ? { name: '', type: 'string' }
      : {
          ...JSON.parse(JSON.stringify(allTypes.value[selected.value])),
          name: mode === 'copy' ? '' : selected.value
        }
  baseline.value = JSON.stringify(draft.value)
}
async function persist(remove = false) {
  if (props.readonly) return
  if (remove && builtinSelected.value) return
  if (busy.value || !loaded.value || (!remove && !draft.value)) return
  error.value = ''
  try {
    const name = remove ? selected.value : draft.value!.name
    const value = remove ? null : JSON.parse(JSON.stringify(draft.value!))
    if (value) {
      delete value.name
      validatePropertyRegistry({ [name]: value })
    }
    if (remove || (original.value !== null && references.value.length)) {
      await ElMessageBox.confirm(
        remove
          ? `删除参数类型 ${name}？`
          : `此类型被 ${references.value.length} 个参数引用。保存后将更新共享配置；当前打开的行为树会按新定义同步，并提示需要处理的参数。`,
        remove ? '删除参数类型' : '确认影响范围',
        { type: 'warning', confirmButtonText: '确定', cancelButtonText: '取消' }
      )
    }
    busy.value = true
    const raw = await window.api.savePropertyType(
      props.workspace,
      remove ? name : original.value,
      name,
      value,
      source.value
    )
    source.value = raw
    registry.value = JSON.parse(raw)
    selected.value = remove ? Object.keys(registry.value)[0] || 'number' : name
    original.value = null
    draft.value = null
    ElMessage.success('参数类型已保存')
  } catch (cause) {
    if (cause !== 'cancel' && cause !== 'close') error.value = String(cause)
  } finally {
    busy.value = false
  }
}
function handleKey(event: KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    void persist()
  }
}
onMounted(load)
defineExpose({ confirmLeave, persist, reloadTypes: load, addType, isBusy })
</script>

<template>
  <div class="types-editor" @keydown.stop="handleKey">
    <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon />
    <div v-loading="busy" class="types-layout">
      <aside class="types-sidebar">
        <el-input
          v-model="query"
          :prefix-icon="Search"
          placeholder="类型名称、说明"
          aria-label="搜索参数类型"
          clearable
        />
        <nav aria-label="参数类型列表">
          <button
            v-for="[name, item] in items"
            :key="name"
            :class="{ active: selected === name }"
            :disabled="busy"
            :title="`${name} · ${item.label || item.type}${isBuiltin(name) ? ' · 内置只读' : ''}`"
            @click="choose(name)"
          >
            <strong>{{ name }}</strong>
            <span>{{ item.label || item.type }}</span>
            <small v-if="isBuiltin(name)" class="builtin-label">内置 · 只读</small>
          </button>
          <el-empty v-if="!items.length" description="暂无匹配类型" :image-size="48" />
        </nav>
      </aside>
      <main>
        <template v-if="current && loaded">
          <header>
            <h2>{{ draft ? (original ? '编辑参数类型' : '新增参数类型') : selected }}</h2>
            <el-tag v-if="!draft && builtinSelected" type="info" effect="plain">内置 · 只读</el-tag>
            <div v-if="draft && !readonly">
              <el-button :icon="Close" :disabled="busy" @click="confirmLeave">取消</el-button>
              <el-button :icon="Check" type="primary" :loading="busy" @click="persist()"
                >保存类型</el-button
              >
            </div>
            <div v-else-if="!readonly">
              <el-button :icon="CopyDocument" :disabled="busy" @click="edit('copy')"
                >复制</el-button
              >
              <el-button :icon="Edit" :disabled="busy || builtinSelected" @click="edit('edit')"
                >编辑</el-button
              >
              <el-button
                :icon="Delete"
                :disabled="busy || builtinSelected || references.length > 0"
                title="删除未引用类型"
                aria-label="删除未引用类型"
                @click="persist(true)"
              />
            </div>
          </header>
          <el-form v-if="draft" label-position="top" :disabled="busy">
            <PropertyDefinitionEditor
              v-model="draft"
              :locked="original !== null"
              :registry="{}"
              :type-locked="original !== null && references.length > 0"
            />
            <el-form-item label="默认值">
              <el-checkbox
                :model-value="draft.value !== undefined"
                @update:model-value="
                  draft.value = $event
                    ? draft.type === 'number'
                      ? 0
                      : draft.type === 'switch'
                        ? false
                        : ''
                    : undefined
                "
                >设置默认值</el-checkbox
              >
            </el-form-item>
            <CustomProperties v-if="draft.value !== undefined" :properties="defaultProperties" />
          </el-form>
          <template v-else
            ><p>{{ current.tooltip }}</p>
            <DocumentText :text="current.help"
          /></template>
          <section class="preview">
            <h3>控件预览</h3>
            <CustomProperties v-model:properties="preview" />
          </section>
          <section>
            <h3>配置引用（{{ references.length }}）</h3>
            <ul v-if="references.length">
              <li
                v-for="item in references"
                :key="`${item.kind}:${item.nodeName}:${item.propertyName}`"
              >
                {{ labels[item.kind] }} · {{ item.nodeLabel }} ({{ item.nodeName }}) ·
                {{ item.propertyName }}
              </li>
            </ul>
            <p v-else>无配置引用</p>
          </section>
        </template>
        <el-empty v-else-if="loaded" description="暂无参数类型" />
      </main>
    </div>
  </div>
</template>

<style scoped>
.types-editor {
  display: flex;
  flex-direction: column;
  gap: 12px;
  flex: 1;
  min-height: 0;
}
header {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.types-layout {
  display: grid;
  grid-template-columns: 280px minmax(0, 1fr);
  flex: 1;
  min-height: 0;
  border-top: 1px solid var(--el-border-color);
}
.types-sidebar {
  background: var(--ui-panel);
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
  padding: 14px 14px 0 0;
  border-right: 1px solid var(--el-border-color);
}
.types-sidebar nav {
  min-height: 0;
  overflow: auto;
  scrollbar-width: none;
}
.types-sidebar nav::-webkit-scrollbar,
main::-webkit-scrollbar {
  display: none;
  width: 0;
  height: 0;
}
.types-sidebar nav button {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 0;
  padding: 8px;
  text-align: left;
  background: none;
  border: 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
  color: var(--el-text-color-regular);
  font: inherit;
  cursor: pointer;
}
.types-sidebar nav button strong {
  flex: 0 1 45%;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  font-weight: 400;
}
.types-sidebar nav button > span {
  flex: 1 1 0;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--el-text-color-regular);
  font-size: 14px;
  font-weight: 400;
}
.types-sidebar nav button.active > span {
  color: inherit;
}
.types-sidebar nav button.active {
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}
main {
  background: var(--ui-panel);
  min-width: 0;
  overflow: auto;
  padding: 16px;
  scrollbar-width: none;
}
header {
  justify-content: space-between;
  margin-bottom: 16px;
}
header > div {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
header .el-button {
  margin: 0;
}
h2 {
  font-size: 18px;
  margin: 0;
  overflow-wrap: anywhere;
}
h3 {
  font-size: 15px;
}
section {
  border-top: 1px solid var(--el-border-color);
  margin-top: 20px;
  padding-top: 4px;
}
li,
p {
  overflow-wrap: anywhere;
}
li {
  margin: 8px 0;
}
.preview {
  max-width: 480px;
}
.builtin-label {
  flex: 0 0 auto;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
@media (max-width: 700px) {
  .types-layout {
    grid-template-columns: 220px minmax(0, 1fr);
  }
}
@media (max-width: 480px) {
  .types-layout {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: 120px minmax(0, 1fr);
  }
  .types-sidebar {
    max-height: 220px;
    padding: 8px 0;
    border-right: 0;
  }
}
</style>
