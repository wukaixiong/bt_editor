<template>
  <div class="node-parts" @contextmenu.prevent.stop="handleContextMenu">
    <Handle class="tree-link-handle" type="source" :position="Position.Top" title="连接父节点" />
    <DecoratorNode
      v-for="decorator in props.data.decorators"
      :key="decorator.index"
      :decorator="decorator"
      :parent-node-id="props.id"
      :priority-id="flowStore.getDecoratorPriorityId(props.id, decorator.index)"
      :selected="isTargetSelected('decorator', decorator.index)"
      @select-target="handleSelectTarget"
      @show-context-menu="handleChildContextMenu"
    />
    <ServiceNode
      v-for="service in props.data.services"
      :key="service.index"
      :service="service"
      :parent-node-id="props.id"
      :priority-id="flowStore.getServicePriorityId(props.id, service.index)"
      :selected="isTargetSelected('service', service.index)"
      @select-target="handleSelectTarget"
      @show-context-menu="handleChildContextMenu"
    />
    <div
      class="task-node node"
      data-node-role="task"
      :data-trace-status="trace.outlineFor(priorityIdText)"
      :title="trace.describe(priorityIdText)"
      :class="{ 'node-part-selected': isTargetSelected('node') }"
      @click="handleNodeClick"
    >
      <TraceResultHistory :runs="trace.runsFor(priorityIdText)" />
      <div class="node-icon" aria-hidden="true">
        <NodeTypeIcon :icon="props.data.icon" />
      </div>
      <div class="node-text">
        <p v-if="props.data.title" class="node-title">{{ props.data.title }}</p>
        <p class="node-label">
          {{ props.data.label }} <span class="node-priority">({{ priorityIdText }})</span>
        </p>
        <p v-if="props.data.description?.trim()" class="node-description">
          {{ util.descFormatter(props.data) }}
        </p>
      </div>
      <div class="node-comment">
        <el-tooltip v-if="saveValidationCount" effect="dark" placement="right">
          <span class="node-validation-badge" aria-label="保存校验错误">!</span>
          <template #content>该节点有 {{ saveValidationCount }} 项保存问题</template>
        </el-tooltip>
        <el-tooltip v-if="props.data.nodeLoop" effect="dark" placement="right">
          <div class="node-loop-badge" :style="{ backgroundColor: NODE_LOOP_BADGE.color }">
            {{ NODE_LOOP_BADGE.label }}
          </div>
          <template #content>
            <p class="tooltip-content">{{ NODE_LOOP_BADGE.title }}</p>
          </template>
        </el-tooltip>
        <el-tooltip v-if="props.data.finishOnce" effect="dark" placement="right">
          <div class="finish-once-badge" :style="{ backgroundColor: FINISH_ONCE_BADGE.color }">
            {{ FINISH_ONCE_BADGE.label }}
          </div>
          <template #content>
            <p class="tooltip-content">{{ FINISH_ONCE_BADGE.title }}</p>
          </template>
        </el-tooltip>
        <el-tooltip v-if="forceResultBadge != null" effect="dark" placement="right">
          <div class="force-result-badge" :style="{ backgroundColor: forceResultBadge.color }">
            {{ forceResultBadge.label }}
          </div>
          <template #content>
            <p class="tooltip-content">{{ forceResultBadge.title }}</p>
          </template>
        </el-tooltip>
        <el-tooltip effect="dark" placement="right">
          <el-icon v-if="props.data.comment != null && props.data.comment != ''" size="10px"
            ><InfoFilled
          /></el-icon>
          <template #content>
            <p class="tooltip-content">{{ props.data.comment }}</p>
          </template>
        </el-tooltip>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import '@renderer/assets/customNode.scss'
import { computed } from 'vue'
import { Handle, Position } from '@vue-flow/core'
import type { NodeProps } from '@vue-flow/core'
import { FINISH_ONCE_BADGE, FORCE_RESULT_BADGES, NODE_LOOP_BADGE } from '@renderer/constants'
import type { BtNodeData } from '@renderer/models'
import { useFlowStore } from '@renderer/stores/flowStore'
import { useTraceStore } from '@renderer/stores/traceStore'
import { useEditorUiStore } from '@renderer/stores/editorUiStore'
import DecoratorNode from './DecoratorNode.vue'
import ServiceNode from './ServiceNode.vue'
import NodeTypeIcon from './NodeTypeIcon.vue'
import TraceResultHistory from './TraceResultHistory.vue'
import * as util from '@renderer/utils/util'
import { InfoFilled } from '@element-plus/icons-vue'

interface NodePartTarget {
  type: 'node' | 'decorator' | 'service'
  itemIndex?: number
}

const props = defineProps<
  NodeProps<BtNodeData, object> & {
    selectedTarget?: NodePartTarget | null
  }
>()
const flowStore = useFlowStore()
const trace = useTraceStore()
const editorUiStore = useEditorUiStore()
const saveValidationCount = computed(
  () =>
    editorUiStore.saveValidationIssues.filter(
      (issue) => issue.nodeId === props.id && (!issue.targetType || issue.targetType === 'node')
    ).length
)
const forceResultBadge = computed(() => FORCE_RESULT_BADGES[props.data.forceResult] ?? null)
const priorityIdText = computed(() => flowStore.getNodePriorityId(props.id) ?? props.id)
const emit = defineEmits<{
  'select-target': [
    payload: {
      nodeId: string
      targetType: 'node' | 'decorator' | 'service'
      itemIndex?: number
    }
  ]
  'show-context-menu': [
    payload: {
      nodeId: string
      targetType: 'node' | 'decorator' | 'service'
      itemIndex?: number
      x: number
      y: number
    }
  ]
}>()

const isTargetSelected = (targetType: 'node' | 'decorator' | 'service', itemIndex?: number) => {
  const selectedTarget = props.selectedTarget
  if (selectedTarget) {
    return selectedTarget.type === targetType && selectedTarget.itemIndex === itemIndex
  }

  return targetType === 'node' && props.selected
}

const handleNodeClick = () => {
  handleSelectTarget({
    nodeId: props.id,
    targetType: 'node'
  })
}

const handleSelectTarget = (payload: {
  nodeId: string
  targetType: 'node' | 'decorator' | 'service'
  itemIndex?: number
}) => {
  emit('select-target', payload)
}

const handleContextMenu = (event: MouseEvent) => {
  handleNodeClick()
  emit('show-context-menu', {
    nodeId: props.id,
    targetType: 'node',
    x: event.clientX,
    y: event.clientY
  })
}

const handleChildContextMenu = (payload: {
  nodeId: string
  targetType: 'decorator' | 'service'
  itemIndex: number
  x: number
  y: number
}) => {
  emit('show-context-menu', payload)
}
</script>
