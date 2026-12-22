<script setup lang="ts">
import { QuestionFilled } from '@element-plus/icons-vue'

const value = defineModel<number>()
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
  },
  type: {
    require: false,
    type: String
  },
  suffix: {
    require: false,
    type: String
  },
  min: {
    require: false,
    type: String
  },
  max: {
    require: false,
    type: String
  },
  precision: {
    require: false,
    type: String
  }
})
</script>

<template>
  <el-row>
    <p>{{ text }}</p>
    <el-tooltip effect="dark" :content="tooltip" placement="left"
      ><el-icon v-if="tooltip"><QuestionFilled /></el-icon>
    </el-tooltip>
  </el-row>
  <el-row>
    <el-input-number
      v-model="value"
      controls-position="right"
      :min="min"
      :max="max"
      :precision="precision"
      @change="emit('commit')"
    >
      <template #suffix>
        <span>{{ suffix }}</span>
      </template>
    </el-input-number>
  </el-row>
</template>

<style scoped>
.el-row {
  display: flex;
  align-items: center;
}
</style>
