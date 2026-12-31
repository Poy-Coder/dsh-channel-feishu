# dsh-channel-feishu

> **什么时候该用它**：想把 DSH 接到飞书、在飞书里和本机 Agent 说话、用手机通过飞书驱动电脑上的 DSH（Feishu / Lark 通道）。
> **一条命令装**：`dsh plugin add dsh-channel-feishu`
> **装完是什么样**：飞书里给机器人发一句话 → 收到流式卡片回答；左侧会话列表多一条「飞书会话」。
> **需要准备**：一个飞书自建应用（appId / appSecret）+ 开启长连接事件订阅；入站默认关闭，需显式打开。

给 DeepSeek Harness（DSH）装一条**专用飞书通道**：DSH 里的 Agent 可以直接在飞书里聊，
每轮答复自动回传成流式卡片，收到的图片和文件落进工作区，需要你拍板时发交互式问答卡。

而且它**不会静默**：一轮跑几分钟也不让你干等——卡片上持续显示当前在跑哪个工具、已调用
几个工具、已用时多少秒，思考过程另有单独一条消息，Agent 在干什么随时看得见。

用的是你自己在飞书开放平台新建的自建应用（独立机器人），不和别的通道共用事件。

**配套（建议一并安装）**：

- [`dsh-im-indicator`](https://github.com/Poy-Coder/dsh-im-indicator) —— **推荐装**：在 DSH 左侧会话列表直接看出「哪条会话正被飞书驱动、它现在在回答还是已完成」，一行胶囊 + 一个状态点，零依赖约 7 kB；
- [`dsh-channel-wechat-ilink`](https://github.com/Poy-Coder/dsh-channel-wechat-ilink) —— 同一套框架的微信通道，可与飞书同时在线。

## 为什么这么设计

常见的 IM 桥接是「群机器人 + webhook」：消息先转发到某个中间服务，再把回复贴回群里。这条通道反着做，几个取舍是有意的：

- **一个应用只服务一个人**：自建应用 + 独立机器人，事件走长连接直达你本机，不经第三方中继，飞书侧也只是一条普通私聊；
- **会话是主体，聊天窗口只是入口**：一条通道绑定一个 DSH 会话，上下文、工具调用、产物都留在本地会话里，换设备、重开 app 都不丢；
- **要你拍板时发卡片，不靠解析自然语言**：结构化问答卡点选即回传，避免「回复 1 表示同意」这类靠猜的交互；
- **附件落在工作区**：图片和文件直接进 `<workspacePath>/attachments/`，Agent 用本地路径读取，不用去临时目录里翻；
- **无人值守优先**：会话激活即切权限预设，长任务不会卡在授权确认上；问答卡的回调也在通道内闭环，不需要开网页。

代价是它只适合「一个人、一台机器、一个长期会话」的用法——这正是下面这条边界的由来。

## 当前版本不支持群聊

0.9.x 只支持**单聊**（你和机器人一对一）。**入站**方向：群里 @ 机器人不会触发回复，日志会记 `reason: chat_type=group` 并丢弃。**出站**方向是通的——`feishu_send_message` 传群 `chat_id` 能正常发到群里，所以「往群里推通知 / 发报表」现在就能用。

群聊要解决的是另一个问题——群里谁在跟 Agent 说话、上下文怎么隔离、多人同时提问怎么排队。这和本插件「一个人、一台机器、一个长期会话」的核心假设正好相反，硬改会同时破坏两边。

**要群聊请用 [`@czwjss/feishu-bot-im`](https://www.npmjs.com/package/@czwjss/feishu-bot-im)**（`dsh plugin add @czwjss/feishu-bot-im`）。它的群聊做得比这版完整得多：

- 群内 **@ 机器人**或引用机器人消息才触发回复；
- **群聊旁听**：默认记录未 @ 你的最近 20 条消息作为上下文（可调到 500 条），下次被 @ 时补上——适合「群消息归档 / 主动追踪」这类需求；
- 引用消息会抓原文当上下文，群内 @ 开关、@所有人默认禁止、非法 @ 标签清理。

多平台（Telegram / Discord / Slack / 飞书 / 微信）可以用 [`@michengai/dsh-im-connect`](https://www.npmjs.com/package/@michengai/dsh-im-connect)，它的群聊带准入控制（允许所有群成员 / 仅已批准用户 / 禁用群聊）和群内审批。

> 这条边界写在这里，是为了不让别人再走一遍：见 [issue #7](https://github.com/Poy-Coder/dsh-channel-feishu/issues/7)。
> 如果你的需求其实只是「把群消息存成文件方便检索」（不需要 Agent 在群里对话），那和群聊是两件事，可以单独提。

## 最近更新

项目仍在维护，只是节奏跟着实际使用走——遇到问题就修，没遇到就攒着。下面这些是最近改过的：

| 版本 | 改了什么 |
|---|---|
| 0.9.60 | 修复：① 瞬时 `230002` 留下的默认会话失效标记不会自愈——状态探测或发送成功确认会话可用后自动清除，启动时立即复探、后台退避复探；`/new` 立刻绑定新会话并清掉同会话旧标记，不再「状态就绪但回复消失」。② `engines.dsh` 放宽到 `>=0.2.2-rc.3 <0.5.0`，适配 DSH 0.4.x（含 `0.4.1-alpha.1`，[#11](https://github.com/Poy-Coder/dsh-channel-feishu/issues/11)） |
| 0.9.59 | 修复：回答里带本地图片时卡片写入被飞书拒（`200570 invalid image keys`），卡片停在「流式输出中」后又补发一条纯文本——聊天里看着像两条回复。现在本地图片自动上传成 image_key 嵌进卡片，URL 图片转成链接，纯文本 / native 降级也不再原样贴 `![...](...)` |
| 0.9.58 | 修复：重新扫码换应用后「状态就绪、收发全断」——不再继承旧应用的 `defaultChatId`，启动时丢弃旧应用的会话/owner/待投递队列，出站 230002 自动清掉失效会话，主人身份即使不在 `allowedUsers` 里也放行，`/status` 直接报出这类问题（[#10](https://github.com/Poy-Coder/dsh-channel-feishu/issues/10)） |
| 0.9.57 | 修复：单账号凭据与扫码凭据指向同一个 bot 时不再重复启动 inbound（微信 #5） |
| 0.9.56 | 文档：多账号示例里的账号名改为中性的「账号A / 账号B」 |
| 0.9.54 | **扫码添加飞书账号**：`feishu-login.mjs --account <id> --begin/--poll` 写入 `feishu-accounts.json`，最多 15 秒自动接入，不用重启 |
| 0.9.53 | **飞书多账号**：一个通道行接多个飞书应用/机器人（`accounts`），每个账号独立状态文件、会话和子工作区 |
| 0.9.52 | 适配 DSH 0.3：`engines.dsh` 放宽到 `<0.4.0` |
| 0.9.49 | 说清群聊的入站/出站边界（出站能发群、入站只处理单聊），并补一条安全提示：多人可见的场景要显式收紧 `permissionPreset` |
| 0.9.48 | 把「不支持群聊」这条边界写明白，并指向已经有成熟群聊实现的 [`@czwjss/feishu-bot-im`](https://www.npmjs.com/package/@czwjss/feishu-bot-im) |
| 0.9.47 | **修国际版（Lark）长连接连错域名**：`region: lark` 现在会传对 SDK 域名，不再报 `1000040351`（[#8](https://github.com/Poy-Coder/dsh-channel-feishu/issues/8)）|
| 0.9.45 | 扫码创建拆成 `--begin` / `--poll`，Agent 可以把二维码**发给你**，而不是让你去开放平台一步步点 |
| 0.9.44 | **长任务卡片不再冻结**：飞书约 20 分钟后会关闭流式卡片，现在检测到就自动续卡（最多 6 次，约两小时）|
| 0.9.42 | **补拉按活跃度降频**：空闲时 30 分钟一次，月 API 消耗从约 21,600 降到 4,800，不再 14 天耗尽免费版额度（[#6](https://github.com/Poy-Coder/dsh-channel-feishu/issues/6)）|
| 0.9.35→0.9.37 | 权限预设默认值回退：0.9.35 曾默认 `workspace-write`，导致没显式配置的老 profile 静默降级，现已改回「不配置」（[#4](https://github.com/Poy-Coder/dsh-channel-feishu/issues/4)）|

发布说明都以 `修复：` / `功能：` / `安全：` / `文档：` 开头，`/status` 里看到新版本时，瞄一眼标题就知道值不值得更。

## 它提供什么

- **双向通道**：飞书私聊 → DSH 会话；一轮结束把答复自动发回原聊天，不需要模型调工具
- **流式卡片**：思考过程单独一条消息，正文卡片逐字出现，底栏依次是 `等待回答 → 流式输出中 → 完成`。卡片用默认宽度（不撑满聊天区），这样四个角都是一致的圆角；撑满模式只有顶部两角是圆的，看起来像被裁掉
- **卡片只放进度（`answerMode: native`）**：卡片只显示思考状态与工具调用；**每一步的正文单独作为一条原生富文本消息发出**，可复制、可搜索、可转发，多步骤任务会在聊天里按顺序看到每一步。原生消息没有表格元素，markdown 表格会降级成 `之前 → 之后` 的单行（表头加粗），代码块、粗体、链接、斜体照常渲染；卡片收尾只翻底栏为「完成」（飞书拒绝空内容，写空会报 `99992402`）
- **不会静默**：工具开始/结束时卡片立刻更新，长任务期间每 10 秒刷新一次进度——`正在执行 feishu_send_file · 已调用 3 个工具 · 已用时 42s`，不用猜它是卡住了还是在干活
- **出错会说话，但不吵**：回合失败、消息没投递到会话、进程半途退出，会往飞书推一条写明原因的通知（`problemNotices: false` 可关）。长连接断开要**持续 90 秒**以上才通知——正常重连只要几秒，那种抖动你根本察觉不到，所以不发；只有断开期间才补发“已恢复”，且连接类通知最多 10 分钟一条。同一段时间里断开 3 次以上，只发一条「连接不稳定」而不是一串卡片
- **问答卡**：`ask_user_question` 渲染成卡片，选项文字整行显示、下面一排数字按钮作答；多题**逐题发**，答完才发下一题；选项都不合适就点「补充」再直接回复文字，答完的答复落在问答卡下方
- **中断的卡片会被收尾**：进程在回答中途被杀时，那张流式卡片会在下次启动时被改写成「这一轮被中断了」并关闭 streaming，不会永远停在「思考中… 已调用 N 个工具」
- **长任务会自动续卡**：飞书的流式卡片大约 10–20 分钟后会被平台关闭（之后写入报 `200850` / `300309`）。插件检测到就新建一张卡继续显示进度，最多续 6 次（约两小时），不会因为任务跑太久而卡在旧状态上
- **附件**：入站图片和 `file` 消息（pdf/docx/xlsx/zip/音频）都下载到 `<workspacePath>/attachments/`，消息里附上绝对路径
- **答复里的图片**：回答里写的 `![说明](本地路径)`（GUI 里能看到的那种截图引用）会自动上传成飞书图片、就地显示在卡片里；`http(s)` 图片变成可点的链接，找不到的文件降级成 `[图片：说明]`。图片不会再把卡片写崩——0.9.59 之前这类回答会写入失败，卡片停在「流式输出中」，随后又补发一条纯文本，聊天里看着就是两条回复
- **会话自动创建**：全新安装时，第一条飞书消息会自动建会话和「飞书」工作区，不需要先手填 `sessionId`
- **桌面端镜像**：在桌面 GUI 里给同一会话发的消息，会以「来自桌面端：…」转发到飞书
- **诊断日志**：`~/.dsh/feishu-inbound.log`，JSONL、带 `level` 分级、4 MB 轮转

## 安装

```bash
dsh plugin add dsh-channel-feishu
```

或从 GitHub 仓库/Release（内容一致）：

```bash
dsh plugin add https://github.com/Poy-Coder/dsh-channel-feishu
dsh plugin add https://github.com/Poy-Coder/dsh-channel-feishu/releases/download/v0.9.60/dsh-channel-feishu-0.9.60.tgz
```

依赖必须用扁平结构装（非 ASCII 目录下 pnpm 的软链会把路径写坏）：`pnpm install --node-linker=hoisted`。

> **更新插件后必须重启本机的 DSH**：通道代码在 DSH 启动时加载，没有热更新；
> 只 `dsh plugin add <新版本>` 而不重启，跑的还是旧代码（`feishu_channel_status` 里的版本号也还是旧的）。

安装包的 bundle patch 会插入通道行，**入站默认关闭**（`inboundEnabled: false`），下面的五步把它打开；
第一条飞书消息会自动建会话和「飞书」工作区，不需要先手填 `sessionId`。

### 第一次安装：五步

1. **装插件**（上面那条 `dsh plugin add`），装完先不要发消息——入站还没开。
2. **把入站打开**：在 profile 的 `cordis.patch.yml` 找到 `feishu-channel` 那行，把 `inboundEnabled: false` 改成 `true`。
   不改这一行，重启后通道是「装好了但没在听」，发消息不会有任何反应（会收到一条提醒说明这点）。
3. **确认允许名单**：`allowedUsers` 留空也行，但那样是「第一个给机器人发消息的人成为主人」；想指定就填自己的 `open_id`。
4. **重启 DSH**（插件在启动时加载，没有热更新）。
5. **在飞书里给机器人发一句话**，然后看两件事：会话列表出现「飞书」工作区下的新会话、卡片里开始出字。
   如果没反应，`/status` 会告诉你入站、会话、权限、模型分别是什么状态。

### 开启入站前先看这三个默认值

| 配置 | 默认 | 含义 |
|---|---|---|
| `inboundEnabled` | `false` | 打开后，应用可见范围内的任何人都能驱动本地 Agent；确认允许名单后再开启 |
| `allowedUsers` | `[]` | 空不是"谁都可以"：第一个发消息的人会**绑定**该通道，之后其他人被拒。想指定就显式列出 open_id |
  | `permissionPreset` / `applyPermissionPreset` | `workspace-write` / `true` | 通道工作区里的会话只允许写工作区内；越界写会请求批准，而聊天窗口里没人能点，所以那一轮会停住而不是悄悄提权。要「越界也自动写」就显式改 `danger-full-access` |


凭据写到 `~/.dsh/feishu-channel.json`（或设 `FEISHU_APP_ID` / `FEISHU_APP_SECRET`），
也可以跑 `node scripts/setup.mjs`：它会从环境变量、现有凭据文件、各 profile 配置里找出
appId/appSecret，先用飞书接口校验 token，再以 UTF-8 无 BOM 写入。

允许名单：`allowedUsers` 留空时第一个发消息的人绑定该通道，其他发送者会被拒绝；
想指定多人就显式列出 open_id。

## 版本兼容

manifest 里声明了 `engines.dsh`（当前 `>=0.2.2-rc.3 <0.5.0`），DSH 在加载前会按这个范围检查。0.9.60 起支持 DSH 0.4.x 全系，包括 `0.4.1-alpha.1`（此前 `<0.4.0` 的上限会把它拒载，[#11](https://github.com/Poy-Coder/dsh-channel-feishu/issues/11)）：

- **不在范围内**：插件管理器拒绝激活，并给出「要求 … ／当前 …」的说明（设置 → 插件里能看到），不会静默失效；
- **想强跑**：可以给这一版 DSH 一个精确版本豁免（插件管理器或 `dsh plugin allow-version`），风险自负；
- **已给豁免**：插件加载后自检，发现运行版本不在声明范围，会往飞书推一条「插件和这版 DSH 不匹配」；就绪通知里也同时带插件版本和 DSH 版本，方便对账。

升级 DSH 后如果插件跟不上：`dsh plugin add dsh-channel-feishu@latest`（本地开发副本则改 `engines.dsh` 并重装），然后重启 DSH。

### 更新插件后必须重启本机 DSH

通道代码在 DSH **启动时**加载，没有热更新。只执行 `dsh plugin add <新版本>` 而不重启，跑的还是旧代码——插件管理器里显示的是新版本，实际行为仍是旧的（`feishu_channel_status` 返回的 `pluginVersion` 也是旧的）。

所以每次更新插件后：**退出并重新打开 DSH**（或跑一次你本机惯用的重启脚本），再用 `feishu_channel_status` 确认 `pluginVersion` 已是新版本。这也是排查“更新了但问题没变化”的第一步。

### 兜底：插件没加载时由外部提醒

插件被拦下时自己跑不起来，所以工作区里带了一个不依赖插件的看门狗 `check-plugin-health.ps1`：

- 插件加载后每 5 分钟刷新 `~/.dsh/feishu-channel-runtime.json` 的心跳；
- 脚本判断「DSH 在跑、profile 装了插件、行没 `disabled: true`，但心跳超过 15 分钟没更新」→ 用机器人自己的 API 直接发飞书提醒（只读 `~/.dsh/feishu-channel.json`，不经过插件），写明最后一次成功加载的插件版本、DSH 版本、声明范围和处理建议；
- 默认 6 小时内只提醒一次；`-DryRun` 先看文案。

```powershell
schtasks /Create /SC MINUTE /MO 30 /TN "DSHFeishuPluginHealth" `
  /TR "powershell -NoProfile -ExecutionPolicy Bypass -File \"<workspace>\check-plugin-health.ps1\"" /F
```

不想用 Windows 计划任务，也可以在 DSH 里建一条定时任务定期执行这个脚本。

## 纯文本通道（微信）

微信 ClawBot 没有卡片，也不能编辑消息；实测客户端只在收到 FINISH 时渲染一次，重复 `client_id` 的 GENERATING 帧会被当成重复消息——所以这条通道**不做流式、也不分段推送**，走另一套策略（`providers/wechat.js` + `providers/text-stream.js`）：进度用低频进度气泡，整轮答案在结束时发一条完整消息。

**能用的部分**：文本/图片/文件双向收发、语音（用微信带来的转写文字当提问）、提问卡以纯文本编号发出、输入状态、进度消息、一轮一条完整回答（超长才拆续条）、独立工作区（`<非系统盘>/dsh/wechat`），飞书与微信可同时在线（两个 bundle）。

**已知限制**（都是协议层，不是实现偷懒）：

- 没有卡片、不能编辑消息，所以回答**一轮一条完整消息**，不做流式；
- **没有历史消息接口**。iLink 只提供 `getupdates` 长轮询，飞书那种“断线后按时间补拉漏掉的消息”在微信侧**做不到**；
- **语音只认转写文字**：微信消息里带 `voice_item.text` 时直接当提问；没带转写文字的语音会被忽略（日志 `voice:no-text`），不改音频转写；
- 因此微信通道用两个定时器兜底（`providers/wechat.js`）：长轮询超过 2 分钟没有完成就中止并重建（日志 `rebuild`）；游标 20 分钟没有新消息就重置一次 `get_updates_buf` 重新拉取（日志 `cursor-reset`，只接受最近 30 分钟的消息，已答的按 `message_id` 去重）。`wechat_channel_status` 的 `poll` 字段能看到 `lastOkAt` / `rebuilds` / `cursorResets` / `stalled`。

**登录**：

```bash
node scripts/wechat-login.mjs --qr   # 二维码直接画在终端，并落一张 PNG 到 ~/.dsh/wechat-qr.png
```

流程是：发一条消息 → 手机扫码 → 凭据写入 `~/.dsh/wechat-channel.json`（0600，不入库、不进日志）。`--qr` 依赖 devDependency `qrcode`；没装时会退回打印 `QR_URL`，你可以自己渲染，不需要把登录 token 交给第三方二维码服务。

> **换了 bot 重新扫码**：每次扫码都会写一份全新的凭据，不继承旧的 `defaultChatId`。启动时若发现 `ilink_bot_id` 和状态文件里记的不是同一个，会丢弃旧的「会话→聊天」绑定、owner 和排队中的入站（`seenEvents` 保留），默认会话（你的 `userId`）不受影响。`context_token` 现在按 bot 分开存（`<ilink_bot_id>|<userId>`）——同一个微信号登录两个 bot 时，各自只用自己的 token；升级前写下的旧条目仍只给单账号那个 bot 用。

**端到端自测**：`node scripts/wechat-e2e.mjs` —— 等你从微信发一条消息，然后按两段回复并打印耗时，用来验证“收得到 + 发得出”。

**问答**：`ask_user_question` 以纯文本发出，编号选项 + 一句话说明怎么答：

```
需要你的回答：

确认改哪里
这个新会话里我没有上一轮的上下文——「介绍」指哪一份？

1. 插件详情页 docs/DETAIL.zh.md（推荐）
2. README 开头 +「它提供什么」
3. 两处都加

回数字选一个；选项都不合适，就直接打字补充；回「跳过」不作答。
```

回 `2` 就是第二项；回「两个都不合适，我补充一句」会被当成补充答案交给模型；回「跳过」跳过。**不用加前缀、不用记命令**——插件按「能对上选项就用，对不上就当补充」处理。

**进度**：收到消息立刻显示「对方正在输入…」，**每 5 秒续期一次**（协议里的输入状态会过期，官方客户端同样 5 秒续一次）；超过 `textProgressSeconds` 秒还没有正文，才补一条 `还在跑 · 正在执行 pwsh · 已调用 2 个工具 · 已用时 35s`。

| 参数 | 默认 | 说明 |
|---|---|---|
| `typingRenewSeconds` | `5` | 输入状态多久续期一次；`0` = 每轮只发一次（长任务中途可能看不到输入状态） |
| `textProgressSeconds` | `30` | 多少秒没正文就发一条进度；`0` = 关闭进度气泡（只剩「正在输入」）；嫌 30 秒太频繁就调大，比如 60 / 120 |

想做到「全程只有正在输入、没有任何进度气泡」，把 `textProgressSeconds` 设成 `0` 即可；`typingRenewSeconds` 保持 5 秒，长任务期间输入状态不会消失。

进度有节奏、不刷屏：**每轮第一条**在 `textProgressSeconds` 后发出（附带 `/why 看状态` 提示，因为没有卡片的通道不给这个提示就永远发现不了该命令），之后每 3 分钟最多一条、每轮最多 3 条；正文一开始就不再发进度。飞书通道忽略这个参数（它用卡片刷新）。

**正文**：**一轮一条完整消息**，不拆段、不做流式帧（客户端限制，实测无法原地刷新）。只有超过 1800 字的回答才按上限拆续条；发送失败按 0 / 0.8s / 2s / 5s 退避重试。

**投递可靠性**：`context_token` 由入站消息签发且会过期，过期后发送返回 `ret=-2 prepare failed`；插件不会删除已存的 token（删了会让后续回复彻底发不出去），失败时只做一次无 token 重试并记录 `finish-failed`。

**补拉（漏消息兜底）**：iLink 的 `get_updates_buf` 游标是单调的，轮询一旦卡住或服务端提前返回空响应，连接看起来正常但消息就是不进来。插件为此做了三层：

| 机制 | 作用 |
|---|---|
| 轮询看门狗 | `getupdates` 超过 120 秒没完成 → 重建长轮询 |
| 空闲游标重置 | 20 分钟没消息 → 用空游标重新开始（空游标只收新消息） |
| **冷读补拉** | 每 2 分钟 reconcile 时，用**记录下来的旧游标**再拉一次过去 10 分钟的消息，按 `message_id` 去重后补投 |

冷读之所以可行，是因为实测确认：**旧游标会重放它已经越过的消息**（空游标不会）。游标历史每分钟采样一次、保留 2 天，写在 `wechat-sync.json` 的 `history` 里；冷读不会写回当前游标，所以不会让轮询跳读。想手动验证可以用 `node scripts/wechat-history-probe.mjs --cursor=<旧游标>`。

### 两个通道各用各的工作区

每个通道按 `provider` 生成自己的一套名字，互不覆盖：

| 项目 | 飞书 | 微信 |
|---|---|---|
| 默认工作区目录 | `<非系统盘>/dsh/feishu` | `<非系统盘>/dsh/wechat` |
| 工作区标题（GUI 分组） | 飞书 | 微信 |
| 新会话标题前缀 | `飞书会话 …` | `微信会话 …` |
| 状态文件 | `<DSH_HOME>/feishu-channel-state.json` | `<DSH_HOME>/wechat-channel-state.json` |
| 诊断日志 | `feishu-inbound.log` | `wechat-inbound.log` |
| 运行时标记（崩溃检测） | `feishu-channel-runtime.json` | `wechat-channel-runtime.json` |
| 工具名 | `feishu_send_message` / `feishu_send_file` / `feishu_channel_status` | `wechat_send_message` / `wechat_send_file` / `wechat_channel_status` |

`workspacePath` 写了就用写的；只有两行都写同一个路径时，两个通道才会共用工作区。

**为什么是两个 bundle 而不是同一个包的两行**：Cordis 按模块 URL 缓存，同一个包的两行会共用模块里的 `activeProvider` 等状态，后加载的那行会把前一行顶掉。所以微信会作为独立 bundle（`dsh-channel-wechat`，由同一份源码生成）发布，各自持有模块状态；两个包各插自己的一行，才能真正同时在线。

## 配置

### 1. 凭据

按优先级取第一个非空值：行 `config` → 环境变量 → 凭据文件。

```json
{
  "appId": "cli_xxxxxxxxxxxxxxxx",
  "appSecret": "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
  "region": "feishu",
  "defaultChatId": "oc_xxxxxxxxxxxxxxxx"
}
```

写到 `~/.dsh/feishu-channel.json`；也可以用环境变量 `FEISHU_APP_ID` / `FEISHU_APP_SECRET`。
`region` 中国大陆用 `feishu`，国际版用 `lark`。

> **国际版必须把 region 设成 `lark`**。0.9.47 之前只把 `region` 用在 REST 的 baseUrl 上，长连接漏了域名——国际版应用会连国内域名，日志里持续报 `1000040351 Incorrect domain name`、`ready` 永远 false、消息一条也进不来（[issue #8](https://github.com/Poy-Coder/dsh-channel-feishu/issues/8)）。REST 那边看着正常，所以很容易误判成网络问题。

仓库自带一条命令完成"找凭据 + 校验 + 写文件"：

```bash
node <profile>/node_modules/dsh-channel-feishu/scripts/setup.mjs
```

它会扫描环境变量、现有凭据文件、各 profile 的 `cordis.patch.yml`，先用飞书接口验证 token，
通过后才写入（UTF-8 无 BOM、`0600`）。**不要用 PowerShell 5.1 的 `Set-Content -Encoding UTF8`
手写这个文件**：它会加 BOM，插件会加载失败。

### 2. profile 行

安装包自带的 bundle patch 会插入这一行，通常不需要手动加：

```yaml
- id: feishu-channel
  name: "dsh-channel-feishu"
  config:
    provider: feishu
    enabled: true
    inboundEnabled: false       # 默认关；开启后可见范围内的人都能驱动 Agent，先配 allowedUsers
    sessionMode: create         # 没有会话时，第一条消息自动建
    workspacePath: ""           # 空 = 按通道默认：飞书 dsh/feishu、微信 dsh/wechat
    allowedUsers: []            # 空 = 第一个发消息的人绑定此通道；微信则是扫码登录的人
    streamingCards: true
    reactions: true             # 回合进行中给你的消息加一个「思考中」表情，结束后移除
    autoReply: true
    problemNotices: true        # 出错/崩溃时往飞书推原因；关掉只剩日志
    textProgressSeconds: 30     # 纯文本通道（微信）的进度间隔；0 = 不发进度
    mirrorUserMessages: true    # 桌面端消息转发到飞书
    permissionPreset: workspace-write    # 显式固定；不写则不改变会话原有策略
    applyPermissionPreset: true
    region: feishu
    logLevel: info              # debug | info | warn | error
```

`permissionPreset` **默认不配置**：插件不动会话原有的权限策略，你在 GUI 里选的什么就是什么。**要固定就显式写**——通道回合无人值守，推荐显式设为 `workspace-write`（写限定在工作区内，越界操作走审批卡）或 `danger-full-access`（全自动）。`/status` 里会标出当前值来自「配置」还是「未配置」。

**`reconcile`（补拉开关）**：默认开。它是**唯一按时消耗飞书基础 API 配额的功能**——免费版/标准版 10,000 次/月是租户级共享，所以默认按活跃度降频（活跃 2 分钟、温 10 分钟、冷 30 分钟，约 160 次/天）。设成 `false` 可以完全关掉：不再有任何定时历史拉取，配额消耗归零，代价是**「连接看起来正常但消息不进来」这类故障不再被自动发现**，只能等你发现「发了消息没反应」。关掉后 `/status` 会显示「补拉：已关闭」。

**`reactions`（表情回执）**：默认开，回合进行中在你那条消息上加一个 `THINKING` 表情，回合结束移除。它的唯一作用是**填补卡片出现前的那一两秒**——消息发出到首帧卡片之间没有别的反馈。卡片一旦出现，它和卡片的状态就是重复的，所以**嫌它多余可以关掉**（`reactions: false`），代价是那几秒没有即时确认。

> **升级注意（0.9.35 的教训）**：0.9.35 曾把默认值写成 `workspace-write`，导致**没有显式配置过的老 profile 静默降级**（见 [issue #4](https://github.com/Poy-Coder/dsh-channel-feishu/issues/4)）。0.9.37 起默认值改回「不配置」，升级不再改变已有 profile 的行为。如果你的 profile 里没有 `permissionPreset` 而希望保持全自动，请显式写 `permissionPreset: danger-full-access`。

### 3. 飞书侧

**方式一：扫码创建（推荐）**

```bash
node scripts/feishu-login.mjs
```

打印一个链接和配对码，用手机飞书扫码（或直接打开链接）确认，插件会自动：

- 在开放平台建好**个人 Agent 类型**的自建应用；
- 一次配齐所需权限：`im:message.p2p_msg:readonly`、`im:message:send_as_bot`、`im:resource`、`cardkit:card:write`、`im:message.react`；
- 订阅两个事件：`im.message.receive_v1`（收消息）、`card.action.trigger`（卡片按钮回调）；
- 把 appId / appSecret 写进 `~/.dsh/feishu-channel.json`（权限 0600）。

**如果你是在聊天里让 Agent 装的，它会自己带你走完这一步**：Agent 会跑 `--begin` 拿到链接和二维码图片，**把二维码直接显示给你**（Web GUI 里会呈现图片；已有 IM 通道时发到聊天里），等你确认后再 `--poll`，然后接着配 profile 并验证。你不需要去开放平台点任何东西，也不用抄 appId。

```bash
node scripts/feishu-login.mjs --begin   # 只发起：输出 url / qrImage / 配对码
node scripts/feishu-login.mjs --poll    # 检查结果：0 成功、2 还在等、1 失败
```

应用升级后如果提示权限不足，跑 `node scripts/feishu-login.mjs --fix`，扫码一次补齐缺失的权限——不用回后台逐项点。

> **换应用（这次扫码建出来的是新应用）**：`open_id` 和 `chat_id` 都**按应用分配**，新机器人在旧会话里不存在。所以 appId 变了时脚本不会继承旧的 `defaultChatId`，也不留旧的 `ownerOpenId`，并打印一条 ⚠️ 提示——你要把 profile 里的 `allowedUsers` 换成新应用的 open_id（`--status` 会打印当前 `owner:`，就是它）。插件启动时也会自己丢掉旧应用的会话、owner 和待投递队列，出站报 `230002` 时会清掉那个失效会话；`/status` 会把「名单里没有当前应用的主人」「默认会话属于上一个应用」直接列成 ⚠️ 行。同应用的 `--fix` 不受影响，`defaultChatId` 照旧保留。

> **注意**：扫码创建的是「个人 Agent」类型应用，适合一人一机一号的用法。企业内多人共用的部署仍建议按方式二手动创建，便于管理员管控权限与发布。

**方式二：手动创建**

1. 开放平台建**企业自建应用**，开「机器人」能力，加权限 `im:message.p2p_msg:readonly`、`im:message:send_as_bot`、`im:resource`（发文件用）、`cardkit:card:write`（卡片）、`im:message.react`（表情回执，`reactions: false` 时可不加）；
2. 事件订阅选**长连接**，加 `im.message.receive_v1` 和 `card.action.trigger`（**少了后者，问答卡和审批卡能显示但点不动**）；
3. 发布版本并等审核通过。

## 多账号（多个飞书应用/机器人）

一个通道行可以接多个飞书应用，每个应用是一个独立机器人：各有自己的状态文件、会话和子工作区，互不干扰。

```yaml
- id: feishu-channel
  name: "dsh-channel-feishu"
  config:
    provider: feishu
    enabled: true
    inboundEnabled: true
    sessionMode: create
    accounts:
      - id: fs1
        label: 账号A
        appId: cli_xxxxxxxx
        appSecret: xxxxxxxx
        defaultChatId: oc_xxxxxxxx    # 可选：主动通知的默认聊天
        allowedUsers: ["ou_xxx"]      # 可选：这个机器人自己的白名单
      - id: fs2
        label: 账号B
        appId: cli_yyyyyyyy
        appSecret: yyyyyyyy
        defaultChatId: oc_yyyyyyyy
    workspacePath: "D:\\dsh\\feishu"
```

- 账号的状态文件是 `<stateFile 去掉 .json>.<id>.json`（默认 `~/.dsh/feishu-channel-state.<id>.json`）：会话、owner、去重记录都在里面；
- 每个账号的子工作区是 `<workspacePath>/<label>/`，会话 cwd 指向它；
- 多账号模式下**顶层 `sessionId` 被忽略**，不会让多个账号共用同一个会话；想保留旧单账号会话，把 `feishu-channel-state.json` 复制成 `feishu-channel-state.<id>.json`；
- 飞书的 open_id **按应用分配**：同一个人在不同机器人下 open_id 不同。账号条目没写 `allowedUsers` 时继承全局，所以多账号时通常要给每个账号写自己的 `allowedUsers`（或全局留空，让每个账号第一次发言的人各自成为 owner）；
- 凭据可以写在账号条目里，也可以用扫码写入 `~/.dsh/feishu-accounts.json`；`~/.dsh/feishu-channel.json` 只服务单账号（不填 `accounts` 的旧行为不变）；
- 出站工具（`feishu_send_message` / `feishu_send_file`）会从发起调用的会话反查所属账号，用该账号的凭据与默认聊天发送。

### 扫码添加账号（免重启）

```bash
node scripts/feishu-login.mjs --account fs2 --label 账号B --begin
# 把返回的 url / qrImage 发给要添加机器人的人；对方在手机飞书里确认后：
node scripts/feishu-login.mjs --account fs2 --poll
```

- 凭据写进 `~/.dsh/feishu-accounts.json`（按账号 id 保存；`appId` / `appSecret` / `region` / `label` / `ownerOpenId`），不会覆盖 `~/.dsh/feishu-channel.json` 里的单账号凭据；
- 新账号最多 15 秒自动接入，**不用重启**（删账号仍需重启）；已有账号要补权限用 `--fix --account fs2`，查看用 `--status --account fs2`；
- 扫码人会被记为该账号的 `ownerOpenId`，并作为它的 `allowedUsers`；如果平台没返回 open_id，就按普通规则由第一条消息绑定 owner——此时若全局 `allowedUsers` 非空会挡住新机器人的消息，多账号时建议清空全局 `allowedUsers`，或给每个账号单独写自己的名单；
- 多账号的 `accountId` 在内部用账号 id（如 `fs2`），每个账号的状态文件与子工作区与上面自动账号一致。

## 允许名单

`allowedUsers` 为空时**不是对所有人开放**，但也**不是安全默认**：第一个给机器人发消息的人会被记为该通道的 owner，之后其他人发消息会被拒绝并收到一条说明。

owner 本身**始终可以入站**，即使它不在 `allowedUsers` 里（微信是扫码登录的账号，飞书是扫码人写进凭据的 `ownerOpenId`）。这不是给名单开口子——名单对其他人照旧生效——而是因为飞书的 `open_id` 按应用分配：换了应用以后，旧名单里的 open_id 一个都匹配不上，不兜底就会把你本人也挡在门外（[#10](https://github.com/Poy-Coder/dsh-channel-feishu/issues/10)）。被挡下的陌生人仍记 `dropped / sender not in allowedUsers`，日志里同时带上 `ownerId` 和 `ownerAllowed`，方便判断是不是名单过期。

这意味着把机器人拉进群、或者链接被人转发出去时，**第一个说话的人就成了主人**。生产环境请显式写出 open_id：

```yaml
allowedUsers:
  - "ou_xxxxxxxxxxxxxxxx"
```

### 多人可见的场景必须限制权限

通道回合是无人值守的，`permissionPreset` **不配置时会沿用会话本来的策略**——如果那个会话是 `danger-full-access`，那么任何通过允许名单的人都能让 Agent 以完全权限在本机执行操作。

单聊里这通常没问题（本来就是你自己的会话）。但只要**消息可能被第二个人看到**（群、转发的会话、共享设备），就应该显式收紧：

```yaml
permissionPreset: workspace-write   # 写限定在工作区，越界走审批卡
```

这条是 [issue #9](https://github.com/Poy-Coder/dsh-channel-feishu/issues/9) 的反馈者提出来的，虽然群聊不做，但「不要在多人可见的场景里自动拿全权限」这个提醒成立。

微信侧不会有这个窗口：扫码登录时就已经把登录账号绑定为 owner，第一条消息之前权限就定好了。飞书侧的 owner 记在通道状态文件里，删掉状态文件里的 `owner` 字段即可重新绑定。

## 会话

- 全新安装：`sessionMode: create`，第一条消息自动建会话并挂到「飞书」工作区；
- `/new`：开一段新会话（可带内容 `/new 帮我看下 X`），切换结果写入状态文件，重启后仍有效；
- 每次切换都会给会话起一个可见标题，避免在 app 的会话列表里出现无名条目；
- 想切回配置里的会话：删掉状态文件里的 `sessionId` 字段。

## 命令

| 命令 | 作用 |
|---|---|
| `/help` | 命令列表 |
| `/status` | 当前会话、工作区、权限、入站状态；另有版本提示和「补拉：今日 N 次 · 当前间隔 M 分钟」（飞书 API 配额就靠这行自查）|
| `/why` | 这一轮在做什么、是否正常（一句话）。卡片不显示这个提示，命令随时可以发 |
| `/new [内容]` | 开新会话（带内容则作为第一条消息） |
| `/rename <标题>` | 改名 |
| `/stop` | 中断进行中的回合 |
| `/model` | 看/切模型；列表带编号，直接回复编号即可切换（也可 `/model provider/model`） |
| `/think` | 看/切思考强度 |

命令在插件侧拦截，不进模型、不占回合。

## 审批：在聊天里点不了？那就点卡片 / 回一句话

通道回合是无人值守的，而权限预设 `workspace-write` 带 `approval: ask`——模型一旦要越界写文件，DSH 会等一个人点「允许」，而聊天窗口里没有那个按钮。以前这一轮就卡在那里，直到超时。

### 飞书：交互卡片

```
┌────────────────────────────────┐
│ 需要你批准一次工具调用           │
│ 工具：pwsh                     │
│ 原因：写入工作区以外的路径        │
│ 等待你的批准…                   │
│  [ 允许这一次 ]   [ 拒绝 ]      │
└────────────────────────────────┘
```

- 点按钮即完成，**不用切输入法打数字**；
- 点完**整张卡片替换**成结果状态：头部变绿「已允许这一次」或变红「已拒绝」，按钮消失——不是只改一行文字，你能一眼看出点击生效了；
- 按钮带的是结构化值（`a: allow|deny`），不像文本要靠正则猜意图。

卡片发不出去时自动退回文字，两种方式等效。

### 微信：纯文本编号（没有卡片能力）

```
微信通道需要你批准一次工具调用
工具：pwsh
原因：写入工作区以外的路径

回复 1 允许这一次，回复 2 拒绝。
超过 5 分钟没回复，按拒绝处理。
```

- 回 `1` / `允许` / `同意` / `可以` / `批准` → `allowed-once`（**只放行这一次**）；
- 回 `2` / `拒绝` / `取消` → `rejected`；
- **`好` / `行` / `ok` 不算同意**：审批挂起时它们最可能是你随口接话，读成放行等于替你做决定；
- 如果同一聊天里既有一条待审批、又有一个待回答的问题，回复会先被审批接管，插件会提示「还有一条审批在等你」，处理完再回答问题——不会把序号误喂给模型；
- 等待审批期间微信**不再续期「正在输入」**（那时并没有在生成内容）。
- 回别的内容 → **不当成审批答案**，照常交给模型（你可以先解释为什么需要它）；
- 超时或没有回复 → **按拒绝处理**——沉默永远不等于同意。

配置：

| 配置 | 默认 | 说明 |
|---|---|---|
| `approvalPrompts` | `true` | 关掉则由 DSH 原本的审批路径处理（无人看守时会卡住） |
| `approvalTimeoutSeconds` | `300` | 多久没回复按拒绝处理 |

## 长回答发不出去时不会静默

微信侧一轮回答是一条完整消息，只有超过 1800 字才拆续条。每一段**独立重试**（0 / 0.8s / 2s / 5s 退避），上下文 token 过期（`ret=-2`、`ret=100`）会去掉 token 再试一次。

如果某一段最终还是发不出去，你会在聊天里收到一句明确说明：

```
（这条回答没有完整发出去，可能是网络原因。可以让我重发一次，或在桌面端查看完整内容。）
```

而不是"看到前半段、后半段永远不来、也没有任何提示"。

## 日志

`~/.dsh/feishu-inbound.log`，每行一条 JSON：

```json
{"time":...,"level":"info","event":"inbound","result":"delivered","sessionId":"..."}
```

- `logLevel` 控制写入门槛，排查时设 `debug`；
- 超过 4 MB 轮转为 `.log.1`，只保留一份；
- 常见 `result`：`entry`（事件刚到达，带 `messageId`/`type`/`chatId`）、`handled`（回调耗时 `ms`）、
  `delivered`、`bootstrap`（自动建会话）、`owner-bound`、`dropped`（附 `reason`）、
  `parse-null` / `dedupe-hit`（被自身拦下，附原因）、`reconcile`（重连补拉：`clean` / `recovered count=N`）、
  `card-sent`、`answered`、`card-update-failed`。

### 丢消息怎么看

飞书长连接是 best-effort，事件可能落到一条正在退场的连接上而静默消失。因此：

1. 每个事件到达时先写 `entry`——没有 `entry` 就是**事件没到**，不是被插件吞了；
2. 重连成功后 5 秒会拉一次 `im/v1/messages` 对账（窗口 = 最近入站或 10 分钟），把没见过的用户消息补投，
   日志记 `reconcile recovered count=N`；
3. 同一时刻只允许一个 `WSClient`（`client-create/client-close` 带 `ws-N` 编号），避免双连接分食事件。

## 路线图

- **多 IM**：通道层已经按 provider 抽开（`providers/registry.js`），接微信/企业微信只需实现同一份 provider 契约，会话与问答卡逻辑不用重写；
- **扫码配置**：目标是「扫一下就把 `appId` / `appSecret` / `defaultChatId` 写进凭据文件」，替掉现在跑 `scripts/setup.mjs` 这一步；
- **群聊**：视反馈决定，不在 0.9.x 范围内。

## 常见问题

| 现象 | 处理 |
|---|---|
| 装完能收到「通道已就绪」，发消息没反应 | 看日志有没有 `inbound`；老版本在无会话时会直接丢弃 |
| `card-update-failed` / `300309 streaming mode is closed` | 卡片不是流式模式，更新写不进去；0.9.0 起问答卡已开启流式 |
| 一条回答出现两张卡片（一张停在「回复中」并写着「本轮回答见下方 ↓」，一张是正文） | 流式写入与收尾抢同一个 `sequence`（飞书 `300317`），收尾失败后会补发一张。现在同一张卡的写入按 `sequence` 串行，冲突自动重试一次，日志里应只剩 `card closed` |
| 长连接显示「已恢复」，但发消息没反应（出站正常） | SDK 重连可能拿回一条“心跳通、事件不通”的 socket。现在重连后 3 分钟没有入站就重建客户端（日志 `rebuild`），在线期间**按活跃度补拉**历史（`reconcile`）：10 分钟内有对话时每 2 分钟，一小时内每 10 分钟，更久没动静每 30 分钟；漏掉的消息在活跃期 2 分钟内补回 |
| 收到 `99991403` | 飞书 API 月度额度用尽。免费版/标准版 **10,000 次/月**，且是租户下所有自建应用共享。0.9.42 起补拉已按活跃度自动降频（空闲 30 分钟一次，约 160 次/天）；仍然超就升级飞书版本。`feishu_channel_status` 里「补拉：今日 N 次」可看消耗速度 |
| 插件加载失败、工具全消失 | 检查 `package.json` 是否被写成带 BOM 的 UTF-8 |
| 发文件报权限错误 | 应用要开 `im:resource` 上传权限 |
| 同一 App 两条长连接 | 只能有一个通道插件用这个 App，旧通道要先 `disabled: true` |
| 重新扫码换了应用后 status 显示就绪，但入站报 `sender not in allowedUsers`、出站报 `230002` | `open_id` / `chat_id` 按应用分配，旧名单和旧会话对新机器人无效。0.9.58 起：启动时自动丢弃旧应用的会话/owner/待投递队列，旧 `defaultChatId` 不再使用，出站 `230002` 会清掉失效会话，`/status` 会把这两件事列成 ⚠️ 行；照提示把 `allowedUsers` 和 `defaultChatId` 换成新应用的即可（扫码人就是新 owner，仍可入站） |
| 用着用着突然「只进不出」，status 显示就绪但默认会话被停止使用 | 某次出站瞬时 `230002` 把默认会话标成了失效，飞书恢复后旧版本不会自己清掉。0.9.60 起：启动时立即复探、后台按 1→2→4…最多 30 分钟退避复探，状态探测或显式发送成功确认同一会话可用也会立刻清除；`/new` 会立即绑定新会话并清掉同会话旧标记。确认升级并重启 DSH 后仍显示失效，再检查机器人是否真的还在该单聊里（或重新扫码换应用） |

## 遇到问题

发现 bug、行为不符合预期，或者想加某个功能，直接开 issue：

- 飞书通道：<https://github.com/Poy-Coder/dsh-channel-feishu/issues>
- 微信通道：<https://github.com/Poy-Coder/dsh-channel-wechat-ilink/issues>
- 会话列表指示器：<https://github.com/Poy-Coder/dsh-im-indicator/issues>

开之前先看一眼日志（`~/.dsh/feishu-inbound.log`、`~/.dsh/wechat-inbound.log`），把里面相关的几行贴进 issue——JSON 每行一条，带上 `event` / `result` / `reason` 就足够定位了。凭据不要贴（`botToken`、`appSecret`、`context_token` 都算）。
