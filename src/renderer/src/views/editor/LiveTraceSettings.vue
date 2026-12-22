<template>
  <AppWindowShell title="实时轨迹">
    <main class="live-trace-settings" aria-label="实时轨迹连接设置" @keydown.esc="cancelOnEscape">
      <el-form label-width="100px" :disabled="!ready || submitting" @submit.prevent="connect">
        <el-form-item label="连接配置">
          <div class="gateway-profile-controls">
            <el-select
              v-model="selectedGateway"
              placeholder="新建配置"
              aria-label="连接配置"
              @change="selectGateway"
            >
              <el-option
                v-for="item in gateways"
                :key="item.id"
                :label="item.name"
                :value="item.id"
              >
                <span class="gateway-option">
                  <span class="gateway-option-name">{{ item.name }}</span>
                  <el-button
                    type="primary"
                    link
                    class="gateway-default-button"
                    :aria-label="
                      item.name + ' ' + (item.id === defaultGateway ? '取消默认' : '设为默认')
                    "
                    @mousedown.prevent
                    @click.stop="toggleDefaultGateway(item)"
                  >
                    {{ item.id === defaultGateway ? '取消默认' : '设为默认' }}
                  </el-button>
                </span>
              </el-option>
            </el-select>
            <el-tooltip content="新建配置"
              ><el-button :icon="Plus" link aria-label="新建连接配置" @click="newGateway"
            /></el-tooltip>
            <el-tooltip content="保存配置"
              ><el-button :icon="Check" link aria-label="保存连接配置" @click="saveGateway()"
            /></el-tooltip>
            <el-tooltip content="删除配置"
              ><el-button
                :icon="Delete"
                link
                aria-label="删除连接配置"
                :disabled="!selectedGateway"
                @click="deleteGateway"
            /></el-tooltip>
          </div>
        </el-form-item>
        <el-form-item label="配置名称"
          ><el-input v-model="gatewayName" maxlength="80" aria-label="配置名称"
        /></el-form-item>
        <el-form-item label="网关地址"
          ><el-input v-model="connection.url" aria-label="网关地址"
        /></el-form-item>
        <el-form-item label="访问令牌"
          ><el-input
            v-model="connection.token"
            type="password"
            show-password
            autocomplete="off"
            aria-label="访问令牌"
        /></el-form-item>
        <el-form-item label="场景 ID"
          ><el-input-number
            v-model="connection.sceneId"
            :min="1"
            :precision="0"
            :max="Number.MAX_SAFE_INTEGER"
            aria-label="场景 ID"
        /></el-form-item>
        <el-form-item label="线路 ID"
          ><el-input-number
            v-model="connection.lineId"
            :min="0"
            :precision="0"
            :max="Number.MAX_SAFE_INTEGER"
            aria-label="线路 ID"
        /></el-form-item>
        <el-form-item label="怪物实例 ID"
          ><el-input
            v-model="connection.monId"
            inputmode="numeric"
            maxlength="20"
            aria-label="怪物实例 ID"
        /></el-form-item>
        <el-form-item label="采集时长"
          ><el-input-number
            v-model="connection.seconds"
            :min="1"
            :max="300"
            :precision="0"
            aria-label="采集时长"
          /><span class="live-unit">秒</span></el-form-item
        >
        <el-form-item label="录制"
          ><el-checkbox v-model="recordToFile">保存到文件</el-checkbox></el-form-item
        >
        <p v-if="formError" class="live-settings-error" role="alert">{{ formError }}</p>
        <div class="live-settings-actions">
          <el-button @click="windowApi.closeWindow()">取消</el-button>
          <el-button type="primary" native-type="submit" :icon="Connection" :loading="submitting">
            连接
          </el-button>
        </div>
      </el-form>
    </main>
  </AppWindowShell>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref, watch } from 'vue'
import AppWindowShell from '@renderer/components/AppWindowShell.vue'
import { Check, Connection, Delete, Plus } from '@element-plus/icons-vue'
import {
  isLiveTraceTargetDraft,
  validateLiveTraceOptions,
  type LiveTraceTargetDraft
} from '../../../../shared/liveTrace'

