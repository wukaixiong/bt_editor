<template>
  <el-scrollbar height="100%">
    <el-menu
      active-text-color="var(--ui-accent)"
      background-color="var(--ui-panel)"
      class="el-menu-vertical-demo"
      default-active="2"
      text-color="var(--ui-text-bright)"
    >
      <el-sub-menu index="1">
        <template #title>
          <NodeTypeIcon :icon="ICON_COMPOSITE" />
          <span>组合节点</span>
        </template>
        <template v-for="node in compositeCfgs" :key="node.name">
          <el-sub-menu v-if="hasSubItems(node)" :index="'composite-' + node.name">
            <template #title>
              <NodeTypeIcon :icon="node.icon" />
              <span>{{ node.label }}</span>
            </template>
            <el-menu-item
              v-for="item in node.subItem"
              :key="item.name"
              :index="'composite-' + item.name"
              @click="$emit('add-node', BtNodeType.composite, item)"
            >
              <NodeTypeIcon :icon="item.icon" />{{ item.label }}
            </el-menu-item>
          </el-sub-menu>
          <el-menu-item
            v-else
            :index="'composite-' + node.name"
            @click="$emit('add-node', BtNodeType.composite, node)"
          >
            <NodeTypeIcon :icon="node.icon" />{{ node.label }}
          </el-menu-item>
        </template>
      </el-sub-menu>

      <el-sub-menu index="2">
        <template #title>
          <NodeTypeIcon :icon="ICON_TASK" />
          <span>任务节点</span>
        </template>
        <template v-for="node in taskCfgs" :key="node.name">
          <el-sub-menu v-if="hasSubItems(node)" :index="'task-' + node.name">
            <template #title>
              <NodeTypeIcon :icon="node.icon" />
              <span>{{ node.label }}</span>
            </template>
            <el-menu-item
              v-for="item in node.subItem"
              :key="item.name"
              :index="'task-' + item.name"
              @click="$emit('add-node', BtNodeType.task, item)"
            >
              <NodeTypeIcon :icon="item.icon" />{{ item.label }}
            </el-menu-item>
          </el-sub-menu>
          <el-menu-item
            v-else
            :index="'task-' + node.name"
            @click="$emit('add-node', BtNodeType.task, node)"
          >
            <NodeTypeIcon :icon="node.icon" />{{ node.label }}
          </el-menu-item>
        </template>
      </el-sub-menu>

      <el-sub-menu v-if="canAddAttachments" index="3">
        <template #title>
          <NodeTypeIcon :icon="ICON_DECORATOR" />
          <span>装饰器</span>
        </template>
        <template v-for="menu in decoratorCfgs" :key="menu.name">
          <el-sub-menu v-if="hasSubItems(menu)" :index="'decorator-' + menu.name">
            <template #title>
              <NodeTypeIcon :icon="menu.icon" />
              <span>{{ menu.label }}</span>
            </template>
            <el-menu-item
              v-for="item in menu.subItem"
              :key="item.name"
              :index="'decorator-' + item.name"
              @click="$emit('add-decorator', item)"
            >
              <NodeTypeIcon :icon="item.icon" />{{ item.label }}
            </el-menu-item>
          </el-sub-menu>
          <el-menu-item
            v-else
            :index="'decorator-' + menu.name"
            @click="$emit('add-decorator', menu)"
          >
            <NodeTypeIcon :icon="menu.icon" />{{ menu.label }}
          </el-menu-item>
        </template>
      </el-sub-menu>

      <el-sub-menu v-if="canAddAttachments" index="4">
        <template #title>
          <NodeTypeIcon :icon="ICON_SERVICE" />
          <span>服务</span>
        </template>
        <template v-for="menu in serviceCfgs" :key="menu.name">
          <el-sub-menu v-if="hasSubItems(menu)" :index="'service-' + menu.name">
            <template #title>
              <NodeTypeIcon :icon="menu.icon" />
              <span>{{ menu.label }}</span>
            </template>
            <el-menu-item
              v-for="item in menu.subItem"
              :key="item.name"
              :index="'service-' + item.name"
              @click="$emit('add-service', item)"
            >
              <NodeTypeIcon :icon="item.icon" />{{ item.label }}
            </el-menu-item>
          </el-sub-menu>
          <el-menu-item v-else :index="'service-' + menu.name" @click="$emit('add-service', menu)">
            <NodeTypeIcon :icon="menu.icon" />{{ menu.label }}
          </el-menu-item>
        </template>
      </el-sub-menu>
    </el-menu>
  </el-scrollbar>
</template>

<script lang="ts" setup>
import {
  BtNodeType,
  ICON_COMPOSITE,
  ICON_DECORATOR,
  ICON_SERVICE,
  ICON_TASK
} from '@renderer/constants'
import type { DecoratorCfg, ItemCfg, NodeCfg, ServiceCfg } from '@renderer/models'
import { useLocalStore } from '@renderer/stores/localStore'
import { storeToRefs } from 'pinia'
import NodeTypeIcon from './components/NodeTypeIcon.vue'

defineProps<{
  canAddAttachments: boolean
}>()

defineEmits<{
  'add-node': [nodeType: BtNodeType, node: NodeCfg]
  'add-decorator': [item: DecoratorCfg]
  'add-service': [item: ServiceCfg]
}>()

const { taskCfgs, compositeCfgs, decoratorCfgs, serviceCfgs } = storeToRefs(useLocalStore())

function hasSubItems(item: ItemCfg) {
  return Array.isArray(item.subItem)
}
</script>

<style scoped>
.svg-inline--fa,
.composite-node-icon {
  margin-right: 6px;
}
</style>
