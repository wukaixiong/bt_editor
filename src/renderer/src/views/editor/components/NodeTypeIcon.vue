<template>
  <svg
    v-if="isBuiltInIcon"
    class="node-type-icon"
    :data-icon="icon"
    viewBox="0 0 32 28"
    width="1.55em"
    height="1.35em"
    fill="none"
    stroke="currentColor"
    stroke-width="2.2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <template v-if="icon === ICON_SELECTOR">
      <path class="branches" d="M16 8.5V19M5 19v-7h22v7" />
      <path class="succeeded" d="m13 3.8 2 2 4-4M13 24l2 2 4-4" />
      <path class="failed" d="m2.75 21.75 4.5 4.5m0-4.5-4.5 4.5" />
      <circle class="unvisited" cx="27" cy="24" r="2.4" />
    </template>
    <template v-else-if="icon === ICON_SEQUENCE">
      <path class="branches" d="M16 8.5V19M5 19v-7h22v7" />
      <path class="succeeded" d="m2 24 2 2 4-4m6 2 2 2 4-4" />
      <path class="failed" d="m13.75 1.75 4.5 4.5m0-4.5-4.5 4.5m11 16 4.5 4.5m0-4.5-4.5 4.5" />
    </template>
    <template v-else-if="icon === ICON_PARALLEL">
      <path class="parallel-root" d="M16 4v6M6 10h20" />
      <path class="parallel-left" d="M6 10v12" />
      <path class="parallel-right" d="M26 10v12" />
      <circle class="parallel-root" cx="16" cy="4" r="2.3" />
      <circle class="parallel-left" cx="6" cy="24" r="1.8" />
      <circle class="parallel-right" cx="26" cy="24" r="1.8" />
    </template>
    <template v-else-if="icon === ICON_TASK">
      <circle class="task-ring" cx="16" cy="14" r="10.5" />
      <path class="task-play" d="m14 9 7 5-7 5z" />
    </template>
    <template v-else-if="icon === ICON_DECORATOR">
      <path class="decorator-shape" d="M4 5h24L19 15v7l-6 3v-10z" />
      <path class="decorator-check" d="m12 10 2 2 4-4" />
    </template>
    <template v-else-if="icon === ICON_SERVICE">
      <rect class="service-node" x="3.5" y="6" width="15" height="16" rx="2.5" />
      <path class="service-node-detail" d="M7 10h8M7 14h5M7 18h7" />
      <path
        class="service-gear"
        d="M21 6.5h2l.5 2a6.2 6.2 0 0 1 1.4.8l1.8-.8 1.4 1.4-.8 1.8a6.2 6.2 0 0 1 .8 1.4l2 .5v2l-2 .5a6.2 6.2 0 0 1-.8 1.4l.8 1.8-1.4 1.4-1.8-.8a6.2 6.2 0 0 1-1.4.8l-.5 2h-2l-.5-2a6.2 6.2 0 0 1-1.4-.8l-1.8.8-1.4-1.4.8-1.8a6.2 6.2 0 0 1-.8-1.4l-2-.5v-2l2-.5a6.2 6.2 0 0 1 .8-1.4l-.8-1.8 1.4-1.4 1.8.8a6.2 6.2 0 0 1 1.4-.8z"
      />
      <circle class="service-gear-hole" cx="22" cy="14.6" r="2.3" />
    </template>
    <template v-else>
      <path class="branches" d="M16 3v6m0 0L7 15m9-6 9 6M7 15v9m9-9v9m9-9v9" />
      <circle class="branches" cx="16" cy="3" r="2" />
      <circle class="branches" cx="7" cy="24" r="2" />
      <circle class="branches" cx="16" cy="24" r="2" />
      <circle class="branches" cx="25" cy="24" r="2" />
    </template>
  </svg>
  <font-awesome-icon v-else :icon="icon" />
</template>

<script setup lang="ts">
import {
  ICON_COMPOSITE,
  ICON_DECORATOR,
  ICON_PARALLEL,
  ICON_SELECTOR,
  ICON_SEQUENCE,
  ICON_SERVICE,
  ICON_TASK
} from '@renderer/constants/icons'
import { computed } from 'vue'

const props = defineProps<{ icon: string }>()
const isBuiltInIcon = computed(() =>
  new Set([
    ICON_COMPOSITE,
    ICON_DECORATOR,
    ICON_PARALLEL,
    ICON_SELECTOR,
    ICON_SEQUENCE,
    ICON_SERVICE,
    ICON_TASK
  ]).has(props.icon)
)
</script>

<style scoped>
.node-type-icon {
  flex-shrink: 0;
  vertical-align: -0.2em;
}

.branches,
.parallel-root,
.task-ring,
.service-node,
.service-node-detail {
  stroke: var(--trace-legend-icon);
}
.succeeded,
.task-play,
.decorator-check,
.parallel-left,
.service-gear,
.service-gear-hole {
  stroke: var(--trace-success-icon);
}
.task-play {
  fill: var(--trace-success-icon);
}
.failed {
  stroke: var(--trace-error-icon);
}
.unvisited {
  stroke: var(--trace-neutral-icon);
}
.parallel-right {
  stroke: var(--trace-parallel-icon);
}
.decorator-shape {
  stroke: var(--trace-decorator-icon);
}
</style>
