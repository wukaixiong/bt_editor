# 行为树轨迹协议 v1

本文定义行为树编辑器使用的离线 JSONL 文件和实时 TCP / WebSocket 消息。协议与游戏后端语言无关，Erlang、C++、Lua、Go 等后端都可以直接生成事件，或由适配器转换已有日志。

编辑器只负责记录、校验、回放和展示，不执行行为树判断。节点的实际编号来自导出结构，后端必须使用同一次导出的版本元数据。

## 使用流程

离线回放：

1. 在编辑器打开产生轨迹的 `.bt`。
2. 选择「轨迹 -> 打开轨迹」，载入 `.jsonl`。
3. 选择 session / actor，播放、暂停、单步或拖动时间轴。

实时订阅：

1. 打开与后端部署版本对应的 `.bt`。
2. 选择「轨迹 -> 实时轨迹」，填写网关地址、令牌、场景 ID、线路 ID、怪物实例 ID 和 1..300 秒时长。
3. 需要留档时勾选「保存到文件」，选择目录；主进程会为每条连续时间线创建 `tree_N.jsonl`，同树同版本的重启记录接在原文件中。

实时配置会保存名称、地址和对应令牌，令牌存放在本机编辑器数据中且不加密。令牌允许为空、短文本、中文和空格，必须与后端完全一致，最多 4096 UTF-8 字节。远程 `tcp://` / `ws://` 为明文调试连接，只应在可信网络使用；加密连接使用 `wss://` 或安全隧道。

## 树版本元数据

保存行为树时，工程 `export.js` 的 `onTreeSave(ctx)` 可以通过 `ctx.trace` 获取本次导出的轨迹元数据，并将它随业务配置发布：

```js
module.exports = {
  onTreeSave(ctx) {
    ctx.fs.writeFileSync(ctx.path + '.trace-map.json', JSON.stringify(ctx.trace, null, 2), 'utf8')
  }
}
```

`ctx.trace` 的结构如下：

```jsonc
{
  "type": "bt-trace",
  "version": 1,
  "treeId": "monster.bt",
  "treeVersion": "sha256:...",
  "nodes": [
    { "nodeId": "1", "kind": "node", "type": "sequence" },
    { "nodeId": "2", "kind": "decorator", "type": "decorator_check" },
    { "nodeId": "3", "kind": "service", "type": "service_sense" },
    { "nodeId": "4", "kind": "node", "type": "task_move" }
  ]
}
```

`treeVersion` 是编辑器对运行相关导出结构计算的完整 SHA-256，小写十六进制格式为 `sha256:` 加 64 个字符。节点标签、图标、帮助文本等展示配置不参与计算；节点顺序、参数值、附件顺序等运行内容会影响版本。

`nodeId` 是 `ctx.tree` 中的导出编号，不是 `.bt` 内部节点 ID，也不是 `node_config` 的 `name`。自定义导出脚本若重新分配业务编号，必须同时提供业务编号到导出编号的映射。

`treeId` 是 BT 文件名，区分大小写。后端直接透传发布时的版本，不需要自行实现哈希算法；指纹不包含后端代码或 `export.js` 本身的版本。文件名或版本不匹配时，编辑器仍可展示日志，但停用画布映射。

## 离线文件格式

文件使用 UTF-8 JSON Lines，每行一个 JSON 对象。第一条非空行必须是文件头，后续是事件；一个文件头对应一个树版本，可以包含多个 `(sessionId, actorId)` 实例。

```json
{"type":"bt-trace","version":1,"treeId":"monster.bt","treeVersion":"sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"}
{"sessionId":"server-1","actorId":"monster-42","seq":0,"time":0,"event":"tree_start"}
{"sessionId":"server-1","actorId":"monster-42","seq":1,"time":10,"tick":1,"event":"node_enter","nodeId":"4"}
{"sessionId":"server-1","actorId":"monster-42","seq":2,"time":12,"tick":1,"event":"property_change","nodeId":"4","values":{"distance":8}}
{"sessionId":"server-1","actorId":"monster-42","seq":3,"time":35,"tick":1,"event":"node_exit","nodeId":"4","status":"success"}
{"sessionId":"server-1","actorId":"monster-42","seq":4,"time":40,"event":"tree_stop"}
```

### 公共字段

