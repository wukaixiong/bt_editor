const { basename, dirname, resolve } = require('node:path')

const exporter = require('./owlbt_legacy/owl-bt.cjs')
const project = require('./owlbt_legacy/owl-bt.json')

function legacyType(type) {
  return type.replace(
    /^(task|decorator|service)_/,
    (_, kind) =>
      ({
        task: 'tsk_',
        decorator: 'dcr_',
        service: 'svc_'
      })[kind]
  )
}

function legacyProperties(properties, metadata) {
  const explicit = new Set(metadata.explicitNulls || [])
  const entries = new Map(
    properties
      .filter(({ name, value }) => value != null || explicit.has(name))
      .map((property) => [property.name, { name: property.name, value: property.value }])
  )
  for (const { name, value, number } of metadata.numericLiterals || []) {
    const entry = entries.get(name)
    if (entry && entry.value === number) entry.value = value
  }
  const result = []
  for (const name of metadata.propertyOrder || []) {
    if (entries.has(name)) {
      result.push(entries.get(name))
      entries.delete(name)
    }
  }
  return result.concat([...entries.values()])
}

function adaptTree(tree, saved) {
  const byId = new Map(saved.nodes.map((node) => [node.id, node.data]))
  const children = new Map()
  for (const { source, target } of saved.edges) {
    if (!children.has(target)) children.set(target, [])
    children.get(target).push(source)
  }

  function adaptAttachment(item, savedItem) {
    const metadata = savedItem?.owlbt || {}
    return {
      ...item,
      type: legacyType(item.type),
      afterBorn: metadata.afterBorn,
      properties: legacyProperties(item.properties, metadata)
    }
  }

  function visit(node, id) {
    const data = byId.get(id)
    const metadata = data.owlbt || {}
    const childIds = children.get(id) || []
    const { childNodes = [], ...base } = node
    if (childNodes.length !== childIds.length)
      throw new Error('Erlang 导出时保存的节点顺序与导出树不一致')
    return {
      ...base,
      ...(metadata.noOriginalPriority &&
        id === '0' &&
        !childNodes.length &&
        !node.decorators.length &&
        !node.services.length && { nodeId: undefined }),
      type: legacyType(node.type),
      disposable: node.finishOnce,
      reentrant: metadata.reentrant,
      forceResult:
        node.forceResult === '0' && !metadata.explicitZeroForceResult ? 0 : node.forceResult,
      properties: legacyProperties(node.properties, metadata),
      decorators: node.decorators.map((item, index) =>
        adaptAttachment(item, data.decorators[index])
      ),
      services: node.services.map((item, index) => adaptAttachment(item, data.services[index])),
      ...(childNodes.length && {
        childNodes: childNodes.map((child, index) => visit(child, childIds[index]))
      })
    }
  }

  return visit(tree, '0')
}

function withTreeVersion(content, treeVersion) {
  const source = content.replace(
    /^(-export\(\[\n[\s\S]*?)(\n\]\)\.)$/m,
    (_, entries, ending) => entries + ',\n    get_tree_version/0' + ending
  )
  if (source === content) throw new Error('Erlang 模块缺少导出声明')
  return `${source}get_tree_version() ->\n    <<"${treeVersion}">>.\n\n`
}

module.exports = {
  onTreeSave(ctx) {
    const treeVersion = ctx.trace?.treeVersion
    if (typeof treeVersion !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(treeVersion))
      throw new Error('缺少有效的行为树轨迹版本')
    // KXBT 先保存 .bt，再调用项目导出器。兼容字段随该文件保留。
    const saved = JSON.parse(ctx.fs.readFileSync(ctx.path, 'utf8'))
    const directory = dirname(ctx.path)
    return exporter.onTreeSave({
      ...ctx,
      tree: adaptTree(ctx.tree, saved),
      project,
      // 旧导出器替换路径中首个 .bt。只传文件名，避免改写上级目录名。
      path: basename(ctx.path),
      fs: {
        ...ctx.fs,
        writeFileSync(file, content, ...args) {
          const output = file.endsWith('.erl') ? withTreeVersion(content, treeVersion) : content
          return ctx.fs.writeFileSync(resolve(directory, file), output, ...args)
        }
      }
    })
  }
}
