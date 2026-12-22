import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const legacyPrefixes = { task: 'tsk_', decorator: 'dcr_', service: 'svc_' }
const compositeLabels = { composite: '组合节点', selector: '选择节点', sequence: '顺序节点' }
const adapterFile = fileURLToPath(new URL('./owlbt-export.cjs', import.meta.url))
const exporterFile = fileURLToPath(new URL('./owlbt-batch-export.ts', import.meta.url))
const editorRoot = fileURLToPath(new URL('../', import.meta.url))

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
}

function writeJson(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8')
}

function matchingFiles(directory, suffix) {
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(suffix))
    .map((entry) => entry.name)
    .sort()
}

function controlType(type) {
  switch ((type || 'string').toLowerCase()) {
    case 'number':
      return 'number'
    case 'enum':
      return 'select'
    case 'boolean':
      return 'switch'
    case 'string':
      return 'string'
    default:
      throw new Error(`不支持的 OwlBT 参数类型 ${type}`)
  }
}

function convertProperty(property, sharedTypes) {
  const type = Object.hasOwn(sharedTypes, property.type)
    ? property.type
    : controlType(property.type)
  const { values, title, ...rest } = property
  const result = { ...rest, type }
  if (title) result.label = title
  if (type === 'select')
    result.options = (values || []).map((value) => ({ label: String(value), value }))
  if (type === 'number') {
    // KXBT 的数字控件使用精度与范围表达旧的整数正则。
    if (result.pattern === '^\\d{1,}$')
      Object.assign(result, { min: 0, precision: 0, required: true })
    if (result.pattern === '^(\\-)?\\d{1,}$')
      Object.assign(result, { precision: 0, required: true })
    delete result.pattern
  }
  if (result.pattern === '\\S{1,}$') result.required = true
  return result
}

function compileDefinitions(items, collection, sharedTypes, definitions) {
  const byName = new Map(items.map((item) => [item.name, item]))
  if (byName.size !== items.length) throw new Error(`${collection} 存在重复的节点类型`)
  const resolved = new Map()
  const visiting = new Set()

  function resolve(name) {
    if (resolved.has(name)) return resolved.get(name)
    const item = byName.get(name)
    if (!item || visiting.has(name)) throw new Error(`缺少节点基类或存在继承环 ${name}`)
    visiting.add(name)
    const bases = item.base == null ? [] : [item.base].flat()
    const parents = bases.map(resolve)
    const properties = new Map()
    for (const parent of [...parents, item]) {
      for (const property of parent.properties || []) {
        properties.set(property.name, { ...properties.get(property.name), ...property })
      }
    }
    const entry = Object.assign({}, ...parents, item, {
      isAbstract: item.isAbstract,
      properties: [...properties.values()]
    })
    visiting.delete(name)
    resolved.set(name, entry)
    return entry
  }

  for (const name of byName.keys()) {
    const item = resolve(name)
    if (item.isAbstract) continue
    const kind = collection === 'nodes' ? (item.isComposite ? 'composite' : 'task') : collection
    const definition = {
      name: targetName(name, kind),
      label: item.title || compositeLabels[name] || name,
      ...(item.icon && { icon: item.icon }),
      ...(item.description && { description: item.description }),
      properties: item.properties.map((property) => convertProperty(property, sharedTypes))
    }
    definitions.set(name, { kind, definition })
  }
}

function targetName(name, kind) {
  const prefix = legacyPrefixes[kind]
  if (!prefix) return name
  if (!name.startsWith(prefix) || name.length === prefix.length) {
    throw new Error(`${kind} 类型 ${name} 应使用 ${prefix} 前缀`)
  }
  return name.slice(prefix.length)
}

function resolveEntry(item, kind, definitions) {
  if (!item || typeof item.type !== 'string') throw new Error('节点缺少有效的 type')
  const fallbackKind =
    kind === 'node' ? (item.type.startsWith(legacyPrefixes.task) ? 'task' : 'composite') : kind
  const entry = definitions.get(item.type) ?? {
    kind: fallbackKind,
    definition: { name: targetName(item.type, fallbackKind), properties: [] }
  }
  if (kind === 'node' ? !['task', 'composite'].includes(entry.kind) : kind !== entry.kind) {
    throw new Error(`节点类型和所在分类不一致 ${item.type}`)
  }
  return entry
}