| 字段         | 要求                                                                        |
| ------------ | --------------------------------------------------------------------------- |
| `sessionId`  | 非空字符串；一次服务器运行或采集会话的标识                                  |
| `actorId`    | 非空字符串；同一角色的多个树实例需要使用不同标识                            |
| `seq`        | 每个 `(sessionId, actorId)` 内严格递增的非负安全整数，建议从 0 开始连续编号 |
| `time`       | 非负有限数，单位毫秒；同一实例内不能倒退，建议使用单调时钟的相对时间        |
| `tick`       | 可选的非负安全整数，执行周期编号                                            |
| `event`      | 标准事件名，见下表                                                          |
| `nodeId`     | 节点事件必填，使用导出编号的字符串形式                                      |
| `status`     | `running`、`success`、`failure`、`aborted`、`error`                         |
| `durationMs` | 可选非负耗时；缺少时由编辑器根据进入和退出事件计算                          |
| `snapshot`   | 可选布尔值；`true` 表示中途补出的状态快照                                   |
| `message`    | 可选文本，最多 8192 字符                                                    |
| `values`     | 可选 JSON 对象，保存运行时详情；同一节点按字段合并                          |

### 标准事件

`auxiliary_state` 是 v1 的附属节点激活状态扩展。新版编辑器兼容旧轨迹；发送此新事件前须升级接收端，旧编辑器会拒绝未知事件。它不改变树内容版本，也不表达检查成功或失败。

```json
{
  "sessionId": "s",
  "actorId": "a",
  "seq": 1,
  "time": 10,
  "event": "auxiliary_state",
  "nodeId": "3",
  "values": {
    "kind": "decorator",
    "active": true,
    "flowAbortMode": "low_priority",
    "reason": "registered"
  }
}
```

- `nodeId` 必填；`values.kind` 为 `decorator` 或 `service`，`active` 必须是布尔值；不填写 `status`。
- 装饰器可提供 `flowAbortMode`：`none`、`self`、`low_priority`、`both`，表示配置能力，不保证一次判定已触发打断。
- `reason` 可用 `snapshot`、`registered`、`unregistered`。中途接入时建议显式上报全部附属节点，包括未激活项；后续只上报成员变化，不因调度时间变化重复发送。
- 激活表示已注册监听或调度；检查失败不取消激活。`tree_stop` 终结该实例的激活状态；停止采集或断线只保留最后已知状态，不能伪造取消事件。
- 回放向前或向后跳转及实时窗口淘汰均还原激活状态。缺少事件的旧轨迹显示“激活状态未知”，不根据检查结果推断。
- 左侧上方的青色呼吸圆点表示已激活。装饰器左侧下方的圆点表示最近一次检查结果，通过为绿色，未通过为暗红色。检查圆点显示最近一次结果，激活圆点保留到取消激活。节点运行失败使用同一暗红色边框，执行异常使用鲜红色边框。系统启用减弱动态效果时，激活圆点静态显示。
- 服务不使用任务式成功／失败边框。激活圆点表示已注册、等待或持续参与更新，不表示回调每时每刻都在执行。正常 `service_update: success` 在列表、详情及提示中显示“更新完成”，不表示业务目标达成，也不推断服务已激活。异常仍保留错误描边；旧轨迹缺少激活事件时状态为未知。
- 服务更新使用独立的“更新完成／更新中”等筛选项，不混入任务“成功／失败”筛选；协议原始 `status` 保持不变。任务 `node_exit.values` 可提供 `rawResult` / `finalResult`（使用标准状态名）解释强制结果；装饰器可提供 `rawPassed` / `inverse` / `finalPassed` 解释取反。

| 事件                      | 要求                                             |
| ------------------------- | ------------------------------------------------ |
| `tree_start`              | 清空该实例的历史节点状态                         |
| `tree_stop`               | 将仍为 `running` 的节点标记为 `aborted`          |
| `tick_start` / `tick_end` | 记录执行周期，不清除跨周期运行的节点             |
| `node_enter`              | 组合节点或任务进入，状态变为 `running`           |
| `node_exit`               | 必须提供 `success`、`failure` 或 `aborted`       |
| `decorator_check`         | 必须提供 `success` 或 `failure`                  |
| `service_update`          | 必须提供 `status`                                |
| `property_change`         | 必须提供 `nodeId` 和 `values`，只更新轨迹详情    |
| `error`                   | 可提供 `message` 和 `nodeId`，表示系统或执行异常 |

`treeId`、`sessionId`、`actorId` 和 `nodeId` 最多 256 字符且不能全为空白。`values` 按顶层字段合并，不深度合并；`null` 表示值为空，不是删除字段。

