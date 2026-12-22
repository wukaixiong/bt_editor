<template>
  <MiniMap
    class="tree-minimap"
    position="top-left"
    aria-label="行为树缩略图"
    mask-color="transparent"
    mask-stroke-color="var(--control-grid)"
    :mask-stroke-width="1"
    @click="moveViewport"
  >
    <template v-for="type in nodeTypes" #[`node-${type}`]="node">
      <g :transform="`translate(${node.position.x} ${node.position.y})`">
        <rect
          v-for="(card, index) in cardsById.get(node.id)"
          :key="index"
          class="tree-minimap-node"
          :data-node-role="card.role"
          :x="card.x"
          :y="card.y"
          :width="card.width"
          :height="card.height"
          :rx="card.radius"
        />
      </g>
    </template>
  </MiniMap>
</template>

<script setup lang="ts">
import { shallowRef, watch } from 'vue'
import { useVueFlow } from '@vue-flow/core'
import { MiniMap } from '@vue-flow/minimap'
import { BtNodeType } from '@renderer/constants'

interface CardBounds {
  role: string
  x: number
  y: number
  width: number
  height: number
  radius: number
}

const nodeTypes = [BtNodeType.composite, BtNodeType.task] as const
const { getNodes, viewport, viewportRef, setCenter } = useVueFlow()
const cardsById = shallowRef(new Map<string, CardBounds[]>())

function moveViewport({ event }: { event: MouseEvent }) {
  const svg = event.currentTarget
  if (!(svg instanceof SVGSVGElement)) return
  const transform = svg.getScreenCTM()
  if (!transform) return

  event.stopPropagation()
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse())
  void setCenter(point.x, point.y, {
    zoom: viewport.value.zoom,
    duration: 160,
    interpolate: 'linear'
  })
}

watch(
  [
    viewportRef,
    () =>
      getNodes.value.map(({ id, type, hidden, data }) => [
        id,
        type,
        hidden,
        data?.name,
        data?.decorators?.map(({ index }) => index),
        data?.services?.map(({ index }) => index)
      ])
  ],
  ([viewport], _previous, onCleanup) => {
    const groups = new Map<string, HTMLElement[]>()
    if (viewport) {
      for (const card of viewport.querySelectorAll<HTMLElement>('.node-parts > [data-node-role]')) {
        const id = card.closest<HTMLElement>('.vue-flow__node')?.dataset.id
        if (id === undefined) continue
        const cards = groups.get(id) ?? []
        cards.push(card)
        groups.set(id, cards)
      }
    }

    // Match the rendered cards, including variable-height attachments, without measuring on pan or zoom.
    function measureCards() {
      cardsById.value = new Map(
        [...groups].map(([id, cards]) => [
          id,
          cards.map((card) => ({
            role: card.dataset.nodeRole!,
            x: card.offsetLeft,
            y: card.offsetTop,
            width: card.offsetWidth,
            height: card.offsetHeight,
            radius: parseFloat(getComputedStyle(card).borderTopLeftRadius)
          }))
        ])
      )
    }

    const observer = new ResizeObserver(measureCards)
    for (const cards of groups.values()) {
      for (const card of cards) observer.observe(card, { box: 'border-box' })
    }
    onCleanup(() => observer.disconnect())
    measureCards()
  },
  { immediate: true, flush: 'post' }
)
</script>

<style>
.tree-minimap.vue-flow__minimap {
  background-color: rgb(0 0 0 / 5%);
  border-radius: 8px;
  line-height: 0;
  overflow: hidden;
}

.tree-minimap svg {
  cursor: crosshair;
}

.tree-minimap-node {
  fill: var(--node-accent);
  opacity: 0.4;
  shape-rendering: geometricPrecision;
}

.tree-minimap .vue-flow__minimap-mask {
  vector-effect: non-scaling-stroke;
}
</style>
