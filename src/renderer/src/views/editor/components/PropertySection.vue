<template>
  <details class="property-section" :open="isOpen" @toggle="rememberOpenState">
    <summary class="property-section-header">
      <font-awesome-icon icon="chevron-right" class="property-section-arrow" />
      <span>{{ title }}</span>
    </summary>
    <div class="property-section-body"><slot /></div>
  </details>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'

const props = withDefaults(defineProps<{ title: string; defaultOpen?: boolean }>(), {
  defaultOpen: false
})
const storageKey = `bt-editor:property-section:${encodeURIComponent(props.title)}`
const isOpen = ref(readOpenState())

function readOpenState() {
  try {
    const saved = window.localStorage.getItem(storageKey)
    return saved === null ? props.defaultOpen : saved === 'true'
  } catch {
    return props.defaultOpen
  }
}

function rememberOpenState(event: Event) {
  isOpen.value = (event.currentTarget as HTMLDetailsElement).open
}

watch(isOpen, (open) => {
  try {
    window.localStorage.setItem(storageKey, String(open))
  } catch {
    // The expanded state still works for this session when storage is unavailable.
  }
})
</script>

<style scoped>
.property-section {
  border-top: 1px solid var(--ui-border-soft);
}

.property-section-header {
  display: flex;
  align-items: center;
  min-height: 29px;
  gap: 7px;
  padding: 0 8px;
  list-style: none;
  background: var(--ui-popup);
  color: var(--ui-text-strong);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  user-select: none;
}

.property-section-header::-webkit-details-marker {
  display: none;
}

.property-section-header:hover {
  background: var(--ui-popup-alt);
}

.property-section-header:focus-visible {
  outline: 1px solid var(--ui-accent);
  outline-offset: -1px;
}

.property-section-arrow {
  width: 9px;
  height: 9px;
  flex-shrink: 0;
  color: var(--ui-text-muted);
}

.property-section[open] .property-section-arrow {
  transform: rotate(90deg);
}

.property-section-body {
  padding: 4px 7px 11px;
}
</style>
