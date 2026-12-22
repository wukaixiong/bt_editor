<script setup lang="ts">
import { QuestionFilled } from '@element-plus/icons-vue'
import type { PropType } from 'vue'

const value = defineModel<string>()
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
  autosize: {
    type: [Boolean, Object] as PropType<boolean | { minRows?: number; maxRows?: number }>,
    default: (): boolean | { minRows?: number; maxRows?: number } => ({ minRows: 2, maxRows: 4 })
  },
  placeholder: String,
  clearable: Boolean,
  maxlength: Number,
  minlength: Number,
  showWordLimit: Boolean,
  rows: Number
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
    <el-input
      v-model="value"
      :type="type"
      :autosize="autosize"
      :placeholder="placeholder"
      :clearable="clearable"
      :maxlength="maxlength"
      :minlength="minlength"
      :show-word-limit="showWordLimit"
      :rows="rows"
      @blur="emit('commit')"
      @clear="emit('commit')"
    />
  </el-row>
</template>

<style scoped>
.el-row {
  display: flex;
  align-items: center;
}
</style>
