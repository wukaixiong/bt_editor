<script setup lang="ts">
import { computed } from 'vue'
import { Plus, Delete } from '@element-plus/icons-vue'
import type { CustomProperty } from '@renderer/models'
import { PROPERTY_CONTROLS, type PropertyRegistry } from '../../../../../shared/nodeConfig'

const property = defineModel<CustomProperty>({ required: true })
const props = defineProps<{ locked: boolean; registry: PropertyRegistry; typeLocked?: boolean }>()
const effective = computed(() => ({
  ...props.registry[property.value.type || ''],
  ...property.value
}))
const controls = computed(() => [...PROPERTY_CONTROLS, ...Object.keys(props.registry)])
const resolvedType = computed(
  () => props.registry[property.value.type || '']?.type || property.value.type || 'string'
)
const numberFields = computed(() =>
  resolvedType.value === 'number'
    ? [
        { key: 'min', label: '最小值' },
        { key: 'max', label: '最大值' },
        { key: 'precision', label: '小数位数' }
      ]
    : resolvedType.value === 'string'
      ? [
          { key: 'minlength', label: '最短长度' },
          { key: 'maxlength', label: '最长长度' }
        ]
      : []
)
const options = computed(() =>
  (property.value.options ?? props.registry[property.value.type || '']?.options ?? []).map(
    (option) => {
      if (typeof option === 'string') return { label: option, value: option }
      if ('label' in option && 'value' in option)
        return { label: String(option.label), value: option.value as string | number | boolean }
      const [value, label] = Object.entries(option)[0] || ['', '']
      return { label: String(label), value }
    }
  )
)
function updateOption(index: number, key: 'label' | 'value', value: string | number | boolean) {
  const next = options.value.map((item) => ({ ...item }))
  next[index] = { ...next[index], [key]: value }
  property.value.options = next
}
function setOptionType(index: number, type: string) {
  updateOption(
    index,
    'value',
    type === 'number' ? 0 : type === 'boolean' ? false : String(options.value[index].value)
  )
}
function removeOption(index: number) {
  property.value.options = options.value.filter((_, i) => i !== index)
}
</script>

<template>
  <div class="property-fields">
    <el-form-item label="字段名"
      ><el-input v-model="property.name" :disabled="locked"
    /></el-form-item>
    <el-form-item label="显示名称"><el-input v-model="property.label" /></el-form-item>
    <el-form-item label="控件类型">
      <el-select v-model="property.type" filterable :disabled="typeLocked">
        <el-option v-for="control in controls" :key="control" :label="control" :value="control" />
      </el-select>
    </el-form-item>
    <el-form-item label="必填"
      ><el-switch
        :model-value="effective.required === true"
        @update:model-value="property.required = Boolean($event)"
    /></el-form-item>
    <el-form-item label="参数说明" class="wide"
      ><el-input v-model="property.tooltip" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }"
    /></el-form-item>
    <el-form-item label="详细说明与示例" class="wide"
      ><el-input v-model="property.help" type="textarea" :autosize="{ minRows: 2, maxRows: 10 }"
    /></el-form-item>
    <el-form-item v-for="field in numberFields" :key="field.key" :label="field.label">
      <el-input-number
        :model-value="property[field.key] == null ? undefined : Number(property[field.key])"
        @update:model-value="property[field.key] = $event ?? undefined"
      />
    </el-form-item>
    <el-form-item v-if="resolvedType === 'number'" label="单位后缀"
      ><el-input v-model="property.suffix"
    /></el-form-item>
    <template v-if="resolvedType === 'string'">
      <el-form-item label="输入形式"
        ><el-select v-model="property.inputType" clearable @clear="property.inputType = undefined"
          ><el-option label="文本" value="text" /><el-option
            label="多行"
            value="textarea" /><el-option label="密码" value="password" /></el-select
      ></el-form-item>
      <el-form-item label="占位文本"><el-input v-model="property.placeholder" /></el-form-item>
      <el-form-item label="清空按钮"
        ><el-switch
          :model-value="effective.clearable === true"
          @update:model-value="property.clearable = Boolean($event)"
      /></el-form-item>
      <el-form-item label="字数统计"
        ><el-switch
          :model-value="effective.showWordLimit === true"
          @update:model-value="property.showWordLimit = Boolean($event)"
      /></el-form-item>
      <el-form-item label="校验正则" class="wide"
        ><el-input v-model="property.pattern"
      /></el-form-item>
    </template>
    <el-form-item label="校验失败提示" class="wide"
      ><el-input v-model="property.validationMessage"
    /></el-form-item>
    <section v-if="resolvedType === 'select'" class="wide options">
      <div class="option-title">
        <strong>选项</strong
        ><el-button
          :icon="Plus"
          size="small"
          @click="property.options = [...options, { label: '', value: '' }]"
          >新增选项</el-button
        >
      </div>
      <div v-for="(option, index) in options" :key="index" class="option-row">
        <el-input
          :model-value="option.label"
          aria-label="选项名称"
          @update:model-value="updateOption(index, 'label', $event)"
        />
        <el-select
          :model-value="typeof option.value"
          aria-label="选项值类型"
          @update:model-value="setOptionType(index, $event)"
          ><el-option label="文本" value="string" /><el-option
            label="数字"
            value="number" /><el-option label="布尔" value="boolean"
        /></el-select>
        <el-input-number
          v-if="typeof option.value === 'number'"
          :model-value="option.value"
          aria-label="选项值"
          @update:model-value="updateOption(index, 'value', $event ?? 0)"
        />
        <el-switch
          v-else-if="typeof option.value === 'boolean'"
          :model-value="option.value"
          @update:model-value="updateOption(index, 'value', Boolean($event))"
        />
        <el-input
          v-else
          :model-value="String(option.value)"
          aria-label="选项值"
          @update:model-value="updateOption(index, 'value', $event)"
        />
        <el-button
          :icon="Delete"
          title="删除选项"
          aria-label="删除选项"
          @click="removeOption(index)"
        />
      </div>
    </section>
  </div>
</template>

<style scoped>
.property-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 16px;
}
.wide {
  grid-column: 1 / -1;
}
.property-fields :deep(.el-select),
.property-fields :deep(.el-input-number) {
  width: 100%;
}
.option-title {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}
.option-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 90px minmax(0, 1fr) 34px;
  gap: 8px;
  margin: 8px 0;
  align-items: center;
}
@media (max-width: 650px) {
  .property-fields {
    grid-template-columns: minmax(0, 1fr);
  }
  .option-row {
    grid-template-columns: minmax(0, 1fr) 70px;
  }
}
</style>
