<template>
  <div class="node-details">
    <div v-if="selectionSummary" class="details-summary" :data-kind="selectionSummary.kind">
      <div class="details-summary-icon" aria-hidden="true">
        <NodeTypeIcon :icon="selectionSummary.icon" />
      </div>
      <div class="details-summary-copy">
        <div class="details-summary-heading">
          <strong class="details-summary-name" :title="selectionSummary.name">{{
            selectionSummary.name
          }}</strong>
          <span class="details-summary-number" title="画布编号">#{{ selectionSummary.id }}</span>
        </div>
        <div class="details-summary-meta">
          <span class="details-summary-type">{{ selectionSummary.type }}</span>
          <span class="details-summary-label">标识</span>
          <span class="details-summary-identifier" :title="selectionSummary.identifier">{{
            selectionSummary.identifier
          }}</span>
        </div>
      </div>
      <el-tooltip v-if="documentationTarget" content="查看文档" placement="left">
        <button
          type="button"
          class="details-summary-doc"
          aria-label="查看文档"
          @click="editorUi.openDocumentation(documentationTarget.kind, documentationTarget.name)"
        >
          <Reading />
        </button>
      </el-tooltip>
    </div>
    <div v-else class="details-empty">
      <Pointer aria-hidden="true" />
      <span class="details-empty-title">未选中节点</span>
      <span>点击画布中的节点、装饰器或服务<br />即可查看和编辑属性</span>
    </div>
    <el-scrollbar v-if="activeNode" class="node-details-scrollbar">
      <div class="node-details-content">
        <div v-if="selectedDecorator != null">
          <PropertySection title="标题与说明">
            <DetailsInput
              v-model="selectedDecorator.title"
              text="标题"
              @commit="commitDataChange"
            />
            <DetailsInput
              v-model="selectedDecorator.comment"
              text="说明"
              type="textarea"
              @commit="commitDataChange"
            />
          </PropertySection>
          <PropertySection title="执行控制" default-open>
            <DetailsInput
              v-model="selectedDecorator.forceAbortTag"
              text="强制打断标记"
              @commit="commitDataChange"
            />
            <DetailsSwitch
              v-model="selectedDecorator.inverse_check"
              text="结果取反"
              tooltip="对检查结果取反"
              @commit="commitDataChange"
            ></DetailsSwitch>
            <DetailsSwitch
              v-model="selectedDecorator.ignore_check"
              text="跳过检查"
              tooltip="进入节点时跳过检查"
              @commit="commitDataChange"
            ></DetailsSwitch>
            <DetailsSelect
              v-model="selectedDecorator.abort_mode"
              text="打断模式"
              :options="ABORT_MODE_OPTIONS"
              tooltip="打断模式"
              @commit="commitDataChange"
            ></DetailsSelect>
          </PropertySection>
          <PropertySection title="检查时间">
            <DetailsInputNumber
              v-model="selectedDecorator.first_tick_time"
              text="首次检查时间"
              suffix="毫秒"
              min="0"
              @commit="commitDataChange"
            ></DetailsInputNumber>
            <DetailsInputNumber
              v-model="selectedDecorator.time_between_tick"
              text="检查时间间隔"
              suffix="毫秒"
              min="0"
              @commit="commitDataChange"
            ></DetailsInputNumber>
            <DetailsInputNumber
              v-model="selectedDecorator.random_deviation"
              text="随机检查波动"
              tooltip="对检查时间间隔进行范围随机正负波动"
              suffix="毫秒"
              min="0"
              @commit="commitDataChange"
            ></DetailsInputNumber>
          </PropertySection>
          <PropertySection title="自定义属性" default-open>
            <CustomProperties
              v-model:properties="selectedDecorator.properties"
              @commit="commitDataChange"
            />
          </PropertySection>
        </div>

        <div v-else-if="selectedService != null">
          <PropertySection title="标题与说明">
            <DetailsInput v-model="selectedService.title" text="标题" @commit="commitDataChange" />
            <DetailsInput
              v-model="selectedService.comment"
              text="说明"
              type="textarea"
              @commit="commitDataChange"
            />
          </PropertySection>

          <PropertySection title="检查时间">
            <DetailsInputNumber
              v-model="selectedService.first_tick_time"
              text="首次检查时间"
              suffix="毫秒"
              min="0"
              @commit="commitDataChange"
            ></DetailsInputNumber>
            <DetailsInputNumber
              v-model="selectedService.time_between_tick"
              text="检查时间间隔"
              suffix="毫秒"
              min="0"
              @commit="commitDataChange"
            ></DetailsInputNumber>
            <DetailsInputNumber
              v-model="selectedService.random_deviation"
              text="随机检查波动"
              tooltip="对检查时间间隔进行范围随机正负波动"
              suffix="毫秒"
              min="0"
              @commit="commitDataChange"
            ></DetailsInputNumber>
          </PropertySection>
          <PropertySection title="自定义属性" default-open>
            <CustomProperties
              v-model:properties="selectedService.properties"
              @commit="commitDataChange"
            />
          </PropertySection>
        </div>

        <div v-else-if="activeNode != null">
          <PropertySection title="标题与说明">
            <DetailsInput v-model="activeNode.data.title" text="标题" @commit="commitDataChange" />
            <DetailsInput
              v-model="activeNode.data.comment"
              text="说明"
              type="textarea"
              @commit="commitDataChange"
            />
          </PropertySection>
          <PropertySection title="执行控制" default-open>
            <DetailsInput
              v-model="activeNode.data.forceAbortTag"
              text="强制打断标记"
              @commit="commitDataChange"
            />
            <DetailsSelect
              v-model="activeNode.data.forceResult"
              text="强制结果"
              :options="FORCE_RESULT_OPTIONS"
              tooltip="对节点结果执行操作"
              @commit="commitDataChange"
            ></DetailsSelect>
            <DetailsSwitch
              v-model="activeNode.data.nodeLoop"
              text="节点循环"
              tooltip="满足条件时重复执行自身不返回"
              @commit="commitDataChange"
            ></DetailsSwitch>
            <DetailsSwitch
              v-model="activeNode.data.cannotAbort"
              text="无法打断"
              tooltip="无法被高优先级节点打断，可以自己打断自己"
              @commit="commitDataChange"
            ></DetailsSwitch>
            <DetailsSwitch
              v-model="activeNode.data.finishOnce"
              text="单次模式"
              tooltip="有且只执行一次"
              @commit="commitDataChange"
            ></DetailsSwitch>
          </PropertySection>

          <PropertySection title="自定义属性" default-open>
            <CustomProperties
              v-model:properties="activeNode.data.properties"
              @commit="commitDataChange"
            />
          </PropertySection>
        </div>
      </div>
    </el-scrollbar>
  </div>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue'