function baseData(item, entry, sharedTypes, issues, location) {
  const owlbt = {}
  const explicitNulls = []
  const numericLiterals = []
  const names = new Set()
  const properties = (item.properties || []).map(({ name, value }) => {
    if (typeof name !== 'string' || !name.trim() || names.has(name)) {
      throw new Error(`节点 ${item.type} 存在无效或重复的参数名 ${name}`)
    }
    names.add(name)
    const config = entry.definition.properties.find((property) => property.name === name)
    const type = sharedTypes[config?.type]?.type ?? config?.type
    if (!config && entry.definition.label) {
      issues.push({ type: 'undefinedProperty', ...location, property: name })
    }
    if (
      type === 'select' &&
      value != null &&
      !config.options.some((option) => option.value === value)
    ) {
      issues.push({ type: 'undefinedOption', ...location, property: name, value })
    }
    if (value == null) explicitNulls.push(name)
    if (type === 'number' && typeof value === 'string' && value.trim()) {
      const number = Number(value)
      if (!Number.isFinite(number)) throw new Error(`${item.type}.${name} 数值无效 ${value}`)
      if (String(number) !== value) numericLiterals.push({ name, value, number })
      return { name, value: number }
    }
    return { name, value: value ?? null }
  })

  const sourceOrder = properties.map(({ name }) => name)
  const sourceNames = new Set(sourceOrder)
  const configOrder = entry.definition.properties
    .map(({ name }) => name)
    .filter((name) => sourceNames.has(name))
  if (sourceOrder.some((name, index) => name !== configOrder[index]))
    owlbt.propertyOrder = sourceOrder
  if (explicitNulls.length) owlbt.explicitNulls = explicitNulls
  if (numericLiterals.length) owlbt.numericLiterals = numericLiterals
  if (item.reentrant !== undefined) owlbt.reentrant = item.reentrant
  if (item.afterBorn !== undefined) owlbt.afterBorn = item.afterBorn
  if (item.forceResult === '0') owlbt.explicitZeroForceResult = true
  if (item.nodeId == null) owlbt.noOriginalPriority = true

  return {
    name: entry.definition.name,
    title: item.label ?? '',
    comment: item.comment ?? '',
    properties,
    ...(Object.keys(owlbt).length && { owlbt })
  }
}

function convertTree(tree, definitions, sharedTypes, issues) {
  const nodes = []
  const edges = []
  let priority = 1

  function itemData(item, entry) {
    const location = {
      node: item.nodeId ?? priority,
      definition: item.type,
      title: item.label || ''
    }
    const data = baseData(item, entry, sharedTypes, issues, location)
    if (!definitions.has(item.type)) {
      issues.push({ type: 'undefinedDefinition', ...location })
    }
    if (item.nodeId !== priority) {
      issues.push({
        type: 'priority',
        node: item.type,
        old: item.nodeId ?? null,
        converted: priority
      })
    }
    const values = new Map(data.properties.map((property) => [property.name, property.value]))
    const missing = entry.definition.properties.filter((property) => {
      const required = property.required ?? sharedTypes[property.type]?.required
      const value = values.get(property.name)
      return required && (value == null || (typeof value === 'string' && !value.trim()))
    })
    if (missing.length)
      issues.push({ type: 'missingRequired', ...location, fields: missing.map(({ name }) => name) })
    priority++
    return data
  }

  function attachment(item, isDecorator) {
    const entry = resolveEntry(item, isDecorator ? 'decorator' : 'service', definitions)
    return {
      ...itemData(item, entry),
      first_tick_time: item.firstTickTime ?? 0,
      time_between_tick: item.timeBetweenTicks ?? 0,
      random_deviation: item.randomDeviation ?? 0,
      ...(isDecorator && {
        abort_mode: String(item.abortMode ?? '0'),
        inverse_check: item.inverseCheckCondition ?? false,
        ignore_check: item.ignoreCheck ?? false,
        forceAbortTag: item.forceAbortTag ?? ''
      })
    }
  }

  function visit(item, parentId = null) {
    const id = String(nodes.length)
    const entry = resolveEntry(item, 'node', definitions)
    const type = entry.kind
    const children = item.childNodes || []
    if (type !== 'composite' && (parentId === null || children.length)) {
      throw new Error(`任务 ${item.type} 不能作为根节点或包含子节点`)
    }
    const decorators = (item.decorators || []).map((entry) => attachment(entry, true))
    const services = (item.services || []).map((entry) => attachment(entry, false))
    if (type === 'composite' && !children.length)
      issues.push({ type: 'emptyComposite', node: priority })
    nodes.push({
      id,
      type,
      data: {
        ...itemData(item, entry),
        root: parentId === null,
        nodeLoop: item.decoratorLoop ?? false,
        cannotAbort: item.cannotAbort ?? false,
        finishOnce: item.disposable ?? item.finishOnce ?? false,
        forceResult: String(item.forceResult ?? '0'),
        forceAbortTag: item.forceAbortTag ?? '',
        decorators,
        services
      }
    })
    if (parentId !== null) edges.push({ source: id, target: parentId })
    for (const child of children) visit(child, id)
  }

  visit(tree)
  return { version: 1, nodes, edges }
}