编辑器不会对事件重新排序。同一实例出现重复序号、序号倒退或时间倒退时拒绝文件；序号有间断时保留事件并提示轨迹可能不完整。离线文件允许只记录片段，不强制从序号 0 或 `tree_start` 开始。需要重新计数时使用新的 `sessionId` 或 `actorId`。

### 中途快照与耗时

中途开启采集时，可为正在运行的节点补发 `node_enter` 并设置 `snapshot: true`，而不重新执行节点。旧消息前缀 `capture snapshot;` 同样会被识别为快照。

快照推导的耗时显示为「已观察时长」，仅从采集起点计算。后端明确提供 `durationMs` 时显示该真实运行时长；不能用采集前未知的时间补零推算完整耗时。

## 通用检查详情

后端可以在 `values.checks` 中提供任意语言生成的判断详情。编辑器展示原始结果，不重新执行比较：

```jsonc
{
  "checks": [
    {
      "name": "目标距离",
      "actual": 8,
      "operator": "<=",
      "expected": 10,
      "passed": true,
      "reasonCode": "within_range",
      "message": "目标在技能范围内"
    }
  ],
  "rawPassed": true,
  "inverse": false,
  "finalPassed": true
}
```

字段含义：`actual` 是本次判断使用的实际值，`operator` 仅用于展示，`expected` 是目标值，`passed` 是后端原始判断，`reasonCode` 是稳定的机器可读原因码，`message` 是可选的人类说明。编辑器最多格式化前 20 项，完整 `values` 可以在界面原始数据中查看。

### 血量判断兼容结构

血量装饰器可以继续使用原有结构：

```jsonc
{
  "kind": "hp_percent",
  "target": "self",
  "targetMonId": "123456",
  "hp": 650,
  "hpLimit": 1000,
  "hpPercent": 65,
  "actual": 65,
  "operator": "<=",
  "expected": 30,
  "reason": "condition_not_met",
  "rawPassed": false,
  "inverse": false,
  "finalPassed": false
}
```

`kind` 支持 `hp_percent` 和 `hp_layer_percent`；层数判断的 `actual` / `expected` 可以是 `[层数, 百分比]`。`target` 为 `self` 或 `other`，目标不存在时使用 `reason: "target_not_found"`，保留条件和目标类型，不伪造血量。`finalPassed` 应与事件 `status` 一致。

层数详情可携带 `hpLayer`，其他目标可携带 `targetTypeId`；实例 ID 保持字符串。条件成立与不成立分别使用 `condition_met`、`condition_not_met`。百分比取整方式、层数比较方式和区间边界由业务后端决定，编辑器仅展示上报值，不规定业务算法。新接入的判断详情推荐使用通用 `values.checks`。

未开启采集的实例不需要构造这些详情。开启采集后，后端应复用本次判断已经读取的数据，避免额外查询和重复执行有副作用的判断。

## 录制文件完整性

编辑器实时录制时，主进程创建目录并为每条连续时间线写入 `tree_N.jsonl`，另写 `capture.json`。实时面板会保留当前订阅窗口的完整事件，连接结束后可以使用“保存轨迹”补写为单个 JSONL 文件，包含重启前后的记录；连接进行中保存按钮不可用。录制文件头增加可选的 `capture` 字段：

```json
{
  "type": "bt-trace",
  "version": 1,
  "treeId": "monster.bt",
  "treeVersion": "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "capture": { "complete": false, "reason": "recording_interrupted", "window": "subscription" }
}
```

正常结束时追加一行非业务事件：

```json
{
  "type": "bt-trace-end",
  "capture": { "complete": true, "reason": "timeout", "window": "subscription" }
}
```

结束标记不参与时间轴，之后不能再有数据；新版编辑器用结束标记覆盖文件头的完整性信息。只有后端报告 `complete: true` 且本机写入成功时才标记完整。手动断开、断线、非法数据、写入失败和超限均为不完整。`complete` 只表示本次订阅窗口完整，不表示怪物整个生命周期完整。

旧的没有 `capture` 的 JSONL 仍可读取，但完整性为未知。新编辑器生成的结束标记是 v1 扩展，旧编辑器可能无法读取。

录制批次写盘成功后才交付界面，界面消费后再 ACK；磁盘慢或写入失败会停止采集，避免无限积压。`capture.json` 汇总树文件、事件数和结束原因，不含连接令牌。录制目录需要自行清理。进程崩溃可能留下缺少结束标记或末行损坏的文件，当前不自动修复。