import { Pointer, Reading } from '@element-plus/icons-vue'
import { useEditorUiStore } from '@renderer/stores/editorUiStore'
import { cloneDeep } from 'lodash-es'
import { useFlowStore } from '@renderer/stores/flowStore'
import { useSelectionStore, type NodePartTarget } from '@renderer/stores/selectionStore'
import { ABORT_MODE_OPTIONS, FORCE_RESULT_OPTIONS } from '@renderer/constants'
import {
  DetailsInput,
  DetailsInputNumber,
  DetailsSelect,
  DetailsSwitch
} from '@renderer/components'
import CustomProperties from './components/CustomProperties.vue'
import PropertySection from './components/PropertySection.vue'
import NodeTypeIcon from './components/NodeTypeIcon.vue'

const props = defineProps<{ target?: NodePartTarget }>()
const flowStore = useFlowStore()
const selectionStore = useSelectionStore()
const selectedPart = computed(() => props.target ?? selectionStore.selectedTarget)
const detailsSnapshot = ref<any>(null)
const detailsSnapshotKey = ref('')

const activeNode = computed(() => selectionStore.selectedNode)

const editorUi = useEditorUiStore()
const documentationTarget = computed(() => {
  if (selectedDecorator.value)
    return { kind: 'decorator' as const, name: selectedDecorator.value.name }
  if (selectedService.value) return { kind: 'service' as const, name: selectedService.value.name }
  if (activeNode.value?.type === 'task')
    return { kind: 'task' as const, name: activeNode.value.data.name }
  return null
})