async function convertProject(source, target, exportWorkspace) {
  const configFile = path.join(source, 'owl-bt.json')
  const config = readJson(configFile)
  const sharedTypes = Object.fromEntries(
    Object.entries(config.types || {}).map(([name, property]) => [
      name,
      convertProperty(property, {})
    ])
  )
  const definitions = new Map()
  compileDefinitions(config.nodes || [], 'nodes', sharedTypes, definitions)
  compileDefinitions(config.decorators || [], 'decorator', sharedTypes, definitions)
  compileDefinitions(config.services || [], 'service', sharedTypes, definitions)

  const trees = matchingFiles(source, '.bt')
  const snapshots = matchingFiles(source, '.erl')
  const report = {
    project: path.basename(source),
    trees: trees.length,
    erlangExported: 0,
    erlangWithoutTree: snapshots.filter((file) => !trees.includes(file.replace(/\.erl$/, '.bt'))),
    changedErlang: [],
    filesWithIssues: []
  }
  const configDir = path.join(target, 'node_config')
  fs.mkdirSync(configDir, { recursive: true })
  writeJson(path.join(configDir, 'property_types.json'), sharedTypes)
  for (const kind of ['composite', 'task', 'decorator', 'service']) {
    const items = [...definitions.values()]
      .filter((entry) => entry.kind === kind)
      .map(({ definition }) => definition)
    if (kind === 'composite' && items[0]?.name === 'composite' && items.length > 1)
      items.push(items.shift())
    writeJson(path.join(configDir, `${kind}.json`), items)
  }
  for (const file of trees) {
    try {
      const issues = []
      const tree = readJson(path.join(source, file))
      writeJson(path.join(target, file), convertTree(tree, definitions, sharedTypes, issues))
      if (issues.length) report.filesWithIssues.push({ file, issues })
    } catch (error) {
      throw new Error(`${report.project}/${file} ${error.message}`, { cause: error })
    }
  }

  const legacyDir = path.join(target, 'owlbt_legacy')
  fs.mkdirSync(legacyDir)
  fs.copyFileSync(path.join(source, 'owl-bt.js'), path.join(legacyDir, 'owl-bt.cjs'))
  fs.copyFileSync(configFile, path.join(legacyDir, 'owl-bt.json'))
  fs.copyFileSync(adapterFile, path.join(target, 'export.js'))

  await exportWorkspace(target, trees)
  const generated = matchingFiles(target, '.erl')
  report.erlangExported = generated.length
  if (report.erlangExported !== trees.length)
    throw new Error(`${report.project} 的 Erlang 文件数与行为树数不同`)
  for (const file of generated.filter((name) => snapshots.includes(name))) {
    const original = fs.readFileSync(path.join(source, file), 'utf8').replace(/\r\n/g, '\n')
    // 版本接口是 KXBT 新增的元数据，差异报告只比较原有业务输出。
    const regenerated = fs
      .readFileSync(path.join(target, file), 'utf8')
      .replace(/\r\n/g, '\n')
      .replace(/,\n    get_tree_version\/0(?=\n\]\)\.)/, '')
      .replace(/get_tree_version\(\) ->\n    <<"sha256:[a-f0-9]{64}">>\.\n\n$/, '')
    if (original !== regenerated) report.changedErlang.push(file)
  }
  return report
}

