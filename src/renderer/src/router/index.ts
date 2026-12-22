import { createMemoryHistory, createRouter } from 'vue-router'

import HomeView from '@renderer/views/home/Home.vue'
import EditorView from '@renderer/views/editor/Editor.vue'
import NodeDocumentation from '@renderer/views/editor/NodeDocumentation.vue'
import LiveTraceSettings from '@renderer/views/editor/LiveTraceSettings.vue'

const routes = [
  { name: 'home', path: '/home', component: HomeView },
  { name: 'editor', path: '/editor', component: EditorView },
  { name: 'documentation', path: '/documentation', component: NodeDocumentation },
  { name: 'live-trace-settings', path: '/live-trace-settings', component: LiveTraceSettings }
]

const router = createRouter({
  history: createMemoryHistory(),
  routes
})

router.isReady().then(() => {
  if (router.currentRoute.value.path === '/') {
    const path = window.location.hash.slice(1)
    router.replace(path === '/documentation' || path === '/live-trace-settings' ? path : '/home')
  }
})

export default router
