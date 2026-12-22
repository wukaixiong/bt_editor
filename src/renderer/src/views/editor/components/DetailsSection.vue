<script setup lang="ts">
import { useId } from 'vue'
import { ArrowRight } from '@element-plus/icons-vue'

const props = defineProps<{
  title: string
  summary?: string
  errorCount?: number
  open: boolean
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const bodyId = useId()
</script>

<template>
  <section class="details-section" :class="{ 'is-open': open }">
    <button
      type="button"
      class="details-section__header"
      :aria-expanded="open"
      :aria-controls="bodyId"
      @click="emit('update:open', !props.open)"
    >
      <el-icon class="details-section__chevron"><ArrowRight /></el-icon>
      <span class="details-section__title">{{ title }}</span>
      <span v-if="summary" class="details-section__summary" :title="summary">{{ summary }}</span>
      <span v-if="errorCount" class="details-section__error">{{ errorCount }} 个问题</span>
    </button>
    <div v-show="open" :id="bodyId" class="details-section__body">
      <slot />
    </div>
  </section>
</template>

<style scoped>
.details-section {
  flex-shrink: 0;
  overflow: hidden;
  border: 1px solid var(--ui-border-soft);
  border-radius: 4px;
  background: color-mix(in srgb, var(--ui-popup) 22%, var(--ui-panel));
}

.details-section__header {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 34px;
  padding: 8px 10px;
  border: 0;
  background: transparent;
  color: var(--ui-text-muted);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.details-section__header:hover {
  background: color-mix(in srgb, var(--ui-popup-hover) 42%, transparent);
  color: var(--ui-text-subtle);
}

.details-section__header:focus-visible {
  outline: 1px solid var(--ui-accent);
  outline-offset: -2px;
}

.details-section.is-open .details-section__header {
  border-bottom: 1px solid color-mix(in srgb, var(--ui-border-soft) 68%, transparent);
  color: var(--ui-text-subtle);
}

.details-section__chevron {
  flex: none;
  font-size: 11px;
  transition: transform 140ms ease;
}

.details-section.is-open .details-section__chevron {
  transform: rotate(90deg);
}

.details-section__title {
  flex: none;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.details-section__summary {
  min-width: 0;
  margin-left: auto;
  overflow: hidden;
  color: var(--ui-text-faint);
  font-size: 11px;
  font-weight: 400;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.details-section__error {
  flex: none;
  margin-left: auto;
  padding: 1px 6px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--el-color-danger) 16%, transparent);
  color: var(--el-color-danger);
  font-size: 10px;
  font-weight: 500;
  line-height: 1.6;
  white-space: nowrap;
}

.details-section__summary + .details-section__error {
  margin-left: 2px;
}

.details-section__body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px 11px 13px;
}
</style>
