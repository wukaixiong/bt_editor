<template>
  <el-row>
    <p>{{ text }}</p>
    <el-tooltip effect="dark" :content="tooltip" placement="left"
      ><el-icon v-if="tooltip"><QuestionFilled /></el-icon>
    </el-tooltip>
  </el-row>
  <el-row>
    <el-select v-model="value" @change="emit('commit')">
      <el-option
        v-for="item in fixOptions"
        :key="item.value"
        :label="item.label"
        :value="item.value"
      />
    </el-select>
  </el-row>
</template>

<script setup lang="ts" generic="T extends string | number | boolean = string">
import { QuestionFilled } from '@element-plus/icons-vue'
import { computed } from 'vue'

const value = defineModel<T>()
const emit = defineEmits<{
  commit: []
}>()

const props = defineProps({
  text: {
    required: true,
    type: String
  },
  tooltip: {
    required: false,
    type: String
  },
  options: {
    required: true,
    type: Array
  }
})
const fixOptions = computed(() =>
  (props.options ?? []).map((element: any) => {
    if (typeof element == 'string') return { label: element, value: element }
    const keys = Object.keys(element)
    if (keys.length == 1) {
      const key = keys[0]
      return { label: element[key], value: key }
    } else return element
  })
)
</script>

<style>
.el-row {
  display: flex;
  align-items: center;
}
</style>
