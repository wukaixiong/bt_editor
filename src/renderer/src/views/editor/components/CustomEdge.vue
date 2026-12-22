<template>
  <BaseEdge :path="path[0]" :style="edgeStyle" />
</template>

<script lang="ts">
export default {
  inheritAttrs: false
}
</script>
<script lang="ts" setup>
import { computed } from 'vue'
import type { EdgeProps } from '@vue-flow/core'
import { BaseEdge, getBezierPath } from '@vue-flow/core'
import { useTraceStore } from '@renderer/stores/traceStore'

const props = defineProps<EdgeProps>()

const path = computed(() => getBezierPath(props))
const trace = useTraceStore()
const active = computed(() => trace.pathActiveFor(props.source, props.target))
const edgeStyle = computed(() =>
  active.value
    ? {
        stroke: 'var(--trace-running)',
        strokeWidth: 3,
        filter: 'drop-shadow(0 0 4px rgb(255 210 75 / 75%))'
      }
    : undefined
)
</script>
