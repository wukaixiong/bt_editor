<script setup lang="ts">
import { QuestionFilled } from '@element-plus/icons-vue'

const value = defineModel<boolean>()
const emit = defineEmits<{
  commit: []
}>()

defineProps({
  text: {
    require: true,
    type: String
  },
  tooltip: {
    require: false,
    type: String
  }
})
</script>

<template>
  <el-row>
    <el-col :span="18">
      <p>{{ text }}</p>
      <el-tooltip effect="dark" :content="tooltip" placement="left"
        ><el-icon><QuestionFilled /></el-icon>
      </el-tooltip>
    </el-col>
    <el-col :span="6"><el-switch v-model="value" @change="emit('commit')" /></el-col>
  </el-row>
</template>