const windowApi = window.api
const ready = ref(false)
const submitting = ref(false)
interface GatewayProfile {
  id: string
  name: string
  url: string
  token: string
  target?: LiveTraceTargetDraft
}
const GATEWAY_STORAGE_KEY = 'bt-editor.live-gateways.v1'
const gateways = ref<GatewayProfile[]>([])
const selectedGateway = ref('')
const defaultGateway = ref('')
const gatewayName = ref('')
const initialTarget: LiveTraceTargetDraft = {
  sceneId: 1,
  lineId: 1,
  monId: '',
  seconds: 30,
  recordToFile: false
}
const { recordToFile: initialRecording, ...initialTargetFields } = initialTarget
const connection = reactive({
  url: 'tcp://127.0.0.1:17702',
  token: '',
  ...initialTargetFields
})
const formError = ref('')
const recordToFile = ref(initialRecording)
function validateGateway(url: string, token: string) {
  return validateLiveTraceOptions({
    id: 'profile',
    url: url.trim(),
    token,
    sceneId: 1,
    lineId: 0,
    monId: '1',
    seconds: 30
  })
}
function targetDraft(): LiveTraceTargetDraft {
  const { sceneId, lineId, monId, seconds } = connection
  return { sceneId, lineId, monId, seconds, recordToFile: recordToFile.value }
}
function applyTarget(target: LiveTraceTargetDraft) {
  connection.sceneId = target.sceneId
  connection.lineId = target.lineId
  connection.monId = target.monId
  connection.seconds = target.seconds
  recordToFile.value = target.recordToFile
}
function applyGateway(profile: GatewayProfile) {
  selectedGateway.value = profile.id
  gatewayName.value = profile.name
  connection.url = profile.url
  connection.token = profile.token
}
function selectGateway() {
  const profile = gateways.value.find((item) => item.id === selectedGateway.value)
  if (!profile) return
  applyGateway(profile)
  if (profile.target) applyTarget(profile.target)
  try {
    persistGateways(gateways.value, profile.id)
  } catch (error) {
    showGatewayError(error)
  }
}
function persistGateways(
  profiles: GatewayProfile[],
  selected: string,
  defaultId = defaultGateway.value
) {
  localStorage.setItem(GATEWAY_STORAGE_KEY, JSON.stringify({ profiles, selected, defaultId }))
}
function showGatewayError(error: unknown) {
  formError.value = error instanceof Error ? error.message : String(error)
}
function newGateway() {
  selectedGateway.value = ''
  gatewayName.value = ''
  connection.url = 'tcp://127.0.0.1:17702'
  connection.token = ''
  formError.value = ''
}
function saveGateway(action: 'save' | 'connect' = 'save'): boolean {
  formError.value = ''
  try {
    const { url, token } = validateGateway(connection.url, connection.token)
    const id = selectedGateway.value || crypto.randomUUID()
    const previous = gateways.value.find((item) => item.id === id)
    const target = action === 'connect' && previous?.target ? previous.target : targetDraft()
    const profile = { id, name: gatewayName.value.trim() || url, url, token, target }
    const profiles = [...gateways.value.filter((item) => item.id !== id), profile]
    if (profiles.length > 50) throw new Error('连接配置最多保存 50 项')
    persistGateways(profiles, id)
    gateways.value = profiles
    applyGateway(profile)
    return true
  } catch (error) {
    showGatewayError(error)
    return false
  }
}
function toggleDefaultGateway(profile: GatewayProfile) {
  const defaultId = profile.id === defaultGateway.value ? '' : profile.id
  const profiles =
    defaultId && !profile.target
      ? gateways.value.map((item) =>
          item.id === defaultId ? { ...item, target: initialTarget } : item
        )
      : gateways.value
  try {
    persistGateways(profiles, selectedGateway.value, defaultId)
    gateways.value = profiles
    defaultGateway.value = defaultId
    formError.value = ''
  } catch (error) {
    showGatewayError(error)
  }
}
function deleteGateway() {
  try {
    const profiles = gateways.value.filter((item) => item.id !== selectedGateway.value)
    const selected = profiles[0]?.id ?? ''
    const defaultId = selectedGateway.value === defaultGateway.value ? '' : defaultGateway.value
    persistGateways(profiles, selected, defaultId)
    gateways.value = profiles
    defaultGateway.value = defaultId
    newGateway()
    if (profiles[0]) {
      applyGateway(profiles[0])
      if (profiles[0].target) applyTarget(profiles[0].target)
    }
  } catch (error) {
    showGatewayError(error)
  }
}
// 旧版网关配置没有采集目标，按原有字段读取。
try {
  const raw = JSON.parse(localStorage.getItem(GATEWAY_STORAGE_KEY) || 'null')
  if (raw && Array.isArray(raw.profiles)) {
    const ids = new Set<string>()
    for (const profile of raw.profiles.slice(0, 50)) {
      try {
        if (
          !profile ||
          typeof profile.id !== 'string' ||
          ids.has(profile.id) ||
          typeof profile.name !== 'string' ||
          profile.name.length > 2048
        )
          continue
        const { url, token } = validateGateway(profile.url, profile.token)
        const target = isLiveTraceTargetDraft(profile.target) ? profile.target : undefined
        gateways.value.push({ id: profile.id, name: profile.name, url, token, target })
        ids.add(profile.id)
      } catch {
        /* 忽略损坏的单项，保留其他配置。 */
      }
    }
    selectedGateway.value = gateways.value.some((item) => item.id === raw.selected)
      ? raw.selected
      : (gateways.value[0]?.id ?? '')
    defaultGateway.value =
      gateways.value.find((item) => item.id === raw.defaultId && item.target)?.id ?? ''
  }
} catch {
  /* 本地存储不可用时仍可手动连接。 */
}

