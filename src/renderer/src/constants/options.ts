export const FORCE_RESULT_OPTIONS = [
  {
    value: '0',
    label: ''
  },
  {
    value: '1',
    label: '返回成功'
  },
  {
    value: '2',
    label: '返回失败'
  },
  {
    value: '3',
    label: '结果取反'
  }
]

export const ABORT_MODE_OPTIONS = [
  {
    value: '0',
    label: ''
  },
  {
    value: '1',
    label: '打断自己'
  },
  {
    value: '2',
    label: '打断低优先级'
  },
  {
    value: '3',
    label: '打断两者'
  }
]

export const ABORT_MODE_BADGES: Record<string, { label: string; color: string; title: string }> = {
  '1': {
    label: '自',
    color: '#f2b84b',
    title: '打断自己'
  },
  '2': {
    label: '低',
    color: '#4f9cff',
    title: '低优先级'
  },
  '3': {
    label: '两',
    color: '#9b6cff',
    title: '打断两者'
  }
}

export const NODE_LOOP_BADGE = {
  label: '循',
  color: '#2f9ca8',
  title: '节点循环'
}

export const FORCE_RESULT_BADGES: Record<string, { label: string; color: string; title: string }> =
  {
    '1': {
      label: '成',
      color: '#4f9cff',
      title: '强制返回成功'
    },
    '2': {
      label: '败',
      color: '#e05252',
      title: '强制返回失败'
    },
    '3': {
      label: '反',
      color: '#9b6cff',
      title: '强制结果取反'
    }
  }

export const INVERSE_CHECK_BADGE = {
  label: '反',
  color: '#e05252',
  title: '结果取反'
}

export const FINISH_ONCE_BADGE = {
  label: '单',
  color: '#3fbf7f',
  title: '单次模式'
}