const selectedDecorator = computed(() => {
  if (selectedPart.value?.type !== 'decorator') return null
  return (
    activeNode.value?.data?.decorators?.find(
      (item: { index: number }) => item.index === selectedPart.value?.itemIndex
    ) ?? null
  )
})

const selectedService = computed(() => {
  if (selectedPart.value?.type !== 'service') return null
  return (
    activeNode.value?.data?.services?.find(
      (item: { index: number }) => item.index === selectedPart.value?.itemIndex
    ) ?? null
  )
})

const activeDetailsTarget = computed(() => {
  if (!activeNode.value || !selectedPart.value) return null

  if (selectedDecorator.value) {
    return {
      key: `${activeNode.value.id}:decorator:${selectedDecorator.value.index}`,
      nodeId: activeNode.value.id,
      type: 'decorator' as const,
      itemIndex: selectedDecorator.value.index,
      value: selectedDecorator.value
    }
  }

  if (selectedService.value) {
    return {
      key: `${activeNode.value.id}:service:${selectedService.value.index}`,
      nodeId: activeNode.value.id,
      type: 'service' as const,
      itemIndex: selectedService.value.index,
      value: selectedService.value
    }
  }

  return {
    key: `${activeNode.value.id}:node`,
    nodeId: activeNode.value.id,
    type: 'node' as const,
    value: activeNode.value.data
  }
})

const selectionSummary = computed(() => {
  const node = activeNode.value
  if (!node) return null
  const decorator = selectedDecorator.value
  if (decorator)
    return {
      name: decorator.label || decorator.name,
      kind: 'decorator',
      icon: decorator.icon,
      identifier: decorator.name,
      type: '装饰器',
      id: flowStore.getDecoratorPriorityId(node.id, decorator.index) ?? decorator.index
    }
  const service = selectedService.value
  if (service)
    return {
      name: service.label || service.name,
      kind: 'service',
      icon: service.icon,
      identifier: service.name,
      type: '服务',
      id: flowStore.getServicePriorityId(node.id, service.index) ?? service.index
    }
  return {
    name: node.data.label || node.data.name,
    kind: node.type === 'composite' ? 'composite' : 'task',
    icon: node.data.icon,
    identifier: node.data.name,
    type: node.type === 'composite' ? '组合节点' : '任务节点',
    id: flowStore.getNodePriorityId(node.id) ?? node.id
  }
})

watch(
  () => [activeDetailsTarget.value?.key, flowStore.historyVersion],
  () => {
    resetDetailsSnapshot()
  },
  { immediate: true }
)

const commitDataChange = () => {
  const target = activeDetailsTarget.value
  if (!target) return

  const before = detailsSnapshot.value
  const after = cloneDeep(target.value)
  if (!before || JSON.stringify(before) === JSON.stringify(after)) {
    resetDetailsSnapshot()
    return
  }

  const snapshotKey = detailsSnapshotKey.value
  flowStore.recordHistoryPatch({
    label: '修改属性',
    undo: () => applyDetailsSnapshot(snapshotKey, before),
    redo: () => applyDetailsSnapshot(snapshotKey, after)
  })
  detailsSnapshot.value = cloneDeep(after)
  detailsSnapshotKey.value = target.key
}

function resetDetailsSnapshot() {
  const target = activeDetailsTarget.value
  detailsSnapshotKey.value = target?.key ?? ''
  detailsSnapshot.value = target ? cloneDeep(target.value) : null
}

function applyDetailsSnapshot(snapshotKey: string, snapshot: any) {
  const [nodeId, targetType, itemIndexText] = snapshotKey.split(':')
  const node = flowStore.getNodeById(nodeId)
  if (!node) return

  if (targetType === 'decorator') {
    const itemIndex = Number(itemIndexText)
    const item = node.data.decorators.find((decorator) => decorator.index === itemIndex)
    if (item) Object.assign(item, cloneDeep(snapshot))
    return
  }

  if (targetType === 'service') {
    const itemIndex = Number(itemIndexText)
    const item = node.data.services.find((service) => service.index === itemIndex)
    if (item) Object.assign(item, cloneDeep(snapshot))
    return
  }

  node.data = cloneDeep(snapshot)
}
</script>

