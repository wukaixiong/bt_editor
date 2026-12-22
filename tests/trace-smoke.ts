import { app, BrowserWindow, clipboard, ClipboardItem, ipcMain, Menu } from 'electron'
import assert from 'node:assert/strict'
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createTraceManifest, type TraceRecording, type TraceEvent } from '../src/shared/trace'
import { readTraceFile } from '../src/main/services/traceFiles'
import { createExportTree } from '../src/renderer/src/domain/treeExport'
import { parseBtFile } from '../src/renderer/src/infrastructure/btFile'
import { LiveTraceClient } from '../src/main/services/liveTrace'
import { LiveTraceArchive } from '../src/main/services/liveTraceArchive'
import { parseTrace } from '../src/shared/trace'
import setupIPC, { registerIpcWindow } from '../src/main/ipc'
import { createLiveTraceSettingsWindows } from '../src/main/liveTraceSettingsWindow'
import { createNativeMenu } from '../src/main/nativeMenu'

const deadline = setTimeout(() => {
  console.error('Trace smoke test timed out')
  app.exit(1)
}, 80000)
app.on('window-all-closed', () => {})
app
  .whenReady()
  .then(async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'bt-trace-ui-'))
    const window = new BrowserWindow({
      width: 1360,
      height: 900,
      show: false,
      webPreferences: {
        partition: `trace-smoke-${process.pid}`,
        preload: resolve('out/preload/index.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        offscreen: true,
        backgroundThrottling: false
      }
    })
    const failures: string[] = []
    function watchRenderer(window: BrowserWindow) {
      window.webContents.on('preload-error', (_event, _path, error) => failures.push(error.message))
      window.webContents.on('render-process-gone', (_event, details) =>
        failures.push(details.reason)
      )
      window.webContents.on('console-message', (event) => {
        if (event.level === 'error') failures.push(event.message)
      })
    }
    watchRenderer(window)
    const entryUrl = pathToFileURL(resolve('out/renderer/index.html')).href
    const nativeMenu = process.platform === 'darwin' ? createNativeMenu() : undefined
    nativeMenu?.register(window, false)
    nativeMenu?.update(window, { editor: true })
    let settingsWindow: BrowserWindow
    const settings = createLiveTraceSettingsWindows(entryUrl, (options) => {
      settingsWindow = new BrowserWindow({
        ...options,
        frame: true,
        show: false,
        webPreferences: {
          session: window.webContents.session,
          preload: resolve('out/preload/index.js'),
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          backgroundThrottling: false
        }
      })
      nativeMenu?.registerTextEditor(settingsWindow)
      watchRenderer(settingsWindow)
      return settingsWindow
    })
    const run = (code: string) => window.webContents.executeJavaScript(code)
    const runSettings = (code: string) => settingsWindow.webContents.executeJavaScript(code)
    const quote = JSON.stringify
    async function waitForCondition(condition: () => unknown, description: string) {
      const started = Date.now()
      while (!(await condition())) {
        if (Date.now() - started > 10000) throw new Error('UI condition timed out: ' + description)
        await new Promise((done) => setTimeout(done, 50))
      }
    }
    function waitFor(code: string, execute = run) {
      return waitForCondition(() => execute(code), code)
    }
    async function clickText(text: string, selector = 'button', execute = run) {
      await execute(
        `(() => { const item = [...document.querySelectorAll(${quote(selector)})].find(e => e.textContent.trim() === ${quote(text)} && e.getClientRects().length); if (!item) throw new Error('Missing: ' + ${quote(text)}); item.click() })()`
      )
    }
    async function clickLabel(label: string, execute = run) {
      await execute(`document.querySelector('button[aria-label=${quote(label)}]').click()`)
    }
    async function openTrace() {
      await clickText('轨迹')
      await clickText('打开轨迹', '.el-dropdown-menu__item')
    }
    async function openLiveSettings() {
      await clickText('轨迹')
      await clickText('实时轨迹', '.el-dropdown-menu__item')
      await waitForCondition(
        () => settingsWindow && !settingsWindow.isDestroyed() && settingsWindow.isVisible(),
        'native live settings window visible'
      )
      await waitFor(
        `document.querySelector('.live-trace-settings input[aria-label="网关地址"]')?.matches(':enabled')`,
        runSettings
      )
      assert.equal(settingsWindow.getTitle(), '实时轨迹')
      assert.equal(settingsWindow.getParentWindow(), window)
      assert.equal(
        await run(`!!document.querySelector('.live-trace-settings, .live-trace-dialog')`),
        false
      )
    }
    function field(label: string) {
      return `document.querySelector(${quote('.live-trace-settings input[aria-label=' + JSON.stringify(label) + ']')})`
    }
    async function setInput(label: string, value: string) {
      await runSettings(
        `(() => { const e = ${field(label)}; e.value = ${quote(value)}; e.dispatchEvent(new Event('input', { bubbles: true })); })()`
      )
    }
    function openGatewayDropdown() {
      return runSettings(`(() => {
        const wrapper = document.querySelector('.gateway-profile-controls .el-select__wrapper')
        if (wrapper.querySelector('[role="combobox"]').getAttribute('aria-expanded') !== 'true') wrapper.click()
      })()`)
    }
    async function chooseGateway(name: string) {
      await openGatewayDropdown()
      await clickText(name, '.gateway-option-name', runSettings)
    }
    async function assertSettingsClosed() {
      await waitForCondition(
        () => settingsWindow.isDestroyed(),
        'native live settings window closed'
      )
      if (nativeMenu) {
        await waitForCondition(
          () => Menu.getApplicationMenu()?.getMenuItemById('trace-live'),
          'editor menu restored after closing settings'
        )
      }
    }
    async function closeSettingsVia(label: string) {
      await runSettings(`(() => {
        const button = [...document.querySelectorAll('.live-settings-actions button')]
          .find(item => item.textContent.trim() === ${quote(label)});
        if (!button) throw new Error('Missing settings button: ' + ${quote(label)});
        // 延后点击，让 executeJavaScript 先返回，再销毁该渲染窗口。
        setTimeout(() => button.click(), 50);
      })()`)
      await assertSettingsClosed()
    }
    let exitCode = 0
    try {
      await cp(resolve('resources/node_config'), join(workspace, 'node_config'), {
        recursive: true
      })
      await writeFile(
        join(workspace, 'node_config/composite.json'),
        JSON.stringify([
          { name: 'selector', label: '选择节点', icon: 'question' },
          { name: 'sequence', label: '顺序节点', icon: 'arrow-right' }
        ])
      )
      const filePath = join(workspace, 'trace-tree.bt')
      const content = JSON.stringify({
        version: 1,
        nodes: [
          { id: '0', type: 'composite', data: { name: 'sequence' } },
          {
            id: '99',
            type: 'task',
            data: {
              name: 'example_task',
              properties: [{ name: 'duration', value: 1000 }],
              decorators: [
                { name: 'example_condition', properties: [{ name: 'threshold', value: 10 }] }
              ],
              services: [
                { name: 'example_service', properties: [{ name: 'interval', value: 1000 }] }
              ]
            }
          }
        ],
        edges: [{ source: '99', target: '0' }]
      })
      // 使用无参数配置，保证 fixture 的导出值不会被默认控件字段扩充。
      for (const [kind, name] of [
        ['task', 'example_task'],
        ['decorator', 'example_condition'],
        ['service', 'example_service']
      ]) {
        await writeFile(
          join(workspace, 'node_config', kind + '.json'),
          JSON.stringify([
            {
              name,
              label: name,
              icon: 'circle',
              properties:
                kind === 'task'
                  ? [{ name: 'duration', type: 'number' }]
                  : kind === 'decorator'
                    ? [{ name: 'threshold', type: 'number' }]
                    : [{ name: 'interval', type: 'number' }]
            }
          ])
        )
      }
      await writeFile(filePath, content)
      const manifest = await createTraceManifest(
        'trace-tree.bt',
        createExportTree(parseBtFile(content))!
      )
      const { type, version, treeId, treeVersion } = manifest
      const header = { type, version, treeId, treeVersion }
      function event(
        seq: number,
        kind: TraceEvent['event'],
        nodeId?: string,
        status?: TraceEvent['status']
      ): TraceEvent {
        return {
          sessionId: 'session-a',
          actorId: 'actor-a',
          seq,
          time: seq * 400,
          tick: 1,
          event: kind,
          ...(nodeId ? { nodeId } : {}),
          ...(status ? { status } : {})
        }
      }
      const recording: TraceRecording = {
        header,
        events: [
          event(0, 'tree_start'),
          event(1, 'node_enter', '1'),
          {
            ...event(2, 'decorator_check', '2', 'success'),
            values: {
              kind: 'hp_percent',
              target: 'self',
              hp: 650,
              hpLimit: 1000,
              hpPercent: 65,
              actual: 65,
              operator: '>=',
              expected: 30,
              reason: 'condition_met',
              rawPassed: true,
              inverse: false,
              finalPassed: true
            }
          },
          {
            ...event(3, 'service_update', '3', 'running'),
            values: {
              checks: [
                {
                  name: '目标距离',
                  actual: 8,
                  operator: '<=',
                  expected: 10,
                  passed: true,
                  reasonCode: 'within_range'
                }
              ]
            }
          },
          event(4, 'node_enter', '4'),
          { ...event(5, 'property_change', '4'), values: { hp: 42 } },
          event(6, 'node_exit', '4', 'failure'),
          event(7, 'node_exit', '1', 'failure'),
          event(8, 'tree_stop'),
          { ...event(0, 'node_enter', '4'), actorId: 'actor-b' }
        ]
      }
      const tracePath = join(workspace, 'recording.jsonl')
      const saveRecording = (value: TraceRecording) =>
        writeFile(
          tracePath,
          [value.header, ...value.events].map((item) => JSON.stringify(item)).join('\n')
        )
      await saveRecording(recording)
      setupIPC({ openLiveTraceSettings: settings.open, cancelLiveTraceSettings: settings.cancel })
      registerIpcWindow(window, entryUrl)
      for (const channel of [
        'get-recent-bt-projects',
        'add-recent-bt-project',
        'window-is-maximized',
        'open-bt-file',
        'read-node-config',
        'open-trace-file',
        'connect-live-trace',
        'disconnect-live-trace',
        'ack-live-trace',
        'save-trace-file',
        'save-bt-file'
      ])
        ipcMain.removeHandler(channel)
      ipcMain.handle('get-recent-bt-projects', () => [])
      ipcMain.handle('add-recent-bt-project', () => [])
      ipcMain.handle('window-is-maximized', () => false)
      ipcMain.handle('open-bt-file', () => ({ filePath, workSpace: workspace, content }))
      ipcMain.handle('read-node-config', async (_event, _space, kind) =>
        kind === 'property-types'
          ? '{}'
          : readFile(join(workspace, 'node_config', kind + '.json'), 'utf8')
      )
      ipcMain.handle('open-trace-file', () => readTraceFile(tracePath))
      let liveSocket: WebSocket
      const liveAcks: number[] = []
      const sendLive = (packet: unknown) =>
        liveSocket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(packet) }))
      const liveClient = new LiveTraceClient(
        (notification) => window.webContents.send('live-trace', notification),
        () => {
          liveSocket = {
            close: () => {},
            send: (text: string) => {
              const message = JSON.parse(text)
              if (message.type === 'subscribe') {
                sendLive({ type: 'ready' })
                sendLive({
                  type: 'batch',
                  id: 1,
                  items: [
                    { type: 'stream', key: 1, header },
                    ...recording.events
                      .slice(0, 5)
                      .map((event) => ({ type: 'event', key: 1, event }))
                  ]
                })
              } else liveAcks.push(message.id)
            }
          } as unknown as WebSocket
          setTimeout(() => liveSocket.onopen?.(new Event('open')), 10)
          return liveSocket
        }
      )
      let archive: LiveTraceArchive | undefined
      ipcMain.handle('connect-live-trace', async (_event, options) => {
        archive = options.recordToFile ? await LiveTraceArchive.create(workspace) : undefined
        liveClient.connect(options, archive)
      })
      ipcMain.handle('disconnect-live-trace', () => liveClient.disconnect())
      ipcMain.handle('ack-live-trace', (_event, id, batch) => liveClient.acknowledge(id, batch))
      let savedTrace: TraceRecording | undefined
      ipcMain.handle('save-trace-file', (_event, value) => {
        savedTrace = value
        return { filePath: join(workspace, 'manual-trace.jsonl') }
      })
      let saves = 0
      ipcMain.handle('save-bt-file', () => {
        saves++
        throw new Error('Replay must not save')
      })
      await window.loadFile(resolve('out/renderer/index.html'))
      await waitFor(`document.body.innerText.includes('打开项目')`)
      await clickText('打开项目')
      await waitFor(
        `document.querySelector('.task-node') && !document.querySelector('.layout-loading-overlay')`
      )
      assert.equal(
        await run(
          `document.querySelector('[data-node-role="sequence"] .node-icon svg')?.dataset.icon`
        ),
        'bt-sequence'
      )
      await clickText('组合节点', '.el-sub-menu__title')
      assert.deepEqual(
        await run(`[...document.querySelectorAll('.node-tree-aside .el-menu-item')]
          .filter(item => item.getClientRects().length)
          .map(item => [item.textContent.trim(), item.querySelector('svg')?.dataset.icon])`),
        [
          ['选择节点', 'bt-selector'],
          ['顺序节点', 'bt-sequence']
        ]
      )
      await clickText('组合节点', '.el-sub-menu__title')
      await clickText('轨迹')
      await clickText('轨迹说明', '.el-dropdown-menu__item')
      await waitFor(`!!document.querySelector('.trace-legend-dialog .trace-legend-entry')`)
      assert.equal(await run(`document.querySelectorAll('.node[data-trace-status]').length`), 0)
      assert.deepEqual(
        await run(`(() => {
          const dialog = document.querySelector('.trace-legend-dialog')
          const state = (selector, pseudo) => getComputedStyle(dialog.querySelector(selector), pseudo)
          const sample = dialog.querySelector('[data-trace-kind="check"][data-trace-status="success"]')
          const activation = getComputedStyle(sample, '::before')
          const result = getComputedStyle(sample, '::after')
          const content = dialog.querySelector('.trace-legend').getBoundingClientRect()
          return {
            examples: dialog.querySelectorAll('.trace-legend-mark').length,
            running: state('[data-trace-status="running"]', '::after').borderTopColor,
            failure: state('[data-trace-status="failure"]:not([data-trace-kind])', '::after').borderTopColor,
            error: state('[data-trace-status="error"]', '::after').borderTopColor,
            pass: result.backgroundColor,
            notPassed: state('[data-trace-kind="check"][data-trace-status="failure"]', '::after').backgroundColor,
            checkShape: result.borderRadius,
            verticallyOrdered: parseFloat(activation.top) < parseFloat(result.top),
            leftClearance: sample.getBoundingClientRect().left + parseFloat(activation.left) - content.left >= 10,
            runs: [...dialog.querySelectorAll('.trace-result-pill')].map(item => item.dataset.traceStatus),
            active: state('[data-trace-active="true"]', '::before').backgroundColor,
            activeShape: state('[data-trace-active="true"]', '::before').borderRadius,
            activeAnimation: state('[data-trace-active="true"]', '::before').animationName,
            selected: state('.node-part-selected').boxShadow !== 'none'
          }
        })()`),
        {
          examples: 10,
          running: 'rgb(255, 210, 75)',
          failure: 'rgb(183, 73, 80)',
          error: 'rgb(255, 71, 56)',
          pass: 'rgb(46, 230, 138)',
          notPassed: 'rgb(183, 73, 80)',
          checkShape: '50%',
          verticallyOrdered: true,
          leftClearance: true,
          runs: ['success', 'failure', 'success', 'failure', 'running'],
          active: 'rgb(99, 255, 241)',
          activeShape: '50%',
          activeAnimation: (await run(`matchMedia('(prefers-reduced-motion: reduce)').matches`))
            ? 'none'
            : 'trace-active-breathe',
          selected: true
        }
      )
      if (!(await run(`matchMedia('(prefers-reduced-motion: reduce)').matches`))) {
        const { resting, peak } = await run(`(() => {
          const marker = document.querySelector('.trace-legend-mark[data-trace-active="true"]')
          const breathing = marker.getAnimations({ subtree: true }).find(
            animation => animation.animationName === 'trace-active-breathe'
          )
          breathing.pause()
          function sample(time) {
            breathing.currentTime = time
            const style = getComputedStyle(marker, '::before')
            return {
              dot: [style.width, style.height, style.transform, style.opacity],
              ring: style.boxShadow
            }
          }
          const resting = sample(0)
          const peak = sample(breathing.effect.getTiming().duration / 2)
          breathing.play()
          return { resting, peak }
        })()`)
        assert.deepEqual(resting.dot, ['8px', '8px', 'matrix(1, 0, 0, 1, 0, -4)', '1'])
        assert.deepEqual(peak.dot, resting.dot)
        assert.match(resting.ring, /0px 0px 0px 1px/)
        assert.match(peak.ring, /0px 0px 0px 3px/)
      }
      await clickText('关闭', '.trace-legend-dialog button')
      await waitFor(`!document.querySelector('.trace-legend-dialog')?.getClientRects().length`)
      const canvasGutters = `(() => {
        const node = document.querySelector('.task-node')
        return [node.offsetLeft, node.parentElement.offsetWidth - node.offsetLeft - node.offsetWidth]
      })()`
      assert.deepEqual(await run(canvasGutters), [24, 24])

      const runEvents = [event(0, 'tree_start')]
      for (let index = 0; index < 6; index++) {
        runEvents.push(event(runEvents.length, 'node_enter', '4'))
        runEvents.push(event(runEvents.length, 'node_exit', '4', index % 2 ? 'failure' : 'success'))
      }
      runEvents.push(event(13, 'node_enter', '4'))
      await saveRecording({ header, events: runEvents })
      await openTrace()
      await waitFor(`document.querySelector('.trace-counter')?.textContent.includes('0 / 14')`)
      await run(
        `document.querySelector('.trace-timeline [role="slider"]').dispatchEvent(new KeyboardEvent('keydown', {key:'End',code:'End',bubbles:true}))`
      )
      await waitFor(`document.querySelector('.trace-counter')?.textContent.includes('14 / 14')`)
      await waitFor(`document.querySelectorAll('.task-node .trace-result-pill').length === 5`)
      await new Promise((done) => setTimeout(done, 220))
      assert.deepEqual(
        await run(`[...document.querySelectorAll('.task-node .trace-result-pill')].map(item => ({
          state: item.dataset.traceStatus,
          opacity: Number(getComputedStyle(item).opacity),
          color: getComputedStyle(item).backgroundColor
        }))`),
        [
          { state: 'success', opacity: 0.2, color: 'rgb(46, 230, 138)' },
          { state: 'failure', opacity: 0.4, color: 'rgb(183, 73, 80)' },
          { state: 'success', opacity: 0.6, color: 'rgb(46, 230, 138)' },
          { state: 'failure', opacity: 0.8, color: 'rgb(183, 73, 80)' },
          { state: 'running', opacity: 1, color: 'rgb(255, 210, 75)' }
        ]
      )
      assert.deepEqual(await run(canvasGutters), [24, 24])
      assert.deepEqual(
        await run(`(() => {
          const card = document.querySelector('.task-node')
          const cardBounds = card.getBoundingClientRect()
          const zoom = cardBounds.width / card.offsetWidth
          const markers = card.querySelector('.trace-result-history').getBoundingClientRect()
          const pill = getComputedStyle(card.querySelector('.trace-result-pill'))
          return {
            width: Math.round(parseFloat(pill.width) * 10) / 10,
            height: Math.round(parseFloat(pill.height) * 10) / 10,
            gap: Math.round((markers.left - cardBounds.right) / zoom),
            fits: markers.right <= card.parentElement.getBoundingClientRect().right
          }
        })()`),
        { width: 9.6, height: 3.6, gap: 3, fits: true }
      )
      await clickLabel('上一事件')
      await waitFor(`document.querySelector('.trace-counter')?.textContent.includes('13 / 14')`)
      await waitFor(
        `!document.querySelector('.task-node .trace-result-pill[data-trace-status="running"]')`
      )
      await clickLabel('回到起点')
      await waitFor(`!document.querySelector('.task-node .trace-result-history')`)
      await saveRecording(recording)
      await openTrace()
      await waitFor(`document.querySelector('.trace-counter')?.textContent.includes('0 / 9')`)
      // 用长列表验证拖动后的虚拟行覆盖整个可视区，而不只是改变面板外框。
      await saveRecording({
        header,
        events: Array.from({ length: 80 }, (_, index) =>
          event(index, index ? 'tick_start' : 'tree_start')
        )
      })
      await openTrace()
      await waitFor(`document.querySelector('.trace-counter')?.textContent.includes('0 / 80')`)
      const panelHeight = () =>
        run(`document.querySelector('.trace-panel').getBoundingClientRect().height`)
      const initialHeight = await panelHeight()
      const initialViewport = await run(
        `document.querySelector('.trace-event-scrollbar .el-scrollbar__wrap').clientHeight`
      )
      async function dragPanel(delta: number) {
        const point = await run(
          `(() => { const r = document.querySelector('.trace-resizer').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`
        )
        window.webContents.sendInputEvent({
          type: 'mouseDown',
          ...point,
          button: 'left',
          clickCount: 1
        })
        window.webContents.sendInputEvent({
          type: 'mouseMove',
          x: point.x,
          y: point.y - delta,
          button: 'left'
        })
        window.webContents.sendInputEvent({
          type: 'mouseUp',
          x: point.x,
          y: point.y - delta,
          button: 'left',
          clickCount: 1
        })
      }
      await dragPanel(180)
      await waitFor(
        `document.querySelector('.trace-panel').getBoundingClientRect().height >= ${initialHeight + 170}`
      )
      await waitFor(
        `document.querySelector('.trace-event-scrollbar .el-scrollbar__wrap').clientHeight >= ${initialViewport + 170}`
      )
      assert.ok(await run(`document.querySelectorAll('.trace-event-row').length > 10`))
      assert.equal(await run(`document.body.style.userSelect`), '')
      const expandedHeight = await panelHeight()
      assert.equal(
        await run(`Number(localStorage.getItem('bt-editor.trace-panel-height'))`),
        expandedHeight
      )
      await run(
        `new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))`
      )
      await mkdir(resolve('tmp/trace-smoke'), { recursive: true })
      await writeFile(
        resolve('tmp/trace-smoke/resized-panel.png'),
        (await window.webContents.capturePage()).toPNG()
      )
      window.setSize(720, 650)
      await waitFor(
        `document.querySelector('.trace-panel').getBoundingClientRect().height === Number(document.querySelector('.trace-resizer').getAttribute('aria-valuemax'))`
      )
      assert.ok(
        await run(`document.querySelector('.flow-host').getBoundingClientRect().height >= 159`)
      )
      assert.ok(
        await run(
          `document.querySelector('.trace-event-scrollbar .el-scrollbar__wrap').clientHeight > 0`
        )
      )
      await run(
        `new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))`
      )
      await writeFile(
        resolve('tmp/trace-smoke/resized-panel-narrow.png'),
        (await window.webContents.capturePage()).toPNG()
      )
      window.setSize(1360, 900)
      await waitFor(
        `document.querySelector('.trace-panel').getBoundingClientRect().height === ${expandedHeight}`
      )
      await clickLabel('关闭轨迹')
      await openTrace()
      await waitFor(
        `document.querySelector('.trace-panel')?.getBoundingClientRect().height === ${expandedHeight}`
      )
      const resizeKey = (key: string) =>
        run(
          `document.querySelector('.trace-resizer').dispatchEvent(new KeyboardEvent('keydown', {key:${quote(key)}, bubbles:true}))`
        )
      await resizeKey('End')
      await waitFor(
        `document.querySelector('.trace-panel').getBoundingClientRect().height === Number(document.querySelector('.trace-resizer').getAttribute('aria-valuemax'))`
      )
      assert.ok(
        await run(`document.querySelector('.flow-host').getBoundingClientRect().height >= 159`)
      )
      await dragPanel(-1000)
      await waitFor(
        `document.querySelector('.trace-panel').getBoundingClientRect().height === Number(document.querySelector('.trace-resizer').getAttribute('aria-valuemin'))`
      )
      await run(
        `document.querySelector('.trace-resizer').dispatchEvent(new MouseEvent('dblclick', {bubbles:true}))`
      )
      await waitFor(`document.querySelector('.trace-panel').getBoundingClientRect().height === 300`)
      await saveRecording(recording)
      await openTrace()
      await waitFor(`document.querySelector('.trace-counter')?.textContent.includes('0 / 9')`)
      assert.equal(await run(`document.querySelector('.trace-warning')?.textContent ?? ''`), '')
      await clickLabel('下一次失败')
      await waitFor(`document.querySelector('.trace-counter').textContent.includes('7 / 9')`)
      await clickText('选中节点', '.el-checkbox')
      await waitFor(`document.querySelector('input[aria-label="筛选节点 ID"]').value === '4'`)
      assert.equal(await run(`document.querySelectorAll('.trace-event-row').length`), 3)
      await clickText('选中节点', '.el-checkbox')
      await run(
        `document.querySelector('[aria-label="状态筛选"]').closest('.el-select').querySelector('.el-select__wrapper').click()`
      )
      await clickText('失败', '.el-select-dropdown__item')
      assert.equal(await run(`document.querySelectorAll('.trace-event-row').length`), 2)
      await run(
        `document.querySelector('[aria-label="状态筛选"]').closest('.el-select').querySelector('.el-select__wrapper').click()`
      )
      await clickText('全部状态', '.el-select-dropdown__item')
      await clickLabel('回到起点')
      await clickLabel('当前节点下一事件')
      await waitFor(`document.querySelector('.trace-counter').textContent.includes('5 / 9')`)
      await clickLabel('回到起点')
      for (let index = 0; index < 3; index++) await clickLabel('下一事件')
      await waitFor(
        `document.querySelector('.trace-check-details')?.textContent.includes('条件成立')`
      )
      assert.match(
        await run(`document.querySelector('.trace-check-details').textContent`),
        /65 >= 30/
      )
      await clickLabel('下一事件')
      await waitFor(
        `document.querySelector('.trace-check-details')?.textContent.includes('目标距离')`
      )
      await clickLabel('下一事件')
      assert.equal(await run(`document.querySelector('.trace-check-details') === null`), true)
      await waitFor(`document.querySelector('.task-node')?.dataset.traceStatus === 'running'`)
      assert.equal(
        await run(
          `document.querySelector('.vue-flow__edge-path')?.getAttribute('style')?.includes('255, 210, 75')`
        ),
        true
      )
      await run(`window.taskRunMarker = document.querySelector('.task-node .trace-result-pill')`)
      assert.equal(await run(`window.taskRunMarker?.dataset.traceStatus`), 'running')
      assert.equal(
        await run(
          `document.querySelector('.composite-node .trace-result-pill')?.dataset.traceStatus`
        ),
        'running'
      )
      assert.equal(
        await run(
          `document.querySelectorAll('.decorator-node .trace-result-pill, .service-node .trace-result-pill').length`
        ),
        0
      )
      assert.equal(
        await run(`document.querySelector('.decorator-node').dataset.traceStatus`),
        'success'
      )
      assert.equal(
        await run(`document.querySelector('.service-node').dataset.traceStatus`),
        undefined
      )
      await clickLabel('下一事件')
      await waitFor(`document.querySelector('.trace-detail').textContent.includes('42')`)
      await clickLabel('下一事件')
      await waitFor(`document.querySelector('.task-node').dataset.traceStatus === 'failure'`)
      assert.equal(
        await run(
          `document.querySelector('.vue-flow__edge-path')?.getAttribute('style')?.includes('255, 210, 75')`
        ),
        false
      )
      assert.match(await run(`document.querySelector('.trace-detail').textContent`), /800 ms/)
      assert.equal(
        await run(
          `window.taskRunMarker === document.querySelector('.task-node .trace-result-pill') && window.taskRunMarker.dataset.traceStatus === 'failure'`
        ),
        true
      )
      await clickLabel('上一事件')
      await waitFor(`document.querySelector('.task-node').dataset.traceStatus === 'running'`)
      await clickLabel('定位轨迹节点')
      await waitFor(`document.querySelector('.task-node').classList.contains('node-part-selected')`)
      await new Promise((done) => setTimeout(done, 400))
      window.webContents.invalidate()
      await new Promise((done) => setTimeout(done, 150))
      await writeFile(
        resolve('tmp/trace-smoke/desktop.png'),
        (await window.webContents.capturePage()).toPNG()
      )
      await run(
        `document.querySelector('.trace-timeline [role="slider"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'End', code: 'End', bubbles: true }))`
      )
      await waitFor(`document.querySelector('.trace-counter').textContent.includes('9 / 9')`)
      assert.equal(
        await run(`document.querySelector('.service-node').dataset.traceStatus`),
        undefined
      )
      await clickLabel('回到起点')
      await waitFor(`document.querySelectorAll('.node[data-trace-status]').length === 0`)
      await clickLabel('播放')
      await waitFor(`document.querySelector('button[aria-label="暂停"]')`)
      await clickLabel('暂停')
      const paused = await run(`document.querySelector('.trace-counter').textContent`)
      await new Promise((done) => setTimeout(done, 500))
      assert.equal(await run(`document.querySelector('.trace-counter').textContent`), paused)
      await run(`document.querySelector('.trace-stream .el-select__wrapper').click()`)
      await clickText('session-a / actor-b', '.el-select-dropdown__item')
      await waitFor(`document.querySelector('.trace-counter').textContent.includes('0 / 1')`)
      assert.equal(await run(`document.querySelectorAll('.node[data-trace-status]').length`), 0)
      async function checkLiveUI() {
        await openLiveSettings()
        await clickLabel('新建连接配置', runSettings)
        await setInput('配置名称', '远程测试')
        if (nativeMenu) {
          settingsWindow.focus()
          await waitForCondition(
            () => BrowserWindow.getFocusedWindow() === settingsWindow,
            'native settings focused'
          )
          await waitForCondition(() => {
            const roles = Menu.getApplicationMenu()?.items.flatMap(
              (item) => item.submenu?.items.map((subitem) => subitem.role?.toLowerCase()) ?? []
            )
            return ['cut', 'copy', 'paste', 'selectall'].every((role) => roles?.includes(role))
          }, 'native text edit roles in application menu')
        }
        const nameInput = `document.querySelector('input[aria-label="配置名称"]')`
        await runSettings(`${nameInput}.focus()`)
        const modifiers: Electron.KeyboardInputEvent['modifiers'] = [
          process.platform === 'darwin' ? 'meta' : 'control'
        ]
        function editInput(keyCode: string, action: string) {
          if (nativeMenu) {
            // webContents 输入事件不会经过 AppKit 的菜单快捷键分发。
            Menu.sendActionToFirstResponder(action)
            return
          }
          settingsWindow.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
          settingsWindow.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
        }
        editInput('A', 'selectAll:')
        await waitFor(
          `${nameInput}.selectionStart === 0 && ${nameInput}.selectionEnd === 4`,
          runSettings
        )
        const clipboardItems = await Promise.all(
          (await clipboard.read()).map(
            async (item) =>
              new ClipboardItem(
                Object.fromEntries(
                  await Promise.all(
                    item.types.map(async (type) => [type, await item.getType(type)])
                  )
                )
              )
          )
        )
        try {
          clipboard.clear()
          editInput('C', 'copy:')
          await waitForCondition(
            async () => (await clipboard.readText()) === '远程测试',
            'copy via native edit action'
          )
          await clipboard.writeText('粘贴成功')
          editInput('V', 'paste:')
          await waitFor(`${nameInput}.value === '粘贴成功'`, runSettings)
        } finally {
          if (clipboardItems.length) await clipboard.write(clipboardItems)
          else clipboard.clear()
        }
        await setInput('配置名称', '远程测试')
        await setInput('网关地址', 'tcp://10.0.0.8:17702')
        await setInput('访问令牌', 'remote-token')
        await clickLabel('保存连接配置', runSettings)
        await clickText('保存到文件', '.el-checkbox', runSettings)
        await clickLabel('新建连接配置', runSettings)
        await setInput('配置名称', '本机测试')
        await setInput('网关地址', 'tcp://127.0.0.1:17702')
        await setInput('访问令牌', '')
        await clickLabel('保存连接配置', runSettings)
        await chooseGateway('远程测试')
        assert.equal(
          await runSettings(`document.querySelector('input[aria-label="网关地址"]').value`),
          'tcp://10.0.0.8:17702'
        )
        assert.equal(
          await runSettings(`document.querySelector('input[aria-label="访问令牌"]').value`),
          'remote-token'
        )
        await chooseGateway('本机测试')
        assert.equal(
          await runSettings(`document.querySelector('input[aria-label="访问令牌"]').value`),
          ''
        )
        await clickText('连接', 'button', runSettings)
        await waitFor(
          `document.querySelector('.live-settings-error')?.textContent.includes('怪物实例 ID')`,
          runSettings
        )
        await setInput('怪物实例 ID', '123')
        await new Promise((done) => setTimeout(done, 120))
        await writeFile(
          resolve('tmp/trace-smoke/live-settings.png'),
          (await settingsWindow.webContents.capturePage()).toPNG()
        )
        await closeSettingsVia('连接')
        await waitFor(`document.querySelector('.trace-counter')?.textContent.includes('5 / 5')`)
        await waitFor(`document.querySelector('.task-node').dataset.traceStatus === 'running'`)
        assert.equal(
          await run(`document.querySelector('button[aria-label="保存轨迹"]').disabled`),
          true
        )
        assert.deepEqual(liveAcks, [1])
        await clickLabel('暂停')
        sendLive({
          type: 'batch',
          id: 2,
          items: recording.events.slice(5, 7).map((event) => ({ type: 'event', key: 1, event }))
        })
        await waitFor(`document.querySelector('.trace-counter')?.textContent.includes('5 / 7')`)
        assert.equal(
          await run(`document.querySelector('.task-node').dataset.traceStatus`),
          'running'
        )
        await clickLabel('跟随最新事件')
        await waitFor(`document.querySelector('.task-node').dataset.traceStatus === 'failure'`)
        assert.deepEqual(liveAcks, [1, 2])
        await clickLabel('暂停')
        sendLive({
          type: 'batch',
          id: 3,
          items: [
            { type: 'event', key: 1, event: event(7, 'tree_stop') },
            { type: 'stream', key: 2, header },
            ...[event(0, 'tree_start'), event(1, 'node_enter', '4')].map((item) => ({
              type: 'event',
              key: 2,
              event: { ...item, sessionId: 'session-restarted' }
            }))
          ]
        })
        // 重启不打断历史回看；恢复跟随后只显示新一轮的节点状态。
        await waitFor(`document.querySelector('.trace-counter')?.textContent.includes('7 / 10')`)
        assert.equal(
          await run(`document.querySelector('.task-node').dataset.traceStatus`),
          'failure'
        )
        await clickLabel('跟随最新事件')
        await waitFor(`document.querySelector('.trace-counter')?.textContent.includes('10 / 10')`)
        assert.equal(
          await run(`document.querySelector('.task-node').dataset.traceStatus`),
          'running'
        )
        assert.equal(await run(`document.querySelector('.trace-stream') === null`), true)
        await clickLabel('上一事件')
        await waitFor(`document.querySelector('.trace-counter')?.textContent.includes('9 / 10')`)
        assert.equal(
          await run(`document.querySelector('.task-node').dataset.traceStatus`),
          undefined
        )
        await clickLabel('上一事件')
        await clickLabel('上一事件')
        assert.equal(
          await run(`document.querySelector('.task-node').dataset.traceStatus`),
          'failure'
        )
        await clickLabel('跟随最新事件')
        window.setSize(1360, 900)
        await new Promise((done) => setTimeout(done, 250))
        await writeFile(
          resolve('tmp/trace-smoke/live.png'),
          (await window.webContents.capturePage()).toPNG()
        )
        await clickLabel('断开实时连接')
        await waitFor(
          `document.querySelector('.trace-live-status')?.textContent.includes('已断开')`
        )
        assert.equal(
          await run(`document.querySelector('button[aria-label="保存轨迹"]').disabled`),
          false
        )
        await clickLabel('保存轨迹')
        await new Promise((done) => setTimeout(done, 250))
        assert.equal(savedTrace?.events.length, 10)
        assert.equal(savedTrace?.events[0].sessionId, 'session-a')
        assert.equal(savedTrace?.header.capture?.complete, false)
        await liveClient.recordingFinished
        assert.ok(archive)
        const saved = parseTrace(await readFile(join(archive.directory, 'tree_1.jsonl'), 'utf8'))
        assert.equal(saved.events.length, 10)
        assert.equal(saved.header.capture?.complete, false)
        // 重新打开录制文件也只有一个进度条，能够从头播放跨过重启边界。
        await saveRecording(saved)
        await openTrace()
        await waitFor(`document.querySelector('.trace-counter')?.textContent.includes('0 / 10')`)
        await waitFor(
          `[...document.querySelectorAll('.el-dropdown-menu')].every(e => !e.getClientRects().length)`
        )
        await clickLabel('播放')
        await waitFor(`document.querySelector('.trace-counter')?.textContent.includes('10 / 10')`)
        assert.equal(
          await run(`document.querySelector('.task-node').dataset.traceStatus`),
          'running'
        )
        await clickLabel('关闭轨迹')
        await openLiveSettings()
        assert.equal(
          await runSettings(`document.querySelector('input[aria-label="访问令牌"]').value`),
          ''
        )
        assert.equal(
          await runSettings(`document.querySelector('input[aria-label="怪物实例 ID"]').value`),
          '123'
        )
        settingsWindow.setSize(420, 385)
        await waitFor(`window.innerWidth <= 420`, runSettings)
        assert.equal(
          await runSettings(
            `document.querySelector('.live-trace-settings').scrollWidth <= window.innerWidth`
          ),
          true
        )
        await writeFile(
          resolve('tmp/trace-smoke/live-settings-narrow.png'),
          (await settingsWindow.webContents.capturePage()).toPNG()
        )
        await setInput('怪物实例 ID', '456')
        await closeSettingsVia('取消')
        await openLiveSettings()
        assert.equal(
          await runSettings(`document.querySelector('input[aria-label="怪物实例 ID"]').value`),
          '456'
        )
        settingsWindow.close()
        await assertSettingsClosed()
        await openLiveSettings()
        await clickLabel('关闭轨迹')
        await assertSettingsClosed()
      }
      async function checkDefaultGateway() {
        const storage = `JSON.parse(localStorage.getItem('bt-editor.live-gateways.v1'))`
        const defaultName = `(() => { const data = ${storage}; return data.profiles.find(item => item.id === data.defaultId)?.name })()`
        const rowActions = `Object.fromEntries([...document.querySelectorAll('.gateway-option')].map(row => [
          row.querySelector('.gateway-option-name').textContent,
          row.querySelector('.gateway-default-button').textContent.trim()
        ]))`
        async function toggleRowDefault(name: string, action: string) {
          await openGatewayDropdown()
          await clickLabel(name + ' ' + action, runSettings)
          assert.equal(
            await runSettings(
              `document.querySelector('.gateway-profile-controls [role="combobox"]').getAttribute('aria-expanded')`
            ),
            'true'
          )
        }
        // 模拟旧版只保存网关地址和令牌的配置。
        await run(`(() => {
          const data = ${storage};
          delete data.profiles.find(profile => profile.name === '远程测试').target;
          delete data.defaultId;
          localStorage.setItem('bt-editor.live-gateways.v1', JSON.stringify(data));
        })()`)
        await openLiveSettings()
        await setInput('怪物实例 ID', '999')
        await toggleRowDefault('本机测试', '设为默认')
        assert.equal(await runSettings(defaultName), '本机测试')
        assert.deepEqual(await runSettings(rowActions), {
          本机测试: '取消默认',
          远程测试: '设为默认'
        })

        await toggleRowDefault('远程测试', '设为默认')
        assert.equal(await runSettings(defaultName), '远程测试')
        assert.deepEqual(await runSettings(rowActions), {
          本机测试: '设为默认',
          远程测试: '取消默认'
        })
        assert.equal(await runSettings(`${field('配置名称')}.value`), '本机测试')
        assert.equal(await runSettings(`${field('怪物实例 ID')}.value`), '999')
        assert.deepEqual(
          await runSettings(`${storage}.profiles.find(item => item.name === '远程测试').target`),
          { sceneId: 1, lineId: 1, monId: '', seconds: 30, recordToFile: false }
        )
        await chooseGateway('远程测试')
        const values = [
          ['配置名称', '远程测试'],
          ['网关地址', 'tcp://10.0.0.8:17702'],
          ['访问令牌', 'remote-token'],
          ['场景 ID', '42'],
          ['线路 ID', '7'],
          ['怪物实例 ID', '18446744073709551615'],
          ['采集时长', '63']
        ]
        for (const [label, value] of values.slice(3)) await setInput(label, value)
        const recording = `document.querySelector('.live-trace-settings .el-checkbox input').checked`
        if (!(await runSettings(recording)))
          await clickText('保存到文件', '.el-checkbox', runSettings)
        await clickLabel('保存连接配置', runSettings)
        assert.equal(await runSettings(defaultName), '远程测试')
        await chooseGateway('本机测试')
        await closeSettingsVia('取消')
        await window.loadURL(entryUrl)
        await waitFor(`document.body.innerText.includes('打开项目')`)
        await clickText('打开项目')
        await waitFor(
          `document.querySelector('.task-node') && !document.querySelector('.layout-loading-overlay')`
        )
        await openLiveSettings()
        for (const [label, value] of values)
          assert.equal(await runSettings(`${field(label)}.value`), value, label)
        assert.equal(await runSettings(recording), true)

        await toggleRowDefault('远程测试', '取消默认')
        assert.equal(await runSettings(`${storage}.defaultId`), '')
        assert.deepEqual(await runSettings(rowActions), {
          本机测试: '设为默认',
          远程测试: '设为默认'
        })
        await chooseGateway('本机测试')
        await closeSettingsVia('取消')
      }
      const auxiliaryRecording: TraceRecording = {
        header,
        events: [
          event(0, 'tree_start'),
          {
            ...event(1, 'auxiliary_state', '2'),
            values: { kind: 'decorator', active: true, flowAbortMode: 'low_priority' }
          },
          event(2, 'decorator_check', '2', 'failure'),
          { ...event(3, 'auxiliary_state', '3'), values: { kind: 'service', active: true } },
          event(4, 'service_update', '3', 'success'),
          {
            ...event(5, 'auxiliary_state', '2'),
            values: { kind: 'decorator', active: false, flowAbortMode: 'low_priority' }
          },
          { ...event(6, 'service_update', '3', 'error'), message: 'callback exception' },
          event(7, 'service_update', '3', 'success'),
          event(8, 'tree_stop')
        ]
      }
      await saveRecording(auxiliaryRecording)
      await clickLabel('打开轨迹')
      await waitFor(`document.querySelector('.trace-counter').textContent.includes('0 / 9')`)
      for (let i = 0; i < 5; i++) await clickLabel('下一事件')
      await waitFor(`document.querySelector('.decorator-node').dataset.traceActive === 'true'`)
      assert.equal(
        await run(`document.querySelector('.decorator-node').dataset.traceStatus`),
        'failure'
      )
      assert.equal(await run(`document.querySelector('.service-node').dataset.traceActive`), 'true')
      assert.equal(
        await run(`document.querySelector('.service-node').dataset.traceStatus`),
        undefined
      )
      assert.match(
        await run(`document.querySelector('.service-node').title`),
        /服务已激活.*更新完成/
      )
      assert.doesNotMatch(await run(`document.querySelector('.service-node').title`), /成功|失败/)
      assert.match(await run(`document.querySelector('.trace-detail').textContent`), /更新完成/)
      assert.doesNotMatch(
        await run(`document.querySelector('.trace-detail').textContent`),
        /成功|失败/
      )
      assert.equal(
        await run(`document.querySelector('.trace-event-row.active [data-status]').dataset.status`),
        'updated'
      )
      assert.match(
        await run(`document.querySelector('.decorator-node').title`),
        /监听已激活.*低优先级.*未通过/
      )
      assert.equal(
        await run(
          `getComputedStyle(document.querySelector('.decorator-node'), '::before').backgroundColor`
        ),
        'rgb(99, 255, 241)'
      )
      assert.equal(
        await run(`getComputedStyle(document.querySelector('.decorator-node'), '::before').width`),
        '8px'
      )
      assert.equal(
        await run(`getComputedStyle(document.querySelector('.decorator-node'), '::before').left`),
        '-12px'
      )
      assert.equal(
        await run(
          `getComputedStyle(document.querySelector('.decorator-node'), '::before').borderLeftColor`
        ),
        'rgb(18, 59, 66)'
      )
      assert.deepEqual(
        await run(`(() => {
          const decorator = document.querySelector('.decorator-node')
          const active = getComputedStyle(decorator, '::before')
          const result = getComputedStyle(decorator, '::after')
          return {
            belowActivation: parseFloat(result.top) > parseFloat(active.top),
            sameLeft: result.left === active.left,
            color: result.backgroundColor,
            shape: result.borderRadius
          }
        })()`),
        {
          belowActivation: true,
          sameLeft: true,
          color: 'rgb(183, 73, 80)',
          shape: '50%'
        }
      )
      await run(
        `document.querySelector('[aria-label="状态筛选"]').closest('.el-select').querySelector('.el-select__wrapper').click()`
      )
      await clickText('成功', '.el-select-dropdown__item')
      assert.equal(await run(`document.querySelectorAll('.trace-event-row').length`), 0)
      await run(
        `document.querySelector('[aria-label="状态筛选"]').closest('.el-select').querySelector('.el-select__wrapper').click()`
      )
      await clickText('更新完成', '.el-select-dropdown__item')
      assert.equal(await run(`document.querySelectorAll('.trace-event-row').length`), 2)
      await run(
        `document.querySelector('[aria-label="状态筛选"]').closest('.el-select').querySelector('.el-select__wrapper').click()`
      )
      await clickText('全部状态', '.el-select-dropdown__item')
      await waitFor(`document.querySelectorAll('.trace-event-row').length === 9`)
      await new Promise((done) => setTimeout(done, 300))
      window.webContents.invalidate()
      await new Promise((done) => setTimeout(done, 150))
      await writeFile(
        resolve('tmp/trace-smoke/auxiliary-active.png'),
        (await window.webContents.capturePage()).toPNG()
      )
      await clickLabel('下一事件')
      await waitFor(`document.querySelector('.decorator-node').dataset.traceActive === 'false'`)
      assert.equal(
        await run(`document.querySelector('.decorator-node').dataset.traceStatus`),
        'failure'
      )
      await clickLabel('上一事件')
      await waitFor(`document.querySelector('.decorator-node').dataset.traceActive === 'true'`)
      await clickLabel('下一事件')
      await clickLabel('下一事件')
      await waitFor(`document.querySelector('.service-node').dataset.traceStatus === 'error'`)
      assert.equal(await run(`document.querySelector('.service-node').dataset.traceActive`), 'true')
      assert.match(await run(`document.querySelector('.trace-detail').textContent`), /更新异常/)
      assert.equal(
        await run(
          `getComputedStyle(document.querySelector('.service-node'), '::after').borderTopColor`
        ),
        'rgb(255, 71, 56)'
      )
      await clickLabel('下一事件')
      assert.equal(
        await run(`document.querySelector('.service-node').dataset.traceStatus`),
        'error'
      )
      assert.match(
        await run(`document.querySelector('.service-node').title`),
        /更新完成.*曾发生异常/
      )
      assert.doesNotMatch(await run(`document.querySelector('.service-node').title`), /成功|失败/)
      await clickLabel('下一事件')
      await waitFor(`document.querySelector('.service-node').dataset.traceActive === 'false'`)
      // 恢复原 fixture，继续兼容性及实时交互检查。
      await saveRecording(recording)
      await clickLabel('打开轨迹')
      await waitFor(`document.querySelector('.trace-counter').textContent.includes('0 / 9')`)
      for (let i = 0; i < 4; i++) await clickLabel('下一事件')
      await clickLabel('下一事件')
      await waitFor(`document.querySelector('.task-node').dataset.traceStatus === 'running'`)
      await saveRecording({ ...recording, events: [event(0, 'node_enter', '9999')] })
      await clickLabel('打开轨迹')
      await waitFor(`document.querySelector('.trace-warning')?.textContent.includes('未知节点')`)
      await saveRecording({ ...recording, events: [event(0, 'decorator_check', '4', 'success')] })
      await clickLabel('打开轨迹')
      await waitFor(`document.querySelector('.trace-warning')?.textContent.includes('类型不匹配')`)
      await saveRecording({
        ...recording,
        header: { ...header, treeVersion: 'sha256:' + '0'.repeat(64) }
      })
      await clickLabel('打开轨迹')
      await waitFor(`document.querySelector('.trace-warning')?.textContent.includes('版本不一致')`)
      for (let index = 0; index < 5; index++) await clickLabel('下一事件')
      assert.equal(await run(`document.querySelectorAll('.node[data-trace-status]').length`), 0)
      await writeFile(tracePath, '{}')
      await clickLabel('打开轨迹')
      await waitFor(`document.querySelector('.el-message--error')`)
      assert.match(await run(`document.querySelector('.trace-warning').textContent`), /版本不一致/)
      await saveRecording({
        ...recording,
        events: Array.from({ length: 10000 }, (_, index) => event(index, 'tick_start'))
      })
      await clickLabel('打开轨迹')
      await waitFor(`document.querySelector('.trace-counter').textContent.includes('0 / 10000')`)
      await run(
        `document.querySelector('.trace-timeline [role="slider"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'End', code: 'End', bubbles: true }))`
      )
      await waitFor(
        `document.querySelector('.trace-counter').textContent.includes('10000 / 10000')`
      )
      await waitFor(
        `[...document.querySelectorAll('.trace-event-row')].some(e => e.textContent.includes('#9999'))`
      )
      assert.ok(await run(`document.querySelectorAll('.trace-event-row').length <= 10`))
      await clickLabel('关闭轨迹')
      await clickText('轨迹')
      await clickText('演示轨迹（模拟）', '.el-dropdown-menu__item')
      await waitFor(`document.querySelector('.trace-source')?.textContent.includes('模拟')`)
      await clickLabel('下一 Tick')
      await waitFor(
        `document.querySelector('.trace-detail-heading')?.textContent.includes('Tick 开始')`
      )
      await clickLabel('回到起点')
      window.setSize(900, 700)
      await new Promise((done) => setTimeout(done, 250))
      await waitFor(`!document.querySelector('.el-message--error')`)
      await clickLabel('下一事件')
      await clickLabel('下一事件')
      await clickLabel('下一事件')
      await clickLabel('定位轨迹节点')
      await new Promise((done) => setTimeout(done, 200))
      assert.equal(await run(`document.documentElement.scrollWidth <= window.innerWidth`), true)
      await writeFile(
        resolve('tmp/trace-smoke/compact.png'),
        (await window.webContents.capturePage()).toPNG()
      )
      await clickLabel('关闭轨迹')
      await waitFor(`!document.querySelector('.trace-panel')`)
      assert.equal(await run(`document.querySelectorAll('.node[data-trace-status]').length`), 0)
      await checkLiveUI()
      await checkDefaultGateway()
      assert.equal(saves, 0)
      assert.equal(await readFile(filePath, 'utf8'), content)
      assert.equal(
        await run(`document.querySelector('.save-state').classList.contains('dirty')`),
        false
      )
      await window.loadFile(resolve('out/renderer/index.html'))
      await waitFor(`document.body.innerText.includes('打开项目')`)
      await clickText('打开项目')
      await waitFor(
        `document.querySelector('.task-node') && !document.querySelector('.layout-loading-overlay')`
      )
      await openLiveSettings()
      assert.equal(
        await runSettings(`document.querySelector('input[aria-label="配置名称"]').value`),
        '本机测试'
      )
      await chooseGateway('远程测试')
      assert.equal(
        await runSettings(`document.querySelector('input[aria-label="访问令牌"]').value`),
        'remote-token'
      )
      await clickLabel('删除连接配置', runSettings)
      await waitFor(
        `document.querySelector('input[aria-label="配置名称"]').value === '本机测试'`,
        runSettings
      )
      assert.equal(
        await runSettings(`document.querySelector('input[aria-label="访问令牌"]').value`),
        ''
      )
      await clickLabel('删除连接配置', runSettings)
      assert.equal(
        await runSettings(
          `JSON.parse(localStorage.getItem('bt-editor.live-gateways.v1')).profiles.length`
        ),
        0
      )
      await window.loadURL(entryUrl)
      await assertSettingsClosed()
      assert.deepEqual(failures, [])
      console.log(
        'Trace UI smoke passed: replay, attachments, versions, native live settings, native text editing, named gateway profiles and exclusive defaults, live IPC/ACK, pause/follow, disconnect, screenshots, no BT mutation'
      )
    } catch (error) {
      console.error(error)
      console.error(await run('document.body.innerText').catch(() => 'Renderer unavailable'))
      exitCode = 1
    } finally {
      clearTimeout(deadline)
      window.destroy()
      await new Promise((done) => setTimeout(done, 200))
      try {
        await rm(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      } catch (error) {
        console.warn(`测试临时目录未完全清理：${String(error)}`)
      }
      app.exit(exitCode)
    }
  })
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })
