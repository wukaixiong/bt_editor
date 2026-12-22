<template>
  <TransitionGroup
    v-if="runs?.length"
    name="trace-run"
    tag="ul"
    class="trace-result-history"
    aria-label="最近执行状态"
  >
    <li
      v-for="(run, index) in runs"
      :key="run.seq"
      class="trace-result-pill"
      :data-trace-status="run.status"
      :aria-label="TRACE_STATUS_LABELS[run.status]"
      :style="{ '--trace-run-opacity': (index + 1) / runs.length }"
    ></li>
  </TransitionGroup>
</template>

<script setup lang="ts">
import { TRACE_STATUS_LABELS } from '@renderer/utils/tracePresentation'
import type { TraceRun } from '../../../../../shared/trace'

defineProps<{ runs?: readonly TraceRun[] }>()
</script>

<style scoped>
.trace-result-history {
  position: absolute;
  left: calc(100% + 4px);
  top: 50%;
  display: grid;
  gap: 2px;
  width: 9.6px;
  margin: 0;
  padding: 0;
  list-style: none;
  transform: translateY(-50%);
  pointer-events: none;
}

.trace-result-pill {
  height: 3.6px;
  width: 100%;
  border-radius: 3px;
  opacity: var(--trace-run-opacity);
  background: var(--trace-color);
}

.trace-run-move,
.trace-run-enter-active,
.trace-run-leave-active {
  transition:
    transform 160ms ease-out,
    opacity 160ms ease-out;
}

.trace-run-enter-from {
  transform: translateY(6px);
  opacity: 0;
}

.trace-run-leave-active {
  position: absolute;
}

.trace-run-leave-to {
  transform: translateY(-6px);
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .trace-run-move,
  .trace-run-enter-active,
  .trace-run-leave-active {
    transition: none;
  }
}
</style>
