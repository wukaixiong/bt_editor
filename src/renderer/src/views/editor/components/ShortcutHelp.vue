<template>
  <teleport to="body">
    <div v-if="visible" class="shortcut-overlay" @click.self="$emit('close')">
      <div class="shortcut-panel">
        <div class="panel-header">
          <span class="panel-title">键盘快捷键</span>
          <button class="panel-close" @click="$emit('close')">&times;</button>
        </div>

        <div class="panel-body">
          <div v-for="group in shortcutGroups" :key="group.name" class="shortcut-group">
            <div class="group-title">{{ group.name }}</div>
            <div
              v-for="item in group.items"
              :key="`${group.name}:${item.label}`"
              class="shortcut-row"
            >
              <span class="shortcut-label">{{ item.label }}</span>
              <span class="shortcut-keys">
                <kbd v-for="(key, i) in item.keys" :key="i">{{ key }}</kbd>
              </span>
            </div>
          </div>
        </div>

        <div class="panel-footer">
          <span>按 <kbd>Esc</kbd> 或 <kbd>?</kbd> 关闭</span>
        </div>
      </div>
    </div>
  </teleport>
</template>

<script lang="ts" setup>
import { onBeforeUnmount, watch } from 'vue'

const props = defineProps<{
  visible: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    emit('close')
  }
}

watch(
  () => props.visible,
  (val) => {
    if (val) {
      document.addEventListener('keydown', onKeydown)
    } else {
      document.removeEventListener('keydown', onKeydown)
    }
  }
)

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown)
})

interface ShortcutItem {
  label: string
  keys: string[]
}

interface ShortcutGroup {
  name: string
  items: ShortcutItem[]
}

const shortcutGroups: ShortcutGroup[] = [
  {
    name: '文件',
    items: [{ label: '保存', keys: ['Ctrl', 'S'] }]
  },
  {
    name: '编辑',
    items: [
      { label: '撤销', keys: ['Ctrl', 'Z'] },
      { label: '重做', keys: ['Ctrl', 'Y'] },
      { label: '复制选中', keys: ['Ctrl', 'C'] },
      { label: '粘贴', keys: ['Ctrl', 'V'] },
      { label: '删除选中', keys: ['Delete'] }
    ]
  },
  {
    name: '视图',
    items: [{ label: '整理布局', keys: ['Ctrl', 'L'] }]
  },
  {
    name: '通用',
    items: [{ label: '显示快捷键', keys: ['?'] }]
  }
]
</script>

<style scoped>
.shortcut-overlay {
  position: fixed;
  inset: 0;
  z-index: 10000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.55);
}

.shortcut-panel {
  width: 420px;
  max-width: 90vw;
  max-height: 80vh;
  display: flex;
  flex-direction: column;
  background: var(--ui-popup);
  border: 1px solid var(--ui-popup-border);
  border-radius: 0;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.6);
  color: var(--ui-text);
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px 12px;
  border-bottom: 1px solid var(--ui-popup-border);
}

.panel-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--ui-text-subtle);
}

.panel-close {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--ui-text-muted);
  font-size: 18px;
  cursor: pointer;
}

.panel-close:hover {
  background: var(--ui-popup-border);
  color: var(--ui-text-bright);
}

.panel-body {
  padding: 8px 20px 16px;
  overflow-y: auto;
}

.shortcut-group {
  margin-top: 14px;
}

.group-title {
  margin-bottom: 8px;
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--ui-text-muted);
}

.shortcut-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 0;
  border-bottom: 1px solid var(--ui-popup-alt);
}

.shortcut-row:last-child {
  border-bottom: none;
}

.shortcut-label {
  font-size: 13px;
  color: var(--ui-text);
}

.shortcut-keys {
  display: flex;
  gap: 4px;
}

kbd {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  height: 22px;
  padding: 0 6px;
  border: 1px solid var(--ui-border-strong);
  border-radius: 3px;
  background: var(--ui-popup-alt);
  color: var(--ui-text-subtle);
  font-size: 11px;
  font-family: inherit;
  line-height: 1;
}

.panel-footer {
  padding: 10px 20px;
  border-top: 1px solid var(--ui-popup-border);
  font-size: 12px;
  color: var(--ui-text-faint);
  text-align: center;
}

.panel-footer kbd {
  font-size: 11px;
}
</style>
