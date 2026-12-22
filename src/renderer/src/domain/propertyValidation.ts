import type { CustomProperty } from '../../../shared/bt'
export { validatePropertyRules } from '../../../shared/nodeConfig'

export function isEmptyPropertyValue(value: unknown) {
  return value == null || (typeof value === 'string' && value.trim() === '')
}

// 详情面板和保存共用同一套规则；可选空值跳过格式校验，0 和 false 不是空值。
export function getPropertyValidationError(property: CustomProperty): string | undefined {
  const message = (fallback: string) => property.validationMessage || fallback
  if (isEmptyPropertyValue(property.value)) {
    return property.required === true ? message('不能为空') : undefined
  }
  if (property.type !== 'string') return undefined
  if (typeof property.value !== 'string') return message('必须是文本')
  const length = property.value.length
  if (property.minlength !== undefined && length < property.minlength) {
    return message(`至少输入 ${property.minlength} 个字符`)
  }
  if (property.maxlength !== undefined && length > property.maxlength) {
    return message(`最多输入 ${property.maxlength} 个字符`)
  }
  if (property.pattern !== undefined) {
    try {
      if (!new RegExp(property.pattern).test(property.value)) return message('格式不符合要求')
    } catch {
      return '正则校验规则无效，请检查节点配置'
    }
  }
  return undefined
}
