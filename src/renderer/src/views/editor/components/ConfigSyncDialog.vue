<script setup lang="ts">
import { computed } from 'vue'
import type { ConfigSyncPlan } from '@renderer/infrastructure/configSync'

const props = defineProps<{
  visible: boolean
  plan: ConfigSyncPlan | null
}>()

const emit = defineEmits<{
  'update:visible': [value: boolean]
  apply: []
  defer: []
}>()

const MAX_VISIBLE_CHANGES = 50
const visibleChanges = computed(() => props.plan?.changes.slice(0, MAX_VISIBLE_CHANGES) ?? [])
const hiddenChangeCount = computed(() =>
  Math.max(0, (props.plan?.changes.length ?? 0) - visibleChanges.value.length)
)

function handleVisible(value: boolean) {
  if (value) emit('update:visible', true)
  else emit('defer')
}
</script>

<template>
  <el-dialog
    :model-value="visible"
    title="同步节点配置"
    width="min(680px, calc(100vw - 32px))"
    append-to-body
    :close-on-click-modal="false"
    @update:model-value="handleVisible"
  >
    <div v-if="plan" class="config-sync-content">
      <p class="config-sync-intro">
        工程配置已更新。应用后会用新定义刷新当前已打开的行为树，并保留同名参数的现有值；空参数会保持为空，不会自动套用“新建节点”的默认值。
      </p>
      <div class="config-sync-summary" aria-label="配置变化摘要">
        <el-tag effect="plain">涉及 {{ plan.summary.changedItems }} 项</el-tag>
        <el-tag v-if="plan.summary.addedProperties" type="warning" effect="plain"
          >新增参数 {{ plan.summary.addedProperties }}</el-tag
        >
        <el-tag v-if="plan.summary.issues" type="warning" effect="plain"
          >待检查 {{ plan.summary.issues }}</el-tag
        >
        <el-tag v-if="plan.summary.retainedProperties" type="info" effect="plain"
          >保留旧参数 {{ plan.summary.retainedProperties }}</el-tag
        >
      </div>
      <div class="config-sync-list">
        <article v-for="change in visibleChanges" :key="change.key" class="config-sync-change">
          <header>
            <strong>{{ change.label }}</strong>
            <el-tag v-if="change.missingDefinition" type="danger" size="small" effect="plain"
              >配置缺失</el-tag
            >
            <el-tag v-else-if="change.issues.length" type="warning" size="small" effect="plain"
              >需检查</el-tag
            >
            <el-tag v-else type="info" size="small" effect="plain">待同步</el-tag>
          </header>
          <p v-if="change.metadataChanged || change.changedProperties.length">
            名称、图标、说明或参数定义已更新{{
              change.changedProperties.length ? `：${change.changedProperties.join('、')}` : '。'
            }}
          </p>
          <p v-if="change.addedProperties.length" class="config-sync-added">
            新增参数：{{ change.addedProperties.join('、') }}（初始为空）
          </p>
          <p v-if="change.retainedProperties.length" class="config-sync-retained">
            配置中已不存在，原值将保留：{{ change.retainedProperties.join('、') }}
          </p>
          <ul v-if="change.issues.length" class="config-sync-issues">
            <li
              v-for="(issue, index) in change.issues"
              :key="`${issue.code}:${issue.propertyName}:${index}`"
            >
              {{ issue.message }}
            </li>
          </ul>
        </article>
      </div>
      <p v-if="hiddenChangeCount" class="config-sync-more">
        还有 {{ hiddenChangeCount }} 项变化未在此展开，应用后会全部生效。
      </p>
      <p class="config-sync-note">
        选择“稍后处理”不会修改当前树，画布上方会保留同步入口。不需要确认的说明、展示或定义变化会直接同步，不弹出本窗口。
      </p>
    </div>
    <template #footer>
      <div class="config-sync-footer">
        <span
          >同步会刷新配置基线，不作为可撤销步骤；现有编辑的撤销/重做会按新配置重建展示信息。</span
        >
        <div>
          <el-button @click="emit('defer')">稍后处理</el-button>
          <el-button type="primary" :disabled="!plan" @click="emit('apply')"
            >应用到当前树</el-button
          >
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.config-sync-content {
  text-align: left;
  color: var(--el-text-color-regular);
  line-height: 1.6;
}
.config-sync-intro,
.config-sync-note,
.config-sync-more {
  margin: 0 0 12px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.config-sync-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}
.config-sync-list {
  max-height: 340px;
  overflow: auto;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
}
.config-sync-change {
  padding: 10px 12px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.config-sync-change:last-child {
  border-bottom: 0;
}
.config-sync-change header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.config-sync-change header strong {
  overflow-wrap: anywhere;
}
.config-sync-change p {
  margin: 6px 0 0;
  font-size: 13px;
  overflow-wrap: anywhere;
}
.config-sync-change .config-sync-added {
  color: var(--el-color-warning-dark-2);
}
.config-sync-change .config-sync-retained {
  color: var(--el-text-color-secondary);
}
.config-sync-issues {
  margin: 6px 0 0;
  padding-left: 20px;
  color: var(--el-color-danger);
  font-size: 13px;
}
.config-sync-note {
  margin: 12px 0 0;
}
.config-sync-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  text-align: left;
}
.config-sync-footer > span {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.config-sync-footer > div {
  display: flex;
  flex-shrink: 0;
  gap: 8px;
}
@media (max-width: 560px) {
  .config-sync-footer {
    align-items: flex-end;
    flex-direction: column;
  }
}
</style>
