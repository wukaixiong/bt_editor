export type PropertyPrimitive = string | number | boolean | null
export type PropertyValue = PropertyPrimitive | PropertyPrimitive[]

export interface SelectOption {
  label: string
  value: string | number | boolean
  [key: string]: unknown
}

export interface CustomProperty {
  name: string
  label?: string
  type?: string
  value?: PropertyValue
  required?: boolean
  options?: Array<string | Record<string, string> | SelectOption>
  min?: string | number
  max?: string | number
  precision?: string | number
  suffix?: string
  inputType?: 'text' | 'textarea' | 'password'
  placeholder?: string
  clearable?: boolean
  maxlength?: number
  minlength?: number
  showWordLimit?: boolean
  autosize?: boolean | { minRows?: number; maxRows?: number }
  rows?: number
  tooltip?: string
  help?: string
  pattern?: string
  validationMessage?: string
  [key: string]: unknown
}

export interface SavedProperty {
  name: string
  value: PropertyValue
  [key: string]: unknown
}

export interface SavedBtNode {
  id: string
  type: 'composite' | 'task'
  data: {
    name: string
    properties: SavedProperty[]
    decorators: Array<Record<string, unknown>>
    services: Array<Record<string, unknown>>
    [key: string]: unknown
  }
}

export interface SavedBtFile {
  version: 1
  nodes: SavedBtNode[]
  edges: Array<{ source: string; target: string }>
}

export interface ExportAttachmentNode {
  nodeId: number
  type: string
  properties: CustomProperty[]
  abortMode?: string
  forceAbortTag?: string
  inverseCheckCondition?: boolean
  ignoreCheck?: boolean
  firstTickTime: number
  timeBetweenTicks: number
  randomDeviation: number
}

export interface ExportTreeNode {
  nodeId: number | string
  type: string
  decoratorLoop: boolean
  cannotAbort: boolean
  finishOnce: boolean
  forceResult: string
  forceAbortTag?: string
  properties: CustomProperty[]
  decorators: ExportAttachmentNode[]
  services: ExportAttachmentNode[]
  childNodes?: ExportTreeNode[]
}
