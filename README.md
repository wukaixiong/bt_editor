# BT Editor

基于 Electron、Vue 3 和 TypeScript 的行为树编辑器。节点定义和参数来自工程配置，业务配置通过 `export.js` 导出；轨迹使用统一 JSON 协议，可接入不同语言的游戏后端。


![BT Editor 界面预览](preview.png)

## 当前功能

- 编辑组合节点、任务、装饰器和服务，支持撤销重做、子树及附件复制粘贴、自动布局。
- 新建、打开、保存行为树，记录最近工程；保存前检查树结构和参数，保存后执行工程导出脚本。
- 查看、搜索、新增、复制和编辑组合节点、任务、装饰器、服务的定义及参数文档，支持从节点直接定位文档。
- 离线轨迹回放、TCP / WebSocket 实时订阅、实时录制到文件，支持事件筛选、节点定位和判断详情。

编辑器不执行游戏 AI。节点定义提供编辑界面，节点的实际语义由后端实现；「演示轨迹（模拟）」仅用于体验回放界面。

## 开发与构建

当前技术栈：Electron 44、Vue 3.5、TypeScript 6、electron-vite 6、Vite 8、Pinia 4、Vue Flow、D3 Hierarchy、Element Plus。

推荐 Node.js 24 LTS、pnpm 12，依赖版本以 `package.json` 和锁文件为准。

```bash
pnpm install
pnpm dev
```

| 命令                | 用途                                 |
| ------------------- | ------------------------------------ |
| `pnpm dev`          | 启动开发环境，界面修改后热更新       |
| `pnpm typecheck`    | 检查主进程和 Vue / TypeScript 类型   |
| `pnpm test`         | 运行自动化回归测试                   |
| `pnpm build`        | 类型检查并构建到 `out/`              |
| `pnpm start`        | 预览 `out/` 中的已有构建，不自动构建 |
| `pnpm build:unpack` | 构建并生成可运行的未压缩应用目录     |
| `pnpm build:win`    | 构建 Windows 安装包                  |
| `pnpm build:mac`    | 构建可直接运行的 macOS 应用          |

验证构建结果时先执行 `pnpm build`，再执行 `pnpm start`。修改主进程或 preload 后，应重启编辑器再验证。

`pnpm install` 的 `postinstall` 会运行 `scripts/install-electron.mjs` 下载 Electron，再执行 `electron-builder install-app-deps`。安装脚本默认使用国内镜像，可通过 `ELECTRON_MIRROR` 覆盖；已有对应版本时跳过下载。下载中断或出现 `Electron uninstall` 时可执行：

```bash
pnpm run postinstall
```

依赖构建授权记录在 `pnpm-workspace.yaml` 的 `allowBuilds` 中，只有新增依赖需要审批时才执行 `pnpm approve-builds`。

### macOS 构建

安装 nvm 后，在项目根目录运行：

```bash
bash scripts/build-macos.sh
```

脚本使用 `.nvmrc` 指定的 Node.js 24。若 nvm 中缺少该版本，脚本会先安装。pnpm、下载缓存和依赖存储位于项目下的 `.cache/`，项目依赖位于 `node_modules/`。

Apple Silicon 的应用输出到 `dist/mac-arm64/bt_editor.app`，使用本地 ad hoc 签名。

## 工程目录

以当前 `.bt` 文件所在目录为工作目录，不需要在文件中配置 `workspace`。打开和新建对话框优先使用最近一次有效的工程目录。

```text
my-project/
├── monster.bt
├── import.js                 # 可选：旧格式转换
├── export.js                 # 可选：保存后导出业务配置
└── node_config/
    ├── composite.json        # 组合节点
    ├── task.json             # 任务
    ├── decorator.json        # 装饰器
    ├── service.json          # 服务
    └── property_types.json   # 可选：共享参数类型
```

缺少 `node_config` 时，编辑器询问是否初始化工程。确认后生成组合节点配置、任务/装饰器/服务示例及共享类型文件。默认模板只演示配置方法，不能替代已有工程的业务定义，也不会自动生成导入、导出脚本。

### 编辑与保存

