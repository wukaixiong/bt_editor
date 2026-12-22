import { createApp } from 'vue'
import 'element-plus/theme-chalk/dark/css-vars.css'
import './assets/index.scss'
import App from './App.vue'

import ElementPlus from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'

import { createPinia } from 'pinia'

import { library } from '@fortawesome/fontawesome-svg-core'
import { fas } from '@fortawesome/free-solid-svg-icons'
import { FontAwesomeIcon } from '@fortawesome/vue-fontawesome'

import router from '@renderer/router'

library.add(fas)

const app = createApp(App)

const pinia = createPinia()
app.use(pinia)
app.use(ElementPlus, { locale: zhCn })
app.component('FontAwesomeIcon', FontAwesomeIcon)
app.use(router)
app.mount('#app')
