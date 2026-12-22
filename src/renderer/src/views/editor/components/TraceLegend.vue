<template>
  <el-dialog
    v-model="visible"
    title="轨迹说明"
    class="trace-legend-dialog"
    width="min(560px, calc(100vw - 32px))"
    append-to-body
  >
    <div class="trace-legend">
      <section v-for="group in groups" :key="group.title">
        <h3>{{ group.title }}</h3>
        <dl>
          <div v-for="entry in group.entries" :key="entry.label" class="trace-legend-entry">
            <dt>
              <div
                class="trace-legend-mark"
                :class="{ 'node-part-selected': entry.selected }"
                :data-trace-status="entry.status"
                :data-trace-kind="entry.check ? 'check' : undefined"
                :data-trace-active="entry.active"
                aria-hidden="true"
              >
                <TraceResultHistory :runs="entry.runs" />
              </div>
              {{ entry.label }}
            </dt>
            <dd>{{ entry.description }}</dd>
          </div>
        </dl>
      </section>
    </div>
    <template #footer>
      <el-button class="trace-legend-close" @click="visible = false">关闭</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import '@renderer/assets/customNode.scss'
import { TRACE_STATUS_LABELS } from '@renderer/utils/tracePresentation'
import type { TraceRun, TraceStatus } from '../../../../../shared/trace'
import TraceResultHistory from './TraceResultHistory.vue'

const visible = defineModel<boolean>({ required: true })

interface LegendEntry {
  label: string
  description: string
  status?: TraceStatus
  check?: boolean
  runs?: TraceRun[]
  active?: boolean
  selected?: boolean
}

const groups: { title: string; entries: LegendEntry[] }[] = [
  {
    title: '节点边框',
    entries: [
      {
        status: 'running',
        label: TRACE_STATUS_LABELS.running,
        description: '黄色实线表示节点已进入，尚未退出。'
      },
      {
        status: 'success',
        label: TRACE_STATUS_LABELS.success,
        description: '绿色实线表示节点返回成功。'
      },
      {
        status: 'failure',
        label: TRACE_STATUS_LABELS.failure,
        description: '暗红色实线表示节点返回失败。'
      },
      {
        status: 'aborted',
        label: TRACE_STATUS_LABELS.aborted,
        description: '灰色实线表示节点被打断或随行为树停止。'
      },
      {
        status: 'error',
        label: TRACE_STATUS_LABELS.error,
        description: '鲜红色实线表示执行或服务更新异常，原因见事件详情。'
      },
      {
        selected: true,
        label: '当前选中',
        description: '淡蓝外框标记当前选中的节点或附属节点。'
      }
    ]
  },
  {
    title: '辅助节点 · 左侧状态标记',
    entries: [
      {
        status: 'success',
        check: true,
        active: true,
        label: '检查通过',
        description: '左侧下方的绿色圆点表示装饰器最近一次检查通过。'
      },
      {
        status: 'failure',
        check: true,
        active: true,
        label: '检查未通过',
        description: '左侧下方的暗红色圆点表示装饰器最近一次检查未通过。'
      },
      {
        active: true,
        label: '已激活',
        description: '左侧上方的青色圆点表示装饰器监听或服务已注册，外环随呼吸节奏变粗、变细。'
      }
    ]
  },
  {
    title: '任务、组合节点 · 右侧执行标记',
    entries: [
      {
        runs: [
          { seq: 1, status: 'success' },
          { seq: 2, status: 'failure' },
          { seq: 3, status: 'success' },
          { seq: 4, status: 'failure' },
          { seq: 5, status: 'running' }
        ],
        label: '最近执行',
        description:
          '每次执行占一条，保留最近五次。新条从底部进入，越新越不透明。黄色运行中，绿色成功，暗红色失败。'
      }
    ]
  }
]
</script>

<style scoped>
:global(.trace-legend-dialog) {
  --el-dialog-bg-color: var(--ui-panel);
  --el-text-color-primary: var(--ui-text-strong);
  --el-text-color-regular: var(--ui-text-subtle);
  --el-text-color-secondary: var(--trace-aborted);
}

.trace-legend-close {
  --el-button-bg-color: var(--ui-accent-solid);
  --el-button-border-color: var(--ui-accent-solid);
  --el-button-text-color: var(--ui-text-bright);
  --el-button-hover-bg-color: var(--ui-accent-hover);
  --el-button-hover-border-color: var(--ui-accent-hover);
  --el-button-hover-text-color: var(--ui-text-bright);
}

.trace-legend {
  max-height: 60vh;
  overflow-y: auto;
  padding-inline: 24px 4px;
}

.trace-legend section + section {
  margin-top: 16px;
}

.trace-legend h3 {
  margin: 0 0 4px;
  font-size: 13px;
  color: var(--trace-aborted);
}

.trace-legend dl {
  margin: 0;
}

.trace-legend-entry {
  display: grid;
  grid-template-columns: 154px minmax(0, 1fr);
  align-items: center;
  gap: 12px;
  min-height: 38px;
  padding-block: 4px;
  border-bottom: 1px solid var(--ui-popup-border);
}

.trace-legend-entry dt {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--ui-text-strong);
}

.trace-legend-entry dd {
  margin: 0;
  color: var(--ui-text-subtle);
  overflow-wrap: anywhere;
}

.trace-legend-mark {
  flex: 0 0 42px;
  margin-inline-end: 14px;
  min-width: 0;
  min-height: 22px;
  padding: 0;
  border-radius: 6px;
}

@media (max-width: 440px) {
  .trace-legend-entry {
    grid-template-columns: minmax(0, 1fr);
    gap: 4px;
    padding-block: 8px;
  }
}
</style>
