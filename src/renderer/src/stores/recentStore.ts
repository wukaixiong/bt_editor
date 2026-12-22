import { ref } from 'vue'
import { defineStore } from 'pinia'
import type { RecentBtProject } from '../../../shared/ipc'

export const useRecentStore = defineStore('recent', () => {
  const projects = ref<RecentBtProject[]>([])
  const load = async () => {
    projects.value = await window.api.getRecentBtProjects()
  }
  const add = async (filePath: string) => {
    projects.value = await window.api.addRecentBtProject(filePath)
  }
  const remove = async (filePath: string) => {
    projects.value = await window.api.removeRecentBtProject(filePath)
  }
  const clear = async () => {
    projects.value = await window.api.clearRecentBtProjects()
  }
  return { projects, load, add, remove, clear }
})