- `Ctrl+S` 保存，默认同时自动整理布局，可在设置中关闭保存整理；`Ctrl+L` 单独整理。
- `.bt` 保存树结构、实例参数及运行相关设置，不保存 `position`；打开时根据实际节点尺寸重新布局。
- 节点的 `label`、`icon`、`description`、文档和参数控件配置从 `node_config` 加载，不重复写入 `.bt`。
- 保存使用原子替换。导出失败时会明确提示「BT 文件已保存，但导出失败」，已经保存的 BT 不会回滚。
- 旧版嵌套树通过工程 `import.js` 转换后在内存中打开，主动保存后才替换旧文件。

其他快捷键可按 `?` 查看。保存前会检查 BT 文件是否在外部被修改或删除；发现变化时可选择从磁盘重新加载，或将当前编辑内容另存为其他文件。编辑菜单和画布空白处右键菜单也提供从磁盘重新加载，丢弃未保存修改前会再次确认。当前尚无崩溃草稿恢复或自动历史备份。

### 节点定义与文档

四类节点文件的顶层都是数组，使用 `name` 作为稳定标识。以下为单个节点定义示例；实际 JSON 文件不包含注释。

```jsonc
{
  "name": "wait", // 稳定标识，对应后端节点类型
  "label": "等待", // 节点库显示名称
  "icon": "clock", // 图标名称
  "description": "等待 {{time}} 毫秒", // 画布摘要模板
  "help": "等待指定时长后结束。", // 节点详细说明，支持 Markdown
  "properties": [
    {
      "name": "time", // 参数字段名
      "type": "number", // number / string / select / switch，或共享类型名
      "min": 0, // 最小值
      "suffix": "毫秒", // 数字控件后缀
      "tooltip": "等待时长，毫秒", // 参数说明
      "help": "例如填写 `1000`。" // 参数详细说明
    }
  ]
}
```

`property_types.json` 定义可复用的控件配置，四类节点均可引用：

```jsonc
{
  "op-select": {
    "type": "select", // 基于内置控件
    "options": [
      { "label": "大于", "value": ">" },
      { "label": "小于等于", "value": "<=" }
    ]
  }
}
```

节点参数使用 `{ "name": "op", "type": "op-select" }` 引用；参数自身字段可覆盖共享配置。数字、字符串、布尔选项值应与后端要求保持一致。字符串支持必填、长度、正则及自定义校验提示，不支持 `formatter` / `parser` 或 `format: "list"`。

菜单「文档」可编辑组合节点、任务、装饰器和服务，支持调整参数顺序。已有节点标识和参数名不可在此删除或改名，保存时检测配置文件的外部修改冲突。保存后刷新节点库并同步当前树：不需要确认的说明、提示文案、展示配置或参数定义变化会直接生效；新增参数，或参数定义变化使已有参数值不再兼容时显示同步确认，列出变化和待处理项。配置中已不存在的旧参数会保留原值并列入同步信息，不会单独阻塞同步。确认后保留同名参数的现有值，新参数初始为空，不会自动套用新建节点的默认值。同步不会清空撤销历史，但同步本身是配置基线刷新，不进入撤销历史；当前树已有编辑的撤销、重做会按已经应用的配置重建参数和展示信息。Markdown 不执行 HTML，也不加载图片或外部链接。

「文档 -> 参数类型」可搜索、新增、复制和修改 `property_types.json` 中的共享类型，编辑控件参数、选项、默认值及校验规则，并查看控件预览和四类配置中的引用。已有类型标识不可改名；被引用的类型不能删除或更换底层控件，未引用类型可删除。保存前检查配置冲突，保存后刷新节点库并同步当前树。引用检查针对节点配置，不扫描全部 BT 文件；修改控件配置后，若已有参数值不再合法，同步确认会列出这些值。不需要确认的元数据变化直接生效；新增参数，或现有参数因定义变化不再兼容时需确认后应用，选择「稍后处理」后画布上方会保留同步入口。

默认值使用配置中的 `value`，用于新建节点或附件，节点参数自己的配置值优先于共享类型。打开已有 BT 时保留文件中的值，缺失参数仍保持空值，不自动用新默认值改写旧树。

类型列表同时展示 `number`、`string`、`select`、`switch` 四个内置类型，可查看预览和配置引用，不能编辑或删除；可以复制为新的自定义类型。内置项不写入工程的 `property_types.json`。

## 导入与导出

旧格式转换器实现 `onTreeLoad({ tree, path, projectPath })`，返回新版 `{ version: 1, nodes, edges }` 文件对象；返回结果必须通过编辑器校验。

