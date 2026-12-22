import { ref, type Ref } from 'vue'
import { defineStore } from 'pinia'
import type { DecoratorCfg, NodeCfg, ServiceCfg } from '@renderer/models'
import {
  loadWorkspaceConfigs as readWorkspaceConfigs,
  type WorkspaceConfigs
} from '@renderer/infrastructure/configLoader'

export const useLocalStore = defineStore('config', () => {
  const workSpace: Ref<string> = ref('')
  const btFilePath: Ref<string> = ref('')
  const btFileHash: Ref<string> = ref('')
  const compositeCfgs: Ref<NodeCfg[]> = ref([])
  const taskCfgs: Ref<NodeCfg[]> = ref([])
  const decoratorCfgs: Ref<DecoratorCfg[]> = ref([])
  const serviceCfgs: Ref<ServiceCfg[]> = ref([])

  const load = async (newWorkSpace: string) => {
    const configs = await loadWorkspaceConfigs(newWorkSpace)
    applyWorkspaceConfigs(newWorkSpace, configs)
  }

  const reset = () => {
    workSpace.value = ''
    btFilePath.value = ''
    btFileHash.value = ''
    compositeCfgs.value = []
    taskCfgs.value = []
    decoratorCfgs.value = []
    serviceCfgs.value = []
  }

  const setBtFilePath = (filePath: string, contentHash: string) => {
    btFilePath.value = filePath
    btFileHash.value = contentHash
  }

  const setWorkSpace = async (newWorkSpace: string) => {
    if (workSpace.value === newWorkSpace) return
    await load(newWorkSpace)
  }

  const loadWorkspaceConfigs = async (targetWorkSpace: string): Promise<WorkspaceConfigs> => {
    return await readWorkspaceConfigs(targetWorkSpace)
  }

  const applyWorkspaceConfigs = (targetWorkSpace: string, configs: WorkspaceConfigs) => {
    workSpace.value = targetWorkSpace
    compositeCfgs.value = configs.compositeCfgs
    taskCfgs.value = configs.taskCfgs
    decoratorCfgs.value = configs.decoratorCfgs
    serviceCfgs.value = configs.serviceCfgs
  }

  return {
    load,
    reset,
    loadWorkspaceConfigs,
    applyWorkspaceConfigs,
    setBtFilePath,
    setWorkSpace,
    workSpace,
    btFilePath,
    btFileHash,
    decoratorCfgs,
    taskCfgs,
    compositeCfgs,
    serviceCfgs
  }
})
