import { app, BrowserWindow, ipcMain } from 'electron'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, cp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { FileAccess } from '../src/main/fileAccess'
import {
  cancelWindowClose,
  confirmWindowClose,
  installWindowCloseGuard,
  requestWindowClose
} from '../src/main/windowClose'
import type { DocumentationContext } from '../src/shared/ipc'
import { saveNodeDefinition, savePropertyType } from '../src/main/services/nodeDefinitions'

const deadline = setTimeout(() => {
  console.error('Documentation smoke test timed out')
  app.exit(1)
}, 80000)
app.on('window-all-closed', () => {})
app
  .whenReady()
  .then(async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'bt-doc-ui-'))
    app.setPath('userData', workspace)
    const failures: string[] = []
    function createWindow() {
      const window = new BrowserWindow({
        width: 1360,
        height: 900,
        show: false,
        webPreferences: {
          preload: resolve('out/preload/index.js'),
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          backgroundThrottling: false
        }
      })
      window.webContents.on('preload-error', (_event, _path, error) => failures.push(error.message))
      window.webContents.on('render-process-gone', (_event, details) =>
        failures.push(details.reason)
      )
      window.webContents.on('console-message', (event) => {
        if (event.level === 'error') failures.push(event.message)
      })
      return window
    }
    const mainWindow = createWindow()
    let window = mainWindow
    let documentationWindow: BrowserWindow | undefined
    let documentationContext: DocumentationContext | undefined
    let documentationLoaded = false
    const discardRequests: string[] = []
    let allowDiscard = false
    const run = (code: string, target = window) => target.webContents.executeJavaScript(code)
    const quote = JSON.stringify
    async function waitUntil(condition: () => unknown, label: string) {
      const start = Date.now()
      while (!(await condition())) {
        if (Date.now() - start > 12000) throw new Error('UI condition timed out: ' + label)
        await new Promise((done) => setTimeout(done, 80))
      }
    }
    async function waitFor(code: string, target = window) {
      await waitUntil(() => run(code, target), code)
    }
    async function switchToDocumentation() {
      await waitUntil(() => documentationLoaded, 'documentation window opened')
      assert.ok(documentationWindow)
      window = documentationWindow
    }
    async function click(text: string, selector = 'button') {
      await run(
        `(() => { const items = [...document.querySelectorAll(${quote(selector)})].filter(e => e.textContent.trim() === ${quote(text)} && e.getClientRects().length); if (items.length !== 1) throw new Error('Expected one button: ' + ${quote(text)} + ', got ' + items.length); items[0].click(); })()`
      )
    }
    async function field(label: string, value: string) {
      await run(
        `(() => { const item = [...document.querySelectorAll('.documentation .el-form-item')].find(e => e.querySelector('label')?.textContent.trim() === ${quote(label)}); const input = item?.querySelector('input,textarea'); if (!input) throw new Error('Missing field ' + ${quote(label)}); input.value = ${quote(value)}; input.dispatchEvent(new Event('input', {bubbles: true})); input.dispatchEvent(new Event('change', {bubbles: true})); })()`
      )
    }
    async function lastField(label: string, value: string) {
      await run(
        `(() => { const items = [...document.querySelectorAll('.documentation .el-form-item')].filter(e => e.querySelector('label')?.textContent.trim() === ${quote(label)}); const input = items.at(-1)?.querySelector('input,textarea'); if (!input) throw new Error('Missing field ' + ${quote(label)}); input.value = ${quote(value)}; input.dispatchEvent(new Event('input', {bubbles: true})); input.dispatchEvent(new Event('change', {bubbles: true})); })()`
      )
    }
    let exitCode = 0
    try {
      await cp(resolve('resources/node_config'), join(workspace, 'node_config'), {
        recursive: true
      })
      for (const kind of ['task', 'decorator', 'service']) {
        const path = join(workspace, 'node_config', kind + '.json')
        const items = JSON.parse(await readFile(path, 'utf8'))
        items.push({
          name: 'target_' + kind,
          label: '目标文档 ' + kind,
          help: '右键定位测试',
          properties: []
        })
        if (kind === 'task')
          items.push({
            name: 'a_very_long_group_identifier_for_sidebar_layout_verification',
            label: '这是一个名称比较长的任务节点分组，用于确认窄面板下仍能阅读',
            icon: 'folder',
            sub_item: [
              {
                name: 'a_very_long_task_node_identifier_for_sidebar_layout_verification',
                label: '这是一个名称特别长的行为树任务节点，应该换行而不是挤坏布局',
                properties: []
              }
            ]
          })
        await writeFile(path, JSON.stringify(items))
      }
      const originalDecorator = JSON.parse(
        await readFile(join(workspace, 'node_config', 'decorator.json'), 'utf8')
      )
      const filePath = join(workspace, 'tree.bt')
      const content = JSON.stringify({
        version: 1,
        nodes: [
          { id: '0', type: 'composite', data: { name: 'sequence' } },
          {
            id: '1',
            type: 'task',
            data: {
              name: 'example_task',
              properties: [{ name: 'duration', value: 1000 }],
              decorators: [
                { name: 'example_condition', properties: [{ name: 'threshold', value: 10 }] },
                { name: 'target_decorator', index: 7, properties: [] }
              ],
              services: [
                { name: 'example_service', index: 2, properties: [] },
                { name: 'target_service', index: 9, properties: [] }
              ]
            }
          },
          { id: '2', type: 'task', data: { name: 'target_task', properties: [] } }
        ],
        edges: [
          { source: '1', target: '0' },
          { source: '2', target: '0' }
        ]
      })
      await writeFile(filePath, content)
      const access = new FileAccess()
      await access.grantFile(filePath)
      ipcMain.handle('get-recent-bt-projects', () => [])
      ipcMain.handle('add-recent-bt-project', () => [])
      ipcMain.handle('window-is-maximized', () => false)
      ipcMain.handle('open-bt-file', () => ({ filePath, workSpace: workspace, content }))
      ipcMain.handle('read-node-config', async (_event, workSpace, kind) =>
        readFile(await access.configPath(workSpace, kind), 'utf8')
      )
      const rendererPath = resolve('out/renderer/index.html')
      ipcMain.handle('open-documentation', async (event, context: DocumentationContext) => {
        assert.equal(event.sender, mainWindow.webContents)
        assert.equal(documentationWindow, undefined)
        const child = createWindow()
        documentationWindow = child
        documentationContext = context
        child.once('closed', () => {
          documentationWindow = undefined
          documentationContext = undefined
          documentationLoaded = false
        })
        installWindowCloseGuard(child)
        await child.loadFile(rendererPath, { hash: '/documentation' })
        documentationLoaded = true
      })
      ipcMain.handle('get-documentation-context', (event) => {
        assert.equal(event.sender, documentationWindow?.webContents)
        return documentationContext
      })
      ipcMain.handle('close-documentation', () =>
        documentationWindow ? requestWindowClose(documentationWindow) : true
      )
      ipcMain.handle('confirm-discard-documentation', (event, kind: string) => {
        assert.equal(event.sender, documentationWindow?.webContents)
        discardRequests.push(kind)
        return allowDiscard
      })
      ipcMain.on('confirm-close', (event) => {
        if (documentationWindow?.webContents === event.sender)
          confirmWindowClose(documentationWindow)
      })
      ipcMain.on('cancel-close', (event) => {
        if (documentationWindow?.webContents === event.sender)
          cancelWindowClose(documentationWindow)
      })
      ipcMain.handle('save-node-definition', async (_event, ...args) => {
        const result = await saveNodeDefinition(
          access,
          args[0],
          args[1],
          args[2],
          args[3],
          args[4],
          args[5]
        )
        mainWindow.webContents.send('node-config-updated', workspace)
        return result
      })
      ipcMain.handle('save-property-type', async (_event, ...args) => {
        const result = await savePropertyType(access, args[0], args[1], args[2], args[3], args[4])
        mainWindow.webContents.send('node-config-updated', workspace)
        return result
      })
      let treeSaves = 0
      ipcMain.handle('save-bt-file', () => {
        treeSaves++
        throw new Error('Document save must not save the tree')
      })
      await mainWindow.loadFile(rendererPath)
      await waitFor(`document.body.innerText.includes('打开项目')`)
      await click('打开项目')
      await waitFor(
        `document.querySelector('.toolbar-menu-button') && !document.querySelector('.layout-loading-overlay')`
      )
      async function closeDocumentation() {
        assert.notEqual(window, mainWindow)
        assert.equal(await requestWindowClose(window), true)
        window = mainWindow
      }
      async function discardDraft(discard: boolean) {
        allowDiscard = discard
        const previousRequests = discardRequests.length
        await click('取消', '.documentation button')
        await waitUntil(() => discardRequests.length > previousRequests, 'system discard prompt')
        assert.deepEqual(discardRequests.slice(previousRequests), ['definition'])
        await waitFor(`${discard ? '!' : '!!'}document.querySelector('.definition-form')`)
      }
      for (const [kind, selector, index] of [
        ['task', '.vue-flow__node[data-id="2"] .task-node', 0],
        ['decorator', '.vue-flow__node[data-id="1"] .decorator-node', 1],
        ['service', '.vue-flow__node[data-id="1"] .service-node', 1]
      ] as const) {
        await run(
          `document.querySelectorAll(${quote(selector)})[${index}].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 350, clientY: 240 }))`
        )
        await waitFor(
          `document.querySelector('.node-context-menu')?.textContent.includes('查看文档')`
        )
        await click('查看文档', '.node-context-menu .menu-item')
        await switchToDocumentation()
        await waitFor(
          `document.querySelector('.document-heading h2')?.textContent.includes(${quote('target_' + kind)})`
        )
        assert.equal(await run(`!!document.querySelector('.node-context-menu')`, mainWindow), false)
        assert.equal(await run(`!!document.querySelector('.documentation')`, mainWindow), false)
        assert.equal(
          await run(
            `document.querySelector('.document-list .active')?.textContent.includes(${quote('target_' + kind)})`
          ),
          true
        )
        await closeDocumentation()
      }
      const targetTaskPath = join(workspace, 'node_config', 'task.json')
      const targetTasks = JSON.parse(await readFile(targetTaskPath, 'utf8'))
      await writeFile(
        targetTaskPath,
        JSON.stringify(targetTasks.filter((item) => item.name !== 'target_task'))
      )
      await run(
        `document.querySelector('.vue-flow__node[data-id="2"] .task-node').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 350, clientY: 240 }))`
      )
      await waitFor(`!!document.querySelector('.node-context-menu')`)
      await click('查看文档', '.node-context-menu .menu-item')
      await switchToDocumentation()
      await waitFor(
        `document.querySelector('.document-body')?.textContent.includes('未找到标识为 target_task 的节点文档')`
      )
      assert.equal(await run(`!!document.querySelector('.document-heading h2')`), false)
      await closeDocumentation()
      await writeFile(targetTaskPath, JSON.stringify(targetTasks))
      await click('文档', '.toolbar-menu-button')
      await waitFor(
        `!![...document.querySelectorAll('.el-dropdown-menu__item')].find(e => e.textContent.trim() === '装饰器' && e.getClientRects().length)`
      )
      await click('装饰器', '.el-dropdown-menu__item')
      await switchToDocumentation()
      await waitFor(
        `document.querySelector('.parameter-description')?.textContent.includes('示例阈值')`
      )
      assert.equal(
        await run(`document.querySelector('.el-radio-button input:checked')?.value`),
        'decorator'
      )
      await click('编辑', '.documentation button')
      await field('参数说明', '每个参数可以独立修改说明')
      await field(
        '详细说明与示例',
        '| 参数 | 示例 |\n| --- | --- |\n| threshold | 42 |\n\n<script>alert(1)</script>'
      )
      await run(
        `document.querySelector('.documentation textarea').dispatchEvent(new KeyboardEvent('keydown', {key:'s', ctrlKey:true, bubbles:true}))`
      )
      await waitFor(
        `!document.querySelector('.definition-form') && document.querySelector('.parameter-description')?.textContent.includes('每个参数')`
      )
      assert.equal(treeSaves, 0)
      assert.equal(await run(`document.querySelectorAll('.document-text table').length`), 1)
      assert.equal(await run(`document.querySelectorAll('.document-text script').length`), 0)
      assert.equal(
        await run(`document.querySelector('.save-state').textContent.trim()`, mainWindow),
        '(已保存)'
      )
      const decorator = JSON.parse(
        await readFile(join(workspace, 'node_config', 'decorator.json'), 'utf8')
      )
      assert.equal(decorator[0].properties[0].tooltip, '每个参数可以独立修改说明')
      const withoutDocs = ({ tooltip: _tooltip, help: _help, ...property }) => property
      assert.deepEqual(
        withoutDocs(decorator[0].properties[0]),
        withoutDocs(originalDecorator[0].properties[0])
      )
      // 给已在当前树中的装饰器新增参数：当前树应先显示同步确认，确认后能立即读到新参数。
      await click('编辑', '.documentation button')
      await click('新增参数', '.documentation button')
      await waitFor(`document.querySelectorAll('.documentation .property-fields').length >= 2`)
      await lastField('字段名', 'sync_flag')
      await click('保存配置', '.documentation button')
      await waitFor(`!document.querySelector('.definition-form')`)
      await waitFor(
        `[...document.querySelectorAll('.el-dialog button')].some(e => e.textContent.trim() === '应用到当前树' && e.getClientRects().length)`,
        mainWindow
      )
      const syncPreviewText = await run(
        `[...document.querySelectorAll('.el-dialog')].find(e => e.textContent.includes('同步节点配置'))?.textContent || ''`,
        mainWindow
      )
      assert.match(syncPreviewText, /新增参数/)
      assert.match(syncPreviewText, /sync_flag/)
      await run(
        `[...document.querySelectorAll('.el-dialog button')].find(e => e.textContent.trim() === '应用到当前树').click()`,
        mainWindow
      )
      await waitFor(`!document.querySelector('.config-sync-banner')`, mainWindow)
      await run(
        `document.querySelector('.vue-flow__node[data-id="1"] .decorator-node').dispatchEvent(new MouseEvent('click', { bubbles: true }))`,
        mainWindow
      )
      await waitFor(
        `document.querySelector('.node-details')?.textContent.includes('sync_flag')`,
        mainWindow
      )
      await click('新增', '.documentation button')
      await field('节点标识', 'new_condition')
      await field('节点名称', '新条件')
      await field('节点详细说明', '新增装饰器的文档')
      await click('新增参数', '.documentation button')
      await field('字段名', 'limit')
      await field('参数说明', '限制值说明')
      await click('保存配置', '.documentation button')
      await waitFor(
        `!document.querySelector('.definition-form') && document.querySelector('.document-heading h2')?.textContent.includes('新条件')`
      )
      assert.equal(
        JSON.parse(await readFile(join(workspace, 'node_config', 'decorator.json'), 'utf8')).length,
        originalDecorator.length + 1
      )
      await click('复制', '.documentation button')
      await field('节点标识', 'copy_condition')
      await discardDraft(false)
      await discardDraft(true)
      await click('任务节点', '.documentation .el-radio-button')
      await waitFor(
        `document.querySelector('.document-heading h2')?.textContent.includes('示例任务')`
      )
      await run(
        `new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))`
      )
      await new Promise((done) => setTimeout(done, 200))
      assert.equal(
        await run(`document.querySelector('.el-radio-button input:checked')?.value`),
        'task'
      )
      assert.equal(
        await run(`document.querySelector('.parameter-title .el-tag')?.textContent.trim()`),
        'non-negative-number'
      )
      const initialGroup = `document.querySelector('.document-list-row[title^="a_very_long_group_identifier"]')`
      await waitFor(`!!${initialGroup}`)
      assert.equal(await run(`${initialGroup}?.getAttribute('aria-expanded')`), 'false')
      assert.equal(
        await run(
          `!!document.querySelector('.document-list-row[title^="a_very_long_task_node_identifier"]')`
        ),
        false
      )
      await run(`${initialGroup}.click()`)
      assert.equal(
        await run(
          `!!document.querySelector('.document-list-row[title^="a_very_long_task_node_identifier"]')`
        ),
        true
      )
      await run(`${initialGroup}.click()`)
      await click('新增分组', '.documentation button')
      await field('分组标识', 'combat_tasks')
      await field('分组名称', '战斗任务')
      await click('保存配置', '.documentation button')
      await waitFor(`!document.querySelector('.definition-form')`)
      let taskDefinitions = JSON.parse(
        await readFile(join(workspace, 'node_config', 'task.json'), 'utf8')
      )
      const groupDefinition = taskDefinitions.find((item) => item.name === 'combat_tasks')
      assert.deepEqual(groupDefinition, {
        name: 'combat_tasks',
        label: '战斗任务',
        icon: '',
        sub_item: []
      })
      await click('新增', '.documentation button')
      await field('节点标识', 'combat_wait')
      await field('节点名称', '战斗等待')
      await run(`document.querySelector('.definition-form .el-select__wrapper').click()`)
      await click('战斗任务', '.el-select-dropdown__item')
      assert.equal(
        await run(
          `document.querySelector('.definition-form .el-select__wrapper')?.textContent.includes('战斗任务')`
        ),
        true
      )
      await click('保存配置', '.documentation button')
      await waitFor(
        `document.querySelector('.document-heading h2')?.textContent.includes('战斗等待')`
      )
      taskDefinitions = JSON.parse(
        await readFile(join(workspace, 'node_config', 'task.json'), 'utf8')
      )
      const savedGroup = taskDefinitions.find((item) => item.name === 'combat_tasks')
      assert.equal(savedGroup.sub_item[0].name, 'combat_wait')
      assert.equal(
        await run(
          `document.querySelector('.document-layout').getBoundingClientRect().width >= 700`
        ),
        true
      )
      const groupRow = `document.querySelector('.document-list-row[title^="combat_tasks"]')`
      await waitFor(`!!${groupRow}`)
      assert.equal(await run(`${groupRow}?.getAttribute('aria-expanded')`), 'true')
      await run(`${groupRow}.click()`)
      assert.equal(
        await run(`!!document.querySelector('.document-list-row[title^="combat_wait"]')`),
        false
      )
      await run(`${groupRow}.click()`)
      assert.equal(
        await run(`!!document.querySelector('.document-list-row[title^="combat_wait"]')`),
        true
      )
      assert.ok(
        (await run(
          `(() => { const row = document.querySelector('.document-list-row[title^="combat_wait"]'); return row.querySelector('.document-list-label').getBoundingClientRect().left - row.querySelector('code').getBoundingClientRect().right })()`
        )) < 16
      )
      const longNodeRow = `document.querySelector('.document-list-row[title^="a_very_long_task_node_identifier"]')`
      await run(
        `document.querySelector('.document-list-row[title^="a_very_long_group_identifier"]')?.click()`
      )
      await waitFor(`!!${longNodeRow}`)
      assert.equal(
        await run(`${longNodeRow}?.querySelector('code')?.title`),
        'a_very_long_task_node_identifier_for_sidebar_layout_verification'
      )
      assert.equal(
        await run(
          `${longNodeRow}?.querySelector('.document-list-label')?.textContent.includes('挤坏布局')`
        ),
        true
      )
      assert.deepEqual(
        await run(
          `(() => { const row = document.querySelector('.document-list-row[title^="a_very_long_task_node_identifier"]'); return [window.getComputedStyle(row.querySelector('code')).whiteSpace, window.getComputedStyle(row.querySelector('.document-list-label')).whiteSpace] })()`
        ),
        ['nowrap', 'nowrap']
      )
      await waitFor(
        `[...document.querySelectorAll('.node-tree-aside .el-sub-menu__title')].some(e => e.textContent.includes('战斗任务'))`,
        mainWindow
      )
      await run(
        `document.querySelector('.document-list nav button code')?.closest('button').click()`
      )
      assert.equal(
        await run(`document.querySelectorAll('.document-list nav button code').length >= 2`),
        true
      )
      await mkdir(resolve('node_modules/.cache/bt-editor-tests'), { recursive: true })
      await writeFile(
        resolve('node_modules/.cache/bt-editor-tests/docs-desktop.png'),
        (await window.webContents.capturePage()).toPNG()
      )
      await click('编辑', '.documentation button')
      await field('参数说明', '存在外部修改时不能覆盖')
      const taskPath = join(workspace, 'node_config', 'task.json')
      const externalContent = (await readFile(taskPath, 'utf8')) + '\n'
      await writeFile(taskPath, externalContent)
      await click('保存配置', '.documentation button')
      await waitFor(
        `document.querySelector('.el-alert')?.textContent.includes('其他窗口或程序修改')`
      )
      assert.equal(await readFile(taskPath, 'utf8'), externalContent)
      await discardDraft(true)
      await click('服务', '.documentation .el-radio-button')
      await waitFor(
        `document.querySelector('.document-heading h2')?.textContent.includes('示例服务')`
      )
      window.setContentSize(800, 800)
      await waitFor('window.innerWidth === 800')
      await run(
        `new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))`
      )
      await new Promise((done) => setTimeout(done, 200))
      assert.ok(
        await run(
          `(() => { const e = document.querySelector('.document-body'); return e.scrollWidth <= e.clientWidth + 1 })()`
        )
      )
      await writeFile(
        resolve('node_modules/.cache/bt-editor-tests/docs-compact.png'),
        (await window.webContents.capturePage()).toPNG()
      )
      await click('编辑', '.documentation button')
      window.setContentSize(420, 820)
      await waitFor('window.innerWidth === 420')
      await run(
        `new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))`
      )
      await new Promise((done) => setTimeout(done, 200))
      assert.ok(
        await run(
          `(() => { const e = document.querySelector('.document-body'); return e.scrollWidth <= e.clientWidth + 1 })()`
        )
      )
      await writeFile(
        resolve('node_modules/.cache/bt-editor-tests/docs-narrow-edit.png'),
        (await window.webContents.capturePage()).toPNG()
      )
      await click('取消', '.documentation button')
      await waitFor(`!document.querySelector('.definition-form')`)
      assert.equal(await run(`document.querySelectorAll('.el-message-box').length`), 0)
      await click('参数类型', '.documentation .el-radio-button')
      await waitFor(`document.querySelector('.types-layout nav button')`)
      for (const name of ['number', 'string', 'select', 'switch']) {
        await run(
          `[...document.querySelectorAll('.types-layout nav button')].find(e => e.querySelector('strong')?.textContent === ${quote(name)}).click()`
        )
        await waitFor(`document.querySelector('.types-editor h2')?.textContent === ${quote(name)}`)
        assert.equal(
          await run(
            `[...document.querySelectorAll('.types-editor header button')].find(e => e.textContent.trim() === '编辑').disabled`
          ),
          true
        )
        assert.equal(
          await run(
            `document.querySelector('.types-editor [aria-label="删除未引用类型"]').disabled`
          ),
          true
        )
      }
      await click('复制', '.types-editor button')
      await field('字段名', 'custom-switch')
      await click('保存类型', '.types-editor button')
      await waitFor(`document.querySelector('.types-editor h2')?.textContent === 'custom-switch'`)
      const copiedTypes = JSON.parse(
        await readFile(join(workspace, 'node_config', 'property_types.json'), 'utf8')
      )
      assert.equal(copiedTypes['custom-switch'].type, 'switch')
      for (const name of ['number', 'string', 'select', 'switch'])
        assert.equal(Object.hasOwn(copiedTypes, name), false)
      await click('新增类型', '.documentation button')
      await field('字段名', 'test-text')
      await field('参数说明', '共享文本类型')
      await click('保存类型', '.types-editor button')
      await waitFor(`document.querySelector('.types-editor h2')?.textContent === 'test-text'`)
      const typesPath = join(workspace, 'node_config', 'property_types.json')
      assert.equal(
        JSON.parse(await readFile(typesPath, 'utf8'))['test-text'].tooltip,
        '共享文本类型'
      )
      await click('复制', '.types-editor button')
      await field('字段名', 'copy-text')
      await click('保存类型', '.types-editor button')
      await waitFor(`document.querySelector('.types-editor h2')?.textContent === 'copy-text'`)
      await run(`document.querySelector('.types-editor [aria-label="删除未引用类型"]').click()`)
      await waitFor(
        `document.querySelector('.el-message-box')?.textContent.includes('删除参数类型')`
      )
      await click('确定', '.el-message-box button')
      await waitFor(
        `!document.querySelector('.types-editor main')?.textContent.includes('copy-text')`
      )
      assert.equal(JSON.parse(await readFile(typesPath, 'utf8'))['copy-text'], undefined)
      await run(
        `[...document.querySelectorAll('.types-layout nav button')].find(e => e.textContent.includes('non-negative-number')).click()`
      )
      await waitFor(
        `document.querySelector('.types-editor h2')?.textContent === 'non-negative-number'`
      )
      assert.equal(
        await run(`document.querySelector('.types-editor [aria-label="删除未引用类型"]').disabled`),
        true
      )
      await click('编辑', '.types-editor button')
      assert.equal(
        await run(
          `document.querySelector('.types-editor .el-select').classList.contains('is-disabled') || !!document.querySelector('.types-editor .el-select .is-disabled')`
        ),
        true
      )
      for (const width of [1360, 420]) {
        window.setContentSize(width, 900)
        await waitFor(`window.innerWidth === ${width}`)
        await new Promise((done) => setTimeout(done, 250))
        assert.ok(
          await run(
            `(() => { const e = document.querySelector('.types-layout main'); return e.scrollWidth <= e.clientWidth + 1 })()`
          )
        )
        await writeFile(
          resolve(`node_modules/.cache/bt-editor-tests/types-${width}.png`),
          (await window.webContents.capturePage()).toPNG()
        )
      }
      await click('取消', '.types-editor button')
      assert.equal(await readFile(filePath, 'utf8'), content)
      assert.deepEqual(failures, [])
      console.log(
        'Documentation UI passed: view, parameter docs, Markdown, add, copy/cancel, Ctrl+S, conflict, compact layout; BT unchanged'
      )
    } catch (error) {
      exitCode = 1
      console.error(error)
      console.error(failures)
      if (!window.isDestroyed()) console.error(await run('document.body.innerText'))
    } finally {
      documentationWindow?.destroy()
      mainWindow.destroy()
      await new Promise((done) => setTimeout(done, 200))
      try {
        await rm(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      } catch (error) {
        console.warn(`测试临时目录未完全清理：${String(error)}`)
      }
      clearTimeout(deadline)
      app.exit(exitCode)
    }
  })
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })
