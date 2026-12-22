<script setup lang="ts">
import { computed } from 'vue'
import { renderDocumentMarkdown } from '@renderer/utils/documentMarkdown'
const props = defineProps<{ text?: string }>()
const html = computed(() => renderDocumentMarkdown(props.text || ''))
</script>

<template><div class="document-text" v-html="html" /></template>

<style scoped>
.document-text {
  overflow-wrap: anywhere;
  line-height: 1.7;
  font-size: 14px;
  font-weight: 400;
}
.document-text :deep(p),
.document-text :deep(li),
.document-text :deep(pre) {
  font-size: inherit;
  font-weight: 400;
}
.document-text :deep(p) {
  margin: 0 0 10px;
}
.document-text :deep(h1),
.document-text :deep(h2),
.document-text :deep(h3) {
  font-size: 15px;
  margin: 16px 0 8px;
}
.document-text :deep(pre) {
  white-space: pre-wrap;
  padding: 10px;
  background: var(--el-fill-color);
  overflow-wrap: anywhere;
}
.document-text :deep(table) {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
}
.document-text :deep(th),
.document-text :deep(td) {
  padding: 7px;
  border: 1px solid var(--el-border-color);
  text-align: left;
}
.document-text :deep(code) {
  color: var(--el-color-primary);
}
</style>
