export const ICON_DECORATOR = 'bt-decorator'
export const ICON_SERVICE = 'bt-service'
export const ICON_TASK = 'bt-task'
export const ICON_COMPOSITE = 'bt-composite'

export const ICON_SELECTOR = 'bt-selector'
export const ICON_SEQUENCE = 'bt-sequence'
export const ICON_PARALLEL = 'bt-parallel'

const nodeIcons = {
  composite: { icon: ICON_COMPOSITE, legacy: ['chart-diagram', 'sitemap'] },
  task: { icon: ICON_TASK, legacy: ['play', 'circle-play', 'play-circle'] },
  decorator: { icon: ICON_DECORATOR, legacy: ['filter', 'list-ul', 'table'] },
  service: { icon: ICON_SERVICE, legacy: ['arrows-rotate', 'link', 'cog', 'gear'] }
}

export type NodeIconKind = keyof typeof nodeIcons

export function resolveNodeIcon(kind: NodeIconKind, name: string, configuredIcon?: string) {
  if (kind === 'composite') {
    if (
      name === 'selector' &&
      (!configuredIcon ||
        ['question', 'circle-question', 'question-circle', 'arrows-split-up-and-left'].includes(
          configuredIcon
        ))
    ) {
      return ICON_SELECTOR
    }
    if (
      name === 'sequence' &&
      (!configuredIcon ||
        ['arrow-right', 'right-long', 'long-arrow-alt-right', 'list-ol'].includes(configuredIcon))
    ) {
      return ICON_SEQUENCE
    }
    if (name === 'simple_parallel' && (!configuredIcon || configuredIcon === 'random')) {
      return ICON_PARALLEL
    }
  }

  const { icon, legacy } = nodeIcons[kind]
  return !configuredIcon || legacy.includes(configuredIcon) ? icon : configuredIcon
}