后端直接生成离线文件时，也可使用上述 `capture` 和结束标记声明采集完整性。编辑器不会读取后端自定义的旁路标记文件，适配器需要将其转换成协议中的完整性信息；未提供时视为未知。实时勾选「保存到文件」只在编辑器本地落盘，不另开后端离线采集会话。

## 实时传输

Electron 主进程建立 TCP / WebSocket 连接，渲染层不直接访问网络。支持：

- TCP：`tcp://host:port`，四字节无符号大端长度加 UTF-8 JSON，长度不包含自身。
- WebSocket：`ws://` 或 `wss://` 文本消息，直接承载相同 JSON，不加长度头。

TCP 单帧和 WebSocket 单消息最多 262144 字节；客户端订阅和 ACK 最多 4096 字节；实时会话最多 16 MiB。零长度帧、超长消息和非法 UTF-8 必须关闭连接。

TCP 长度是 UTF-8 字节数，不是字符数；接收方需要处理半包和粘包。TCP 地址必须包含端口且不带业务路径；WS/WSS 可以带路径。所有地址均不得包含用户名、密码、查询参数或片段，令牌仅在订阅消息中发送。

### 客户端订阅

连接建立后发送：

```json
{
  "type": "subscribe",
  "token": "",
  "sceneId": 1,
  "lineId": 1,
  "monId": "123456789012345678",
  "seconds": 30
}
```

`monId` 使用十进制字符串，支持 64 位无符号实例 ID；`seconds` 范围为 1..300。订阅成功返回 `{"type":"ready"}`，初始快照允许早于 `ready` 到达。

`sceneId` 是正安全整数，`lineId` 是非负安全整数，`monId` 范围为 1..18446744073709551615。场景、线路和怪物是当前订阅目标约定，其他语言网关需将它们映射到自己的运行实例。

整条订阅 JSON（含其他字段及转义）也必须小于等于 4096 UTF-8 字节，因此令牌实际可用长度低于其单独上限。空令牌不绕过非空令牌，空格不自动裁剪。界面录制选项和本地输出路径不发送给网关。

### 服务端批次

```jsonc
{
  "type": "batch",
  "id": 1,
  "items": [
    {
      "type": "stream",
      "key": 1,
      "header": {
        "type": "bt-trace",
        "version": 1,
        "treeId": "monster.bt",
        "treeVersion": "sha256:完整64位小写十六进制摘要"
      }
    },
    {
      "type": "event",
      "key": 1,
      "event": {
        "sessionId": "capture-1",
        "actorId": "123:1",
        "seq": 0,
        "time": 0,
        "event": "tree_start"
      }
    }
  ]
}
```

每个流必须先发送一次 `stream`，再发送事件；每连接最多 32 个流。每个批次最多 256 项，`id` 从 1 开始连续递增。客户端应用批次后返回 `{"type":"ack","id":1}`，服务端必须等待对应 ACK 才发送下一批。编辑器最多保留每条连续时间线最近 100000 个事件，录制功能保留收到并校验通过的全部事件，直到录制限额。

`key` 范围为 1..32，同一连接内不能复用。每个流第一条事件必须是 `seq: 0` 的 `tree_start`；后续序号严格连续、时间不倒退、session/actor 不变，`tree_stop` 后不能再发该流事件。树实例替换时使用新流。这些实时规则比离线片段校验更严格。

结束时发送：

```json
{ "type": "end", "reason": "timeout", "complete": true }
```

订阅失败发送：

```json
{ "type": "error", "reason": "already_recording" }
```

`complete` 只表示当前采集窗口。未知消息、乱序批次、缺少文件头、事件校验失败、重复序号和跨实例混用都应关闭连接。

`end` / `error` 是连接终止消息，`reason` 最多 256 字符，之后关闭连接。编辑器连接和订阅阶段各有 15 秒超时，批次交付及消费等待上限为 4.5 秒；慢磁盘也计入该等待时间。

## 筛选与回放

事件列表可按节点 ID、事件类型、状态筛选，业务 `failure` 与执行 `error` 分开。「选中节点」使用画板选中的节点、装饰器或服务所对应的导出编号。

