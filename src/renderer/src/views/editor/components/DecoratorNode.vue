<template>
  <div
    class="decorator-node node"
    data-node-role="decorator"
    :data-trace-status="trace.statusFor(priorityId)"
    :data-trace-active="trace.activeFor(priorityId)"
    :title="trace.describe(priorityId, 'decorator')"
    data-trace-kind="check"
    :class="{ 'node-part-selected': selected }"
    @click.stop="handleClick"
    @contextmenu.prevent.stop="handleContextMenu"
  >
    <div class="node-icon" aria-hidden="true">
      <NodeTypeIcon :icon="decorator.icon" />
    </div>
    <div class="node-text">
      <p v-if="decorator.title" class="node-title">{{ decorator.title }}</p>
      <p class="node-label">
        {{ decorator.label }} <span class="node-priority">({{ priorityIdText }})</span>
      </p>
      <p v-if="decorator.description?.trim()" class="node-description">
        {{ util.descFormatter(decorator) }}
      </p>
    </div>
    <div class="node-comment">
      <el-tooltip v-if="saveValidationCount" effect="dark" placement="right">
        <span class="node-validation-badge" aria-label="保存校验错误">!</span>
        <template #content>该装饰器有 {{ saveValidationCount }} 项保存问题</template>
      </el-tooltip>
      <el-tooltip v-if="decorator.inverse_check" effect="dark" placement="right">
        <div class="inverse-check-badge" :style="{ backgroundColor: INVERSE_CHECK_BADGE.color }">
          {{ INVERSE_CHECK_BADGE.label }}
        </div>
        <template #content>
          <p class="tooltip-content">{{ INVERSE_CHECK_BADGE.title }}</p>
        </template>
      </el-tooltip>
      <el-tooltip v-if="abortModeBadge != null" effect="dark" placement="right">
        <div class="abort-mode-badge" :style="{ backgroundColor: abortModeBadge.color }">
          {{ abortModeBadge.label }}
        </div>
        <template #content>
          <p class="tooltip-content">打断模式：{{ abortModeBadge.title }}</p>
        </template>
      </el-tooltip>
      <el-tooltip effect="dark" placement="right">
        <el-icon v-if="decorator.comment != null && decorator.comment != ''" size="10px"
          ><InfoFilled
        /></el-icon>
        <template #content>
          <p class="tooltip-content">{{ decorator.comment }}</p>
        </template>
      </el-tooltip>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, type PropType } from 'vue'
import '@renderer/assets/customNode.scss'
import { ABORT_MODE_BADGES, INVERSE_CHECK_BADGE } from '@renderer/constants'
import type { Decorator } from '@renderer/models'
import * as util from '@renderer/utils/util'
import { InfoFilled } from '@element-plus/icons-vue'
import { useTraceStore } from '@renderer/stores/traceStore'
import NodeTypeIcon from './NodeTypeIcon.vue'
import { useEditorUiStore } from '@renderer/stores/editorUiStore'

const trace = useTraceStore()
const editorUiStore = useEditorUiStore()

const props = defineProps({
  decorator: {
    required: true,
    type: Object as PropType<Decorator>
  },
  parentNodeId: {
    required: true,
    type: String
  },
  priorityId: {
    required: false,
    type: Number
  },
  selected: {
    default: false,
    type: Boolean
  }
})

const abortModeBadge = computed(() => ABORT_MODE_BADGES[props.decorator.abort_mode] ?? null)
const priorityIdText = computed(() => props.priorityId ?? props.decorator.index)
const saveValidationCount = computed(
  () =>
    editorUiStore.saveValidationIssues.filter(
      (issue) =>
        issue.nodeId === props.parentNodeId &&
        issue.targetType === 'decorator' &&
        issue.itemIndex === props.decorator.index
    ).length
)

const emit = defineEmits<{
  'select-target': [
    payload: {
      nodeId: string
      targetType: 'decorator'
      itemIndex: number
    }
  ]
  'show-context-menu': [
    payload: {
      nodeId: string
      targetType: 'decorator'
      itemIndex: number
      x: number
      y: number
    }
  ]
}>()

const selectSelf = () => {
  emit('select-target', {
    nodeId: props.parentNodeId,
    targetType: 'decorator',
    itemIndex: props.decorator.index
  })
}

const handleClick = () => {
  selectSelf()
}

const handleContextMenu = (event: MouseEvent) => {
  selectSelf()
  emit('show-context-menu', {
    nodeId: props.parentNodeId,
    targetType: 'decorator',
    itemIndex: props.decorator.index,
    x: event.clientX,
    y: event.clientY
  })
}
</script>