保存时自动调用同目录 `export.js` 的 `onTreeSave(ctx)`，可自由导出 Erlang、JSON 或其他业务格式：

```js
module.exports = {
  onTreeSave(ctx) {
    ctx.fs.writeFileSync(ctx.path + '.export.json', JSON.stringify(ctx.tree, null, 2), 'utf8')
    // 接入轨迹时，将版本和编号元数据随本次业务配置一起发布。
    ctx.fs.writeFileSync(ctx.path + '.trace-map.json', JSON.stringify(ctx.trace, null, 2), 'utf8')
  }
}
```

| 字段                              | 内容                                              |
| --------------------------------- | ------------------------------------------------- |
| `ctx.tree`                        | 带导出编号的业务树结构，类型见 `src/shared/bt.ts` |
| `ctx.path`                        | 当前 BT 文件路径                                  |
| `ctx.project` / `ctx.projectPath` | 工程目录名 / 工程路径                             |
| `ctx.fs`                          | Node.js 文件系统模块                              |
| `ctx.trace`                       | 树标识、版本指纹及节点编号元数据                  |

脚本抛错或 `onTreeSave` 返回 `false` 会报告导出失败。导入、导出脚本目前在主进程执行，拥有 Node.js 权限，没有独立进程隔离和执行超时，应只打开可信工程。

## 轨迹调试

打开对应 BT 后，从「轨迹」菜单选择离线文件、演示轨迹或实时连接。

| 方式     | 使用方法                                                               |
| -------- | ---------------------------------------------------------------------- |
| 离线回放 | 打开 `.jsonl`，选择实例后播放、暂停、单步或跳转                        |
| 实时订阅 | 选择保存的网关配置，填写场景、线路、怪物实例 ID 和时长                 |
| 实时录制 | 连接前勾选「保存到文件」，选择目录；之后打开生成的 `tree_*.jsonl` 回放 |

支持按节点、事件和状态筛选，以及下一次失败、下一 Tick、当前节点下一事件跳转。详情支持通用 `values.checks` 判断条件及原有血量结构；中途快照推导的耗时显示为「已观察时长」。

同树同版本的重启记录会接入同一条时间线，通过一个进度条回放完整过程；录制和连接结束后的“保存轨迹”也包含重启前后的事件。每条时间线保留最近 100000 条事件，录制仍受采集限额约束。暂停只停止跟随，关闭轨迹或切换 BT 会断开订阅，不自动重连。树版本不匹配时可查看日志，但停用画布高亮。轨迹不会修改 BT 或撤销历史。

连接配置保存名称、地址和对应令牌；令牌可为空，本机存储不加密。支持 `tcp://`、`ws://`、`wss://`，远程明文连接适用于可信调试网络，需要传输加密时使用 WSS 或安全隧道。

完整协议、录制完整性说明及连接排错见 [轨迹协议](docs/trace-protocol.md)。具体后端的部署、启动和运维方式由对应工程单独记录。

## 代码与发布

```text
src/main/          # 窗口、IPC、受控文件操作、工程服务和实时连接
src/preload/       # 向渲染层暴露明确的 window.api 方法
src/shared/        # 跨进程类型、BT 格式、配置和轨迹协议
src/renderer/src/
  domain/          # 树查询、修改、校验、导出和布局
  infrastructure/  # 文件转换、配置加载、实时缓冲
  stores/          # 编辑、选择、配置和轨迹状态
  composables/     # 编辑命令、快捷键和文件交互
  views/           # 首页、编辑画布、属性、文档和轨迹界面
tests/             # 回归及 Electron 界面测试
```

渲染层通过受限 `window.api` 调用主进程，不暴露通用 IPC 或任意文件读写。主进程校验调用来源、参数及文件授权，工程脚本执行权限是单独的可信工程边界。

打包配置见 `electron-builder.yml`，包含构建产物、资源和运行依赖。Windows 设置中可手动检查 GitHub Releases、下载更新并重启安装。发布 Windows 更新时，为新版本创建 GitHub Release，并上传安装生成的 `latest.yml`、NSIS 安装包及其 `.blockmap` 文件；版本号必须高于用户当前版本。macOS 尚未配置发行签名和公证，Linux 尚未接入应用内更新。正式公开发布建议配置 Windows 代码签名，以减少 SmartScreen 提示。