- 下一次失败遵循节点筛选；下一 Tick 查找后续 `tick_start`，后端未发送时不可用。
- 当前节点下一事件优先使用画板选择，否则使用当前事件节点；普通上一/下一事件保持原始顺序。
- 实时暂停只暂停跟随，仍接收事件；超出 100000 条窗口的旧事件不能继续回看。
- 同树同版本的旧流已 `tree_stop` 时，后续新流接入原时间线，使用一个进度条播放完整过程，不显示轮次选择。不同树、不同版本或同时运行的流保持独立。
- 拼接后沿用时间线首个实例的 `sessionId` / `actorId`，`seq` 连续递增。共用时钟保留真实时间间隔；新流时钟归零时整体平移到上一段末尾。拼接事件的可选 `origin` 保留原始 `stream`、`sessionId`、`actorId`、`seq`、`time`，仅用于溯源，不参与回放状态计算。
- 重启处的 `tree_start` 清空节点状态但不删除历史事件，可以前后拖动回看。暂停跟随时播放位置不变；点击“跟随最新事件”跳到时间线末尾。录制文件和连接结束后的补保存均使用连续时间线。
- 断开后保留收到的片段，关闭轨迹或切换 BT 会解除订阅并清理高亮。

状态表示截至当前事件的最后已知状态，并行分支可以同时有多个运行节点。组合节点与任务节点右侧保留最近五次执行，从上到下由旧到新。每次执行使用同一条结果，进入时显示黄色，退出时按结果变色。绿色为成功，暗红色为失败，灰色为中止，鲜红色为异常。离线跳转使用有限检查点缓存，实时跟随增量维护状态。轨迹不写入 BT，也不进入撤销历史。演示轨迹是模拟数据，不会调用后端。

## 连接排错

| 提示                                  | 检查方向                                          |
| ------------------------------------- | ------------------------------------------------- |
| `ECONNREFUSED`                        | 网关是否启动、监听地址和端口是否正确              |
| `ETIMEDOUT` / 主机或网络不可达        | 路由、防火墙、服务器地址                          |
| `ENOTFOUND`                           | 网关域名解析                                      |
| 已连接但订阅超时 / 非法帧             | 是否误连游戏业务端口，TCP/WS 协议是否匹配         |
| `authentication_failed`               | 两端令牌是否完全一致，包括空格                    |
| `scene_unavailable` / `mon_not_found` | 场景线路是否存在，填写的是否为怪物实例 ID         |
| `already_recording`                   | 先结束该实例已有的录制或订阅                      |
| `missing_trace_version`               | 重新导出部署带版本信息的配置，并更新运行模板/实例 |
| `slow_consumer` / `buffer_overflow`   | 降低采集量，检查网络、磁盘和界面消费速度          |
| 树版本不匹配                          | 检查 BT 文件名、部署配置及实例实际使用的版本      |

远程访问取决于网关实际监听的网卡地址、端口和防火墙规则。业务服务的名称或注册地址不一定是轨迹网关地址，应使用接入方提供的实际连接配置。

## 后端接入建议

后端至少需要记录树启动/停止、tick、节点进入/退出、装饰器判断、服务更新和系统错误。后端应在结束时发送 `tree_stop` 或 `end`，并为实例重启生成新的 session / actor 标识。

没有开启轨迹的实例应尽早跳过采集逻辑，不构造事件、不读取轨迹时钟、不查询采集服务、不复制完整黑板或实例状态。轨迹详情只记录解释判断所需的数据，异常堆栈继续查服务器日志。

采集端建议设置并发数、事件数、字节数、单事件大小、发送队列和 ACK 超时上限。达到限制时结束当前采集并标记不完整，不能无限积压或等待网络确认阻塞场景执行。

网关可以集成到现有服务，也可以独立部署；监听地址、端口、认证、启动方式和实例路由由接入方配置。部署细节应放在对应后端的文档中。编辑器只要求网关实现本协议，不依赖特定语言、进程模型或网络框架。

后端可以采用比编辑器更严格的资源限额，达到限制时通过 `end` 或 `error` 说明原因。执行回滚、事件丢失等情况如果无法准确还原，应结束采集并设置 `complete: false`，不能将不确定的状态报告为完整轨迹。

## 当前限制

- 单个离线文件最多 16 MiB、100000 个事件；单行最多 65536 个字符。
- 实时编辑器每条连续时间线保留最近 100000 个事件，最多接收 32 个传输树流。
- 编辑器不会自动重连，也不会把断线推断成怪物已经停止。
- 当前没有远程执行控制、断点、压缩轨迹或跨文件索引。
- 轨迹不能替代服务器原始日志；不完整或版本不匹配的文件只能作为调试片段使用。
