<template>
  <div v-for="item in properties" :key="item.name">
    <DetailsInputNumber
      v-if="item.type === 'number'"
      :model-value="getNumberValue(item)"
      :text="item.name"
      :tooltip="item.tooltip || item.help"
      :min="toStringValue(item.min)"
      :max="toStringValue(item.max)"
      :precision="toStringValue(item.precision)"
      :suffix="item.suffix"
      @update:model-value="setPropertyValue(item, $event)"
      @commit="emit('commit')"
    />
    <DetailsSelect
      v-else-if="item.type === 'select'"
      :model-value="getSelectValue(item)"
      :options="item.options"
      :text="item.name"
      :tooltip="item.tooltip || item.help"
      @update:model-value="setPropertyValue(item, $event)"
      @commit="emit('commit')"
    />
    <DetailsSwitch
      v-else-if="item.type === 'switch'"
      :model-value="getBooleanValue(item)"
      :text="item.name"
      :tooltip="item.tooltip || item.help"
      @update:model-value="setPropertyValue(item, $event)"
      @commit="emit('commit')"
    />
    <DetailsInput
      v-else
      :model-value="getStringValue(item)"
      :text="item.name"
      :type="item.inputType"
      :tooltip="item.tooltip || item.help"
      :placeholder="item.placeholder"
      :clearable="item.clearable"
      :maxlength="item.maxlength"
      :minlength="item.minlength"
      :show-word-limit="item.showWordLimit"
      :autosize="item.autosize"
      :rows="item.rows"
      @update:model-value="setPropertyValue(item, $event)"
      @commit="emit('commit')"
    />
    <p v-if="validationErrors[item.name]" class="property-error" role="alert">
      {{ validationErrors[item.name] }}
    </p>
  </div>
</template>

<script lang="ts" setup>
import {
  DetailsInput,
  DetailsInputNumber,
  DetailsSelect,
  DetailsSwitch
} from '@renderer/components'
import type { CustomProperty } from '@renderer/models'
import { computed } from 'vue'
import { getPropertyValidationError } from '@renderer/domain/propertyValidation'

const properties = defineModel<CustomProperty[]>('properties')
const emit = defineEmits<{
  commit: []
}>()

const validationErrors = computed(() =>
  Object.fromEntries(
    (properties.value || []).map((property) => [
      property.name,
      getPropertyValidationError(property)
    ])
  )
)

function getNumberValue(property: CustomProperty) {
  return typeof property.value === 'number' ? property.value : Number(property.value ?? 0)
}

function getStringValue(property: CustomProperty) {
  return property.value == null ? '' : String(property.value)
}

function getBooleanValue(property: CustomProperty) {
  return property.value === true
}

function getSelectValue(property: CustomProperty) {
  return typeof property.value === 'number' || typeof property.value === 'boolean'
    ? property.value
    : getStringValue(property)
}

function setPropertyValue(property: CustomProperty, value: CustomProperty['value']) {
  property.value = value
}

function toStringValue(value: unknown) {
  return value == null ? undefined : String(value)
}
</script>

<style scoped>
.property-error {
  color: var(--el-color-danger);
  font-size: 12px;
  margin: 4px 0 8px;
  overflow-wrap: anywhere;
}
</style>
