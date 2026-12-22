<template>
  <div class="window-controls">
    <button class="window-btn" title="最小化" @click="handleMinimize">
      <svg width="10" height="10" viewBox="0 0 10 10">
        <rect y="4" width="10" height="1" fill="currentColor" />
      </svg>
    </button>
    <button class="window-btn" title="最大化" @click="handleMaximize">
      <svg v-if="isMaximized" width="10" height="10" viewBox="0 0 10 10">
        <rect
          x="1"
          y="2"
          width="7"
          height="7"
          fill="none"
          stroke="currentColor"
          stroke-width="1.1"
        />
        <rect
          x="2.5"
          y="0.5"
          width="7"
          height="7"
          fill="var(--ui-panel)"
          stroke="currentColor"
          stroke-width="1.1"
        />
      </svg>
      <svg v-else width="10" height="10" viewBox="0 0 10 10">
        <rect
          x="1"
          y="1"
          width="8"
          height="8"
          fill="none"
          stroke="currentColor"
          stroke-width="1.1"
        />
      </svg>
    </button>
    <button class="window-btn window-btn-close" title="关闭" @click="handleClose">
      <svg width="10" height="10" viewBox="0 0 10 10">
        <line x1="1.5" y1="1.5" x2="8.5" y2="8.5" stroke="currentColor" stroke-width="1.2" />
        <line x1="8.5" y1="1.5" x2="1.5" y2="8.5" stroke="currentColor" stroke-width="1.2" />
      </svg>
    </button>
  </div>
</template>

<script lang="ts" setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'

const isMaximized = ref(false)

async function syncMaximized() {
  isMaximized.value = await window.api.isMaximized()
}

onMounted(() => {
  void syncMaximized()
  window.addEventListener('resize', syncMaximized)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', syncMaximized)
})

function handleMinimize() {
  window.api.minimizeWindow()
}

function handleMaximize() {
  window.api.maximizeWindow()
  window.setTimeout(() => void syncMaximized(), 100)
}

function handleClose() {
  window.api.closeWindow()
}
</script>

<style scoped>
.window-controls {
  display: flex;
  align-items: stretch;
  flex-shrink: 0;
  margin-left: auto;
  height: 100%;
  -webkit-app-region: no-drag;
}

.window-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 100%;
  border: none;
  border-radius: 0;
  background: transparent;
  color: var(--ui-text);
  cursor: pointer;
  transition: background 0.15s;
}

.window-btn:hover {
  background: var(--ui-border-soft);
}

.window-btn-close:hover {
  background: var(--control-close-hover);
  color: var(--ui-text-bright);
}
</style>