<style>
.node-details {
  display: flex;
  flex-direction: column;
  background-color: var(--ui-panel);
  height: 100%;
  max-height: 100%;
  width: 100%;
  box-sizing: border-box;
  overflow: hidden;
  text-align: left;

  .details-empty {
    margin: auto;
    padding: 16px;
    text-align: center;
    color: var(--ui-text-muted);
    font-size: 12px;
    line-height: 1.7;
  }

  .details-empty svg {
    width: 26px;
    height: 26px;
    color: var(--ui-accent);
  }

  .details-empty-title {
    display: block;
    margin: 8px 0 4px;
    color: var(--ui-text-subtle);
    font-size: 14px;
  }

  .node-details-scrollbar {
    flex: 1;
    min-height: 0;
    height: 0;
  }

  .details-summary {
    --summary-accent: var(--ui-accent);
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    gap: 10px;
    padding: 12px 10px 12px 12px;
    background: linear-gradient(
      110deg,
      color-mix(in srgb, var(--summary-accent) 6%, var(--ui-panel)),
      var(--ui-panel) 78%
    );
  }

  .details-summary[data-kind='decorator'] {
    --summary-accent: var(--node-decorator-accent);
  }

  .details-summary[data-kind='service'] {
    --summary-accent: var(--node-service-accent);
  }

  .details-summary[data-kind='task'] {
    --summary-accent: var(--node-task-accent);
  }

  .details-summary-icon {
    display: grid;
    place-items: center;
    flex: 0 0 40px;
    height: 40px;
    border-radius: 6px;
    background: color-mix(in srgb, var(--summary-accent) 16%, var(--ui-panel));
    color: var(--summary-accent);
    font-size: 20px;
  }

  .details-summary-copy {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
    gap: 4px;
  }

  .details-summary-heading {
    display: flex;
    align-items: center;
    gap: 7px;
    line-height: 20px;
  }

  .details-summary-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--ui-text-strong);
    font-size: 14px;
    font-weight: 600;
  }

  .details-summary-meta {
    display: flex;
    align-items: center;
    gap: 5px;
    color: var(--ui-text-muted);
    font-size: 12px;
    line-height: 16px;
  }

  .details-summary-type {
    flex: none;
    color: var(--summary-accent);
  }

  .details-summary-number {
    flex: none;
    padding: 0 5px;
    border-radius: 3px;
    color: var(--ui-text-subtle);
    background: var(--ui-popup-hover);
    font-size: 11px;
    line-height: 16px;
    font-variant-numeric: tabular-nums;
  }

  .details-summary-label {
    flex: none;
    margin-left: 3px;
    padding-left: 8px;
    border-left: 1px solid var(--ui-border-strong);
    line-height: 12px;
  }

  .details-summary-identifier {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    user-select: text;
    font-family: Consolas, monospace;
    color: var(--ui-text-subtle);
  }

  .details-summary-doc {
    display: grid;
    place-items: center;
    flex: 0 0 28px;
    height: 28px;
    padding: 0;
    border: none;
    border-radius: 4px;
    background: var(--ui-popup);
    color: var(--summary-accent);
    cursor: pointer;
  }

  .details-summary-doc svg {
    width: 17px;
    height: 17px;
  }

  .details-summary-doc:is(:hover, :focus-visible) {
    background: var(--ui-popup-hover);
    color: var(--ui-text-bright);
  }

  .node-details-content {
    min-height: 100%;
  }

  .el-row {
    padding: 5px;
  }

  .el-input {
    width: 100%;
  }

  .el-input-number {
    width: 100%;
  }

  .el-switch {
    margin-left: 20px;
  }

  .el-select {
    width: 99%;
  }

  .el-col {
    display: flex;
    align-items: center;
  }

  .el-icon {
    padding-left: 3px;
    color: var(--trace-detail-text);
  }

  p {
    color: var(--trace-detail-text);
    font-size: 14px;
  }

  :deep(.el-input__inner),
  :deep(.el-select__placeholder),
  :deep(.el-textarea__inner) {
    font-size: 13px;
  }
}
</style>