onMounted(async () => {
  try {
    const { target, error } = await windowApi.getLiveTraceSettings()
    const preferred = error
      ? undefined
      : gateways.value.find((item) => item.id === defaultGateway.value)
    const profile = preferred ?? gateways.value.find((item) => item.id === selectedGateway.value)
    if (profile) applyGateway(profile)
    const restoredTarget = preferred?.target ?? target
    if (restoredTarget) applyTarget(restoredTarget)
    formError.value = error
    ready.value = true
  } catch (error) {
    showGatewayError(error)
  }
})

watch(targetDraft, (target) => {
  if (!ready.value || !isLiveTraceTargetDraft(target)) return
  void windowApi.updateLiveTraceTarget(target).catch(showGatewayError)
})

function cancelOnEscape(event: KeyboardEvent) {
  if (!event.defaultPrevented) windowApi.closeWindow()
}

async function connect() {
  if (!ready.value || submitting.value) return
  formError.value = ''
  try {
    const options = validateLiveTraceOptions({
      ...connection,
      recordToFile: recordToFile.value,
      monId: connection.monId.trim(),
      url: connection.url.trim(),
      id: 'validate'
    })
    if (!saveGateway('connect')) return
    submitting.value = true
    await windowApi.submitLiveTraceSettings(options)
  } catch (error) {
    showGatewayError(error)
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped>
.live-trace-settings {
  box-sizing: border-box;
  height: 100%;
  padding: 24px;
  overflow: auto;
  background: var(--ui-panel);
  color: var(--ui-text);
  text-align: left;
}
.live-trace-settings :deep(.el-form-item__label),
.live-trace-settings :deep(.el-checkbox__label) {
  color: var(--ui-text);
}
.live-trace-settings :deep(input) {
  user-select: text;
}
.live-settings-actions {
  display: flex;
  justify-content: flex-end;
  padding-top: 6px;
}
.live-settings-error {
  margin: 8px 0;
  color: var(--el-color-danger);
  overflow-wrap: anywhere;
}
.live-unit {
  margin-left: 8px;
}
.gateway-profile-controls {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-width: 0;
}
.gateway-option {
  display: flex;
  align-items: center;
  gap: 8px;
}
.gateway-option-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.gateway-default-button {
  flex-shrink: 0;
  font-size: 12px;
}
.gateway-profile-controls .el-select {
  flex: 1;
  min-width: 0;
}
.gateway-profile-controls .el-button {
  margin: 0;
  flex-shrink: 0;
}
</style>