function writeDefinitionIssues(file, reports) {
  const missingDefinitions = []
  const unsupportedProperties = []
  const cell = (value) => String(value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')

  for (const report of reports) {
    for (const { file, issues } of report.filesWithIssues) {
      for (const issue of issues) {
        const row = [report.project, file, issue.node, issue.definition, issue.title || '—']
        if (issue.type === 'undefinedDefinition') missingDefinitions.push(row)
        if (issue.type === 'undefinedProperty') unsupportedProperties.push([...row, issue.property])
      }
    }
  }

  const table = (rows, headers) =>
    rows.length
      ? [
          `| ${headers.join(' | ')} |`,
          `| ${headers.map(() => '---').join(' | ')} |`,
          ...rows.map((row) => `| ${row.map(cell).join(' | ')} |`)
        ].join('\n')
      : '无。'
  const headers = ['工程', '树文件', '旧节点 ID', '节点类型', '节点标题']
  fs.writeFileSync(
    file,
    [
      '# OwlBT 旧树中的定义缺口',
      '',
      '节点 ID 来自原始 `.bt`，包括任务、组合节点、装饰器和服务。',
      '',
      `## 树中使用了已删除的节点定义（${missingDefinitions.length} 处）`,
      '',
      table(missingDefinitions, headers),
      '',
      `## 已定义节点使用了定义中不存在的属性（${unsupportedProperties.length} 处）`,
      '',
      table(unsupportedProperties, [...headers, '属性名']),
      ''
    ].join('\n'),
    'utf8'
  )
}

async function loadBatchExporter(staging) {
  const { build } = await import('vite')
  const bundleFile = path.join(staging, '.batch-export.mjs')
  const result = await build({
    configFile: false,
    root: editorRoot,
    logLevel: 'error',
    resolve: { alias: { '@renderer': path.join(editorRoot, 'src/renderer/src') } },
    ssr: { noExternal: true },
    build: {
      ssr: exporterFile,
      write: false,
      rollupOptions: { output: { codeSplitting: false } }
    }
  })
  const [{ output }] = Array.isArray(result) ? result : [result]
  const entry = output.find((chunk) => chunk.type === 'chunk' && chunk.isEntry)
  fs.writeFileSync(bundleFile, entry.code, 'utf8')
  const { exportWorkspace } = await import(pathToFileURL(bundleFile).href)
  fs.unlinkSync(bundleFile)
  return exportWorkspace
}

async function migrate(sourceRoot, destinationRoot) {
  const source = fs.realpathSync(sourceRoot)
  const requestedTarget = path.resolve(destinationRoot)
  const target = path.join(
    fs.realpathSync(path.dirname(requestedTarget)),
    path.basename(requestedTarget)
  )
  if (target === source || target.startsWith(source + path.sep)) {
    throw new Error('输出目录必须位于 OwlBT 源目录之外')
  }
  const existing = fs.lstatSync(target, { throwIfNoEntry: false })
  if (existing && (!existing.isDirectory() || fs.readdirSync(target).length > 0)) {
    throw new Error(`输出必须是空目录或新目录 ${target}`)
  }
  const projects = fs
    .readdirSync(source, { withFileTypes: true })
    .filter(
      (entry) => entry.isDirectory() && fs.existsSync(path.join(source, entry.name, 'owl-bt.json'))
    )
    .map((entry) => entry.name)
    .sort()
  if (!projects.length) throw new Error(`找不到带有 owl-bt.json 的工程子目录 ${source}`)

  const staging = fs.mkdtempSync(path.join(path.dirname(target), '.owlbt-migration-'))
  try {
    const exportWorkspace = await loadBatchExporter(staging)
    const reports = []
    for (const project of projects) {
      reports.push(
        await convertProject(
          path.join(source, project),
          path.join(staging, project),
          exportWorkspace
        )
      )
    }
    writeJson(path.join(staging, 'migration-report.json'), reports)
    writeDefinitionIssues(path.join(staging, 'owlbt-definition-issues.md'), reports)
    fs.renameSync(staging, target)
    for (const report of reports) {
      console.log(`${report.project}: ${report.trees} 棵树，导出 ${report.erlangExported} 份 .erl`)
    }
    console.log(`输出目录 ${target}`)
  } finally {
    if (fs.existsSync(staging)) fs.rmSync(staging, { recursive: true, force: true })
  }
}

const args = process.argv.slice(2)
if (args.includes('--help') || args.length !== 2) {
  console.log('用法：node scripts/convert-owlbt.mjs <owlbt_configs> <空的或新的输出目录>')
  if (!args.includes('--help')) process.exitCode = 1
} else {
  try {
    await migrate(...args)
  } catch (error) {
    console.error(error.message)
    if (error.cause) console.error(error.cause.message)
    process.exitCode = 1
  }
}
