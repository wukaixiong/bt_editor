<script setup lang="ts">
import WindowControls from '@renderer/views/editor/components/WindowControls.vue'

defineProps<{ title: string }>()
const customWindowChrome = window.api.customWindowChrome
</script>

<template>
  <div class="app-window-shell">
    <header v-if="customWindowChrome" class="app-window-titlebar">
      <span>{{ title }}</span>
      <WindowControls />
    </header>
    <div class="app-window-content"><slot /></div>
  </div>
</template>

<style scoped>
.app-window-shell {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  background: var(--el-bg-color-page);
}
.app-window-titlebar {
  display: flex;
  align-items: center;
  flex: 0 0 36px;
  padding-left: 12px;
  background: var(--ui-panel);
  color: var(--ui-text-subtle);
  font-size: 12px;
  text-align: left;
  user-select: none;
  -webkit-app-region: drag;
}
.app-window-content {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
</style>
