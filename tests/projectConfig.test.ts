import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { ensureProjectConfig } from '../src/main/services/projectConfig'
import { loadWorkspaceConfigs } from '../src/renderer/src/infrastructure/configLoader'

test('工程缺少 node_config 时可取消或生成完整默认配置', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'bt-project-config-'))
  const templates = await mkdtemp(join(tmpdir(), 'bt-project-templates-'))
  try {
    const files = [
      'composite.json',
      'task.json',
      'decorator.json',
      'service.json',
      'property_types.json',
      'README.md'
    ]
    for (const name of files)
      await writeFile(join(templates, name), name.endsWith('.json') ? '{}' : name)
    let confirmations = 0
    assert.equal(
      await ensureProjectConfig(workspace, templates, async () => {
        confirmations++
        return false
      }),
      false
    )
    assert.equal(confirmations, 1)
    await assert.rejects(readFile(join(workspace, 'node_config', 'task.json')))
    assert.equal(await ensureProjectConfig(workspace, templates, async () => true), true)
    assert.deepEqual((await readdir(join(workspace, 'node_config'))).sort(), [...files].sort())
    assert.equal(
      await ensureProjectConfig(workspace, templates, async () => {
        throw new Error('existing config must not ask')
      }),
      true
    )
  } finally {
    await rm(workspace, { recursive: true, force: true })
    await rm(templates, { recursive: true, force: true })
  }
})

test('已有 node_config 不会被默认模板覆盖', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'bt-existing-config-'))
  const templates = await mkdtemp(join(tmpdir(), 'bt-project-templates-'))
  try {
    await mkdir(join(workspace, 'node_config'))
    await writeFile(join(workspace, 'node_config', 'task.json'), 'user config')
    await writeFile(join(templates, 'task.json'), 'template config')
    const files = [
      'composite.json',
      'decorator.json',
      'service.json',
      'property_types.json',
      'README.md'
    ]
    for (const name of files)
      await writeFile(join(templates, name), name.endsWith('.json') ? '{}' : name)
    assert.equal(
      await ensureProjectConfig(workspace, templates, async () => {
        throw new Error('existing config must not ask')
      }),
      true
    )
    assert.equal(await readFile(join(workspace, 'node_config', 'task.json'), 'utf8'), 'user config')
  } finally {
    await rm(workspace, { recursive: true, force: true })
    await rm(templates, { recursive: true, force: true })
  }
})

test('发布模板生成的工程可被配置加载器直接读取', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'bt-default-config-'))
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  try {
    const templates = resolve('resources/node_config')
    assert.equal(await ensureProjectConfig(workspace, templates, async () => true), true)
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        api: {
          readNodeConfig: async (_workspace: string, kind: string) =>
            readFile(
              join(
                workspace,
                'node_config',
                kind === 'property-types' ? 'property_types.json' : kind + '.json'
              ),
              'utf8'
            )
        }
      }
    })
    const configs = await loadWorkspaceConfigs(workspace)
    assert.deepEqual(
      configs.compositeCfgs.map((item) => item.name),
      ['selector', 'sequence', 'simple_parallel']
    )
    assert.equal(configs.taskCfgs.length, 1)
    assert.equal(configs.decoratorCfgs.length, 1)
    assert.equal(configs.serviceCfgs.length, 1)
    assert.equal(configs.taskCfgs[0].properties![0].type, 'number')
    for (const name of await readdir(templates)) {
      assert.equal(
        await readFile(join(workspace, 'node_config', name), 'utf8'),
        await readFile(join(templates, name), 'utf8')
      )
    }
  } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else Reflect.deleteProperty(globalThis, 'window')
    await rm(workspace, { recursive: true, force: true })
  }
})

test('模板损坏或缺失不会留下半成品目录；node_config 同名文件不会被替换', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'bt-config-failure-'))
  const templates = await mkdtemp(join(tmpdir(), 'bt-invalid-templates-'))
  try {
    await assert.rejects(ensureProjectConfig(workspace, templates, async () => true))
    assert.deepEqual(await readdir(workspace), [])
    await writeFile(join(templates, 'composite.json'), 'broken JSON')
    await assert.rejects(ensureProjectConfig(workspace, templates, async () => true))
    assert.deepEqual(await readdir(workspace), [])
    await writeFile(join(workspace, 'node_config'), 'user data')
    let asked = false
    await assert.rejects(
      ensureProjectConfig(workspace, templates, async () => {
        asked = true
        return true
      }),
      /必须是普通文件夹/
    )
    assert.equal(asked, false)
    assert.equal(await readFile(join(workspace, 'node_config'), 'utf8'), 'user data')
  } finally {
    await rm(workspace, { recursive: true, force: true })
    await rm(templates, { recursive: true, force: true })
  }
})

test('确认过程中出现的用户配置不覆盖', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'bt-config-race-'))
  try {
    assert.equal(
      await ensureProjectConfig(workspace, resolve('resources/node_config'), async () => {
        await mkdir(join(workspace, 'node_config'))
        await writeFile(join(workspace, 'node_config', 'task.json'), 'user data')
        return true
      }),
      true
    )
    assert.deepEqual(await readdir(join(workspace, 'node_config')), ['task.json'])
    assert.equal(await readFile(join(workspace, 'node_config', 'task.json'), 'utf8'), 'user data')
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
})
