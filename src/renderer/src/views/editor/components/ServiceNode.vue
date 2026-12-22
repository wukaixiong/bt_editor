<template>
  <div
    class="service-node node"
    data-node-role="service"
    :data-trace-status="trace.statusFor(priorityId)"
    :data-trace-active="trace.activeFor(priorityId)"
    :title="trace.describe(priorityId, 'service')"
    :class="{ 'node-part-selected': selected }"
    @click.stop="handleClick"
    @contextmenu.prevent.stop="handleContextMenu"
  >
    <div class="node-icon" aria-hidden="true">
      <NodeTypeIcon :icon="service.icon" />
    </div>
    <div class="node-text">
      <p v-if="service.title" class="node-title">{{ service.title }}</p>
      <p class="node-label">
        {{ service.label }} <span class="node-priority">({{ priorityIdText }})</span>
      </p>
      <p v-if="service.description?.trim()" class="node-description">
        {{ util.descFormatter(service) }}
      </p>
    </div>
    <div class="node-comment">
      <el-tooltip v-if="saveValidationCount" effect="dark" placement="right">
        <span class="node-validation-badge" aria-label="保存校验错误">!</span>
        <template #content>该服务有 {{ saveValidationCount }} 项保存问题</template>
      </el-tooltip>
      <el-tooltip effect="dark" placement="right">
        <el-icon v-if="service.comment != null && service.comment != ''" size="10px"
          ><InfoFilled
        /></el-icon>
        <template #content>
          <p class="tooltip-content">{{ service.comment }}</p>
        </template>
      </el-tooltip>
    </div>
  </div>
</template>

<script setup lang="ts">
import '@renderer/assets/customNode.scss'
import { computed, type PropType } from 'vue'
import type { Service } from '@renderer/models'
import * as util from '@renderer/utils/util'
import { InfoFilled } from '@element-plus/icons-vue'
import { useTraceStore } from '@renderer/stores/traceStore'
import NodeTypeIcon from './NodeTypeIcon.vue'
import { useEditorUiStore } from '@renderer/stores/editorUiStore'
const trace = useTraceStore()
const editorUiStore = useEditorUiStore()
const props = defineProps({
  service: {
    required: true,
    type: Object as PropType<Service>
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
const priorityIdText = computed(() => props.priorityId ?? props.service.index)
const saveValidationCount = computed(
  () =>
    editorUiStore.saveValidationIssues.filter(
      (issue) =>
        issue.nodeId === props.parentNodeId &&
        issue.targetType === 'service' &&
        issue.itemIndex === props.service.index
    ).length
)

const emit = defineEmits<{
  'select-target': [
    payload: {
      nodeId: string
      targetType: 'service'
      itemIndex: number
    }
  ]
  'show-context-menu': [
    payload: {
      nodeId: string
      targetType: 'service'
      itemIndex: number
      x: number
      y: number
    }
  ]
}>()

const selectSelf = () => {
  emit('select-target', {
    nodeId: props.parentNodeId,
    targetType: 'service',
    itemIndex: props.service.index
  })
}

const handleClick = () => {
  selectSelf()
}

const handleContextMenu = (event: MouseEvent) => {
  selectSelf()
  emit('show-context-menu', {
    nodeId: props.parentNodeId,
    targetType: 'service',
    itemIndex: props.service.index,
    x: event.clientX,
    y: event.clientY
  })
}
</script>
