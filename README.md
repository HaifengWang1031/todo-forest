# 专注花园（todo-forest）

herdr 右侧栏里的一个 mod：拖圆盘定时间，种一棵树；旁边是待办和每日任务。
全部界面跟随 herdr 的 light / dark 外观，默认中文，设置里可切 English。
待办和每日任务可以连接 Habitica 账号双向同步（凭据只由用户本人在设置卡里输入，保存在本机独立文件里）。

## 截图

实机运行截图（中文、深色外观）：

![专注花园中文面板实机截图](docs/screenshots/zh-panel.png)

浅色外观与英文界面目前由主题单测和结构测试覆盖，尚未在实机切换并截图。

## 功能

- **计时**：圆盘 5–180 分钟、步进 5、两端硬停；点击圆盘后它持有键盘焦点，可用方向键按 5 分钟调节（有强调描边表示聚焦）；植物随分钟变档变大。计时中、歇息、完成三种卡片，完成后可一键勾掉绑定的待办。纯图标按钮、勾选框与圆盘都带无障碍标签。
- **中断规则**：离开即枯萎 / 手动放弃才枯萎（默认）/ 无枯萎。
- **待办**：添加、勾选、点标题改名、上移下移、备注、子清单、删除、清空已完成、▶ 绑定一次专注。
- **每日任务**：Habitica 式排程——每天 / 每周 / 每月 / 每年、重复间隔、激活日、每月第 N 天（短月按月末）、开始日期、暂停与启用、排序；按天记录完成，连续天数只算到期日，非到期日不可勾选。
- **森林**：今日森林、最近 7 天（点某天看明细）、更早记录（按月，默认显示最近 6 个月，可展开查看全部月份）、统计行。
- **Habitica 同步**：在设置卡里输入 User ID 与 API Token 连接账号；同步在「连接」成功后、手动点「立即同步」、本地待办/每日任务改动后（约 2 秒去抖合并，两次自动同步至少间隔 30 秒）以及距上次成功同步超过设置中的周期时（默认 24 小时，可在设置里调整）自动发起；一次最多 24 个请求，预算耗尽且无错误时会再等 30 秒自动续跑（也可随时手动继续）；每个请求（含读取 JSON 响应体）由面板宿主定时器设 30 秒超时，挂起的请求会结束本轮而不是锁死按钮或断开。已连接时可点「更新凭据」原地替换凭据（不用先断开）；显示已连接（掩码 ID）、上次同步时间、自动同步说明、本地化错误与记录的消息、限流窗口（带可再试时间）与预算耗尽提示；断开需确认并删除本机凭据。远端删除的任务留在本地并标「仅本地」。
- **设置**：中断规则、结束提示音、隐藏今日无需的任务、界面语言、Habitica 连接 / 断开 / 立即同步 / 自动同步周期、立即备份、从最近备份恢复、清空历史与统计。
- **出错与后悔**：保存失败有 banner 和重试；状态文件读不出来或来自更新版本时自动备份原文并提示（未来版本不会被按当前版本回写）；最新备份损坏时自动跳过并回退到更早的备份；破坏性操作（删除、清空、改名、恢复备份）有 12 秒撤销；面板里有输入框持有键盘时，Esc 依次退出改名、排程编辑器、确认框。

## 目录

| 文件 | 职责 |
| --- | --- |
| `main.js` | 入口：按 `props().role` 选 toggle 或 panel |
| `toggle.js` | 标签栏按钮；面板收起时把完成 toast 的命令转发给面板 |
| `panel.js` | 组合根：状态、生命周期、撤销、输入与命令接线，Habitica 状态与同步委托控制器 |
| `panel-tick.js` `keyboard.js` `panel-render.js` | 面板心跳（会话推进、跨日重绘）；Esc 逐层退出；元素树组装与主题读取 |
| `habitica-controller.js` | Habitica 同步控制器：持有 `habitica`/`sync` 状态与账号同步元数据，加载/应用/清除凭据、同步 pass 状态机、断开/关闭状态迁移 |
| `habitica-form.js` | Habitica 表单共享清理：统一重置编辑态、焦点、表单错误、断开确认与两个凭据输入框（`ui-actions.js`、`habitica-actions.js`、`habitica-controller.js` 共用） |
| `inputs.js` `dial.js` `item-key.js` | 输入框的创建与释放；圆盘的指针换算与分钟落盘；条目键 |
| `sessions.js` `todos.js` `dailies.js` `settings.js` `data-tools.js` `habitica-actions.js` `ui-actions.js` `spawn-task.js` | 动作层：会话/待办/每日任务、设置、数据工具、Habitica 连接、UI 状态；通过 `app.commit` 落盘，异步任务在 `cx.spawn` 中执行（`spawnTask` 统一同步失败兜底） |
| `commands.js` `shared-keys.js` | panel 与 toggle 共用的命令前缀分发（隔离拒绝与 handler 异常）；共享状态 key |
| `sync-period.js` `auto-sync.js` | 周期设置规则（1–168 小时、默认 24、预设步进与清洗）；无 I/O 的自动同步调度器（注入时钟、定时器、就绪状态与启动函数；失败按冷却退避，就绪恢复时重排） |
| `paths.js` | 数据目录布局唯一真相源：`pathsFor(homeDir)` 供 store 与凭据文件共用 |
| `*-view.js` | 视图：只接收 `v = { app, S, L, cx, now, today }`，不直接改状态（lint 会拦对 `app.*` 的赋值） |
| `ui.js` `theme.js` | 通用构件与尺寸；颜色全部来自 herdr 的 `theme()` token |
| `strings.js` `strings-zh.js` `strings-en.js` | 全部文案（zh / en 两张表分文件）与查找、时间、排程措辞 |
| `timer.js` `stats.js` `store.js` `derive.js` `undo.js` | 纯逻辑：计时与排程、统计、存取与迁移、派生缓存、通用撤销（不依赖同步领域，保留钩子由组合根注入） |
| `habitica-credentials.js` `habitica-client.js` | 凭据独立文件（0600 原子写、唯一临时文件、保存时目录 0700；运行时用 `fs/promises` 子集 + `herdr.exec` 的 `chmod`/`mv`）；Habitica API v3 客户端（不抛错、不重试、不 sleep、请求超时由宿主定时器兜底、错误消息脱敏） |
| `sync-state.js` `sync-normalize.js` | Habitica 同步状态结构与清洗（任务关联与快照、账号级同步记录、墓碑合并与撤销保留钩子）；`sync-normalize.js` 只放远端 id 与时区偏移的中性规范化（无 import，mapping 与 state 共用，mapping 不再反向依赖 state） |
| `habitica-mapping.js` `habitica-merge.js` `habitica-import.js` `habitica-sync.js` | 字段映射与快照转换（远端/本地快照、排程与创建载荷）；已关联任务的三路合并（`mergeTodoSubs` 拆为 `makeSubContext` 与五个阶段函数）；按文本配对、导入与创建；一次手动同步的预算、限流窗口、错误定位与按 Habitica 时区计算「今日」（默认同步状态复用 `defaultSyncState()`） |
| `habitica-view.js` | 设置卡里的 Habitica 连接区、周期步进、同步状态与错误视图 |
| `art/` `icons/` | 单色蒙版 SVG，颜色由 `text_color` 决定 |
| `tests/` `scripts/` | 测试与 mock；lint、基准、CI |

## 开发

零依赖，只需要 Node（用到内置的 test runner）：

```sh
npm test         # 全部测试
npm run lint     # 约定与运行时限制检查
npm run bench    # 重绘、派生行、保存的耗时
npm run check    # lint + 测试
npm run ci       # 语法 + lint + 测试 + herdr-app check（没装则跳过）
```

`node scripts/bench.mjs --json` 输出机器可读结果：默认每项 3 次采样（可用 `--samples=N` 指定 1–7 次），每条包含中位数 `ms` 与 `min`/`max`，首次绘制为单次并标明包含 JIT 预热；顶层包含 `samples`。在测试用的 mock 宿主里，300 条待办、40 个每日任务、720 条会话时，一次重绘稳定后量级约 2–4 ms（首次含 JIT 约 7–11 ms），缓存后的每日行计算约 0.05–0.10 ms（重算约 0.55–0.70 ms，约快 8–11 倍），保存 415 KB 状态约 1–4 ms。这些数字随机器负载波动，以上是量级与波动上限参考，精确值以当次运行 `--json` 输出的 median/min/max 为准；均为 mock 元素树数字，不含真实 GPUI 布局与绘制。

## 数据

- `~/.config/herdr-app/data/todo-forest/state.json`，`version: 3`（读取 v2 时自动升级，补上 `habitica` 同步记录；同步失败不会把状态降级）。
- 每个待办/每日任务可带 `habitica: { id, snapshot, syncedAt }` 关联与上次双方一致的快照；远端删除后本地保留 `habiticaDetached: true`（仅本地标记，不再自动匹配或上传）。
- `state.habitica` 记录 `lastSyncAt`、`lastError`、`blockedUntil`、`timezoneOffset` 与 `ignored`（本地已删除任务的远端 id 墓碑，去重保序、上限 200）。这些账号级同步元数据（以及内存里的 `sync.lastSummary`）跨重启保留，启动加载已保存凭据时不清空；只有用户重新连接成功或断开连接时才整体重置为空（`lastSyncAt=0`、`lastError=null`、`blockedUntil=0`、`timezoneOffset=null`、`ignored=[]`、`lastSummary=null`），所以换账号不会显示旧账号的上次同步时间或残留的部分同步提示。
- 读取时逐字段清洗：坏数字被修正而不是丢记录，无法识别的计时器、损坏的快照或关联会被丢弃，`ignored` 会去重截断。
- 90 天以前的会话折进按月的 `archive`，状态文件不会无限增长。
- 写入串行且只写最新快照；发现文件被别人改过，先把磁盘上的那份存进 `backups/` 再覆盖。
- `backups/` 里还有手动备份（`state-*`，保留最近 5 份）、损坏原文（`corrupt-*`）和更新版本原文（`future-*`）。恢复时会跳过读不出来或来自更新版本的备份，并告知跳过了几份。
- Habitica 凭据单独在 `~/.config/herdr-app/data/todo-forest/habitica.json`：写入前校验格式（只允许字母、数字、短横线、下划线，最长 128），保存时把数据目录收紧为 `0700`（用户连接前数据目录保持原有权限），每次写入用带唯一后缀的临时文件 `0600` 写完再原子替换并收紧权限，并发保存不会互踩；清空凭据时会顺带删除遗留的 `habitica.json.*.tmp`；读写失败返回错误而不是抛出。**运行时兼容**：Herdr 的 `fs/promises` 只有精简子集（`readFile`、两参数 `writeFile`、`readdir`、`exists`、`unlink`、`mkdir`，没有 `chmod`/`rename`/`rm`/`stat`，且缺失文件错误的 `.code` 不一定是 `ENOENT`），因此权限与原子替换在运行时通过 `herdr.exec` 的 `chmod`/`mv` 完成（测试环境检测到 `fs.chmod`/`fs.rename` 时直接使用 Node fs），缺失判断同时检查错误码与消息并在未知错误时用 `exists` 兜底，非目录路径仍判为 `io`；`store.js` 的备份写入只用两参数 `writeFile`、旧备份清理用 `unlink`。凭据不会进入 `state.json`、备份、撤销快照、shared 状态、通知或任何渲染文本；API Token 只存在于客户端闭包与请求头，错误消息会把 Token 与 User ID 替换成 `[redacted]`。

## Habitica 同步

在设置卡最下方的 **Habitica** 区域输入 User ID 与 API Token（Habitica 网页 Settings → Site Data 里能看到），点「连接」。凭据只由用户本人在界面里输入，不经过聊天、命令行或环境变量。已连接后点「更新凭据」可原地重新输入并点「重新连接」替换保存的凭据（打开时聚焦用户 ID，Esc 或「取消」会退出并清空输入，切换界面语言保留已输入内容），无需先断开；重新连接成功会重置全部账号级同步元数据（上次同步时间、错误、阻塞窗口、时区缓存、墓碑与上次部分同步提示）并立即同步一次。断开正在等待挂起请求时立即重绘并显示「正在断开…」，最长 30 秒后结束；现有 pass 会在下一个请求前取消。

### 何时同步

- 同步由这些时机触发：点「连接」（凭据保存成功后立即一次）、点「立即同步」、本地待办或每日任务发生同步相关改动后，以及可配置的周期检查（默认 24 小时）。自动规划在 `auto-sync.js`：只对会同步到 Habitica 的字段变化（待办标题/备注/完成/子项，每日任务标题/备注/排程/完成日）计算指纹，忽略关联快照、墓碑、排序、`paused`、每日任务子项、会话和设置；改动后约 2 秒去抖，多次改动合并成一次 pass；两次自动 pass 的启动至少间隔 30 秒（遵循 Habitica 官方对后台脚本「每次调用间隔 30 秒」的规范），冷却期间的新改动排队等下一次；未就绪/离线期间的本地改动不推进 baseline，凭据重新就绪时控制器调用 `resume()` 自动排队；自动 pass 被拒启动或 `cx.spawn` 失败按 30 秒冷却退避，不会每 2 秒循环重试；周期 pass 被拒时同时记下本次周期尝试（见下）。定时器全部走宿主 `cx.timer.after`（不使用 `setTimeout/setInterval`）。
- 周期自动更新：距 `lastSyncAt` 达到设置中的「自动同步周期」且已经成功同步过时触发一次自动 pass。周期默认 24 小时，可在设置卡 Habitica 已连接区域用步进控件在 1/2/4/6/12/24/48/72/168 小时（1 小时–7 天）之间调整，保存在 `state.settings.syncPeriodHours`（读取时清洗并限制范围，旧状态补默认 24）。检查定时器间隔自适应：取 1 小时与周期四分之一的较小值（周期 ≥4 小时时每 1 小时检查是否到期；1 小时周期每 15 分钟检查），启动时也会检查一次（到期则 2 秒后自动同步）；定时尝试失败后一个周期内不会重复重试（周期 pass 被拒启动也算一次尝试并记录 `lastPeriodicTryAt`，满一个周期后才重新到期，不会每逢每小时检查就重复排队）；限流阻塞窗口内跳过，窗口结束后再由到期检查触发。在设置里改变周期会立即按新周期重排检查并重新判断是否到期：缩短周期使账号到期时马上排队一次自动同步，调长周期会取消已排队但不再到期的周期 pass；周期 pass 的定时器触发前也会再次校验当前周期。从未成功同步过（`lastSyncAt` 为 0）时周期检查不自动触发，等用户操作（「连接」「立即同步」或本地改动）。
- 每次 pass（手动或自动）最多发 24 个请求（`MANUAL_BUDGET` 预算）；预算用尽且没有错误时，设置卡提示本轮预算用完、还有任务未同步，并会在 30 秒后自动续跑（手动点「立即同步」可立刻继续）。服务端限流头 `remaining <= 1` 时提前停下。
- 每个 HTTP 请求（包括读取 JSON 响应体）由面板传入的宿主定时器（`cx.timer.after`，不使用 `setTimeout`）设 30 秒超时：超时按网络错误记下并结束本轮，`sync.running` 会复位，`立即同步` 与 `断开连接` 不会被挂起的请求锁死。断开或关闭面板时，同步任务会收到取消信号并在下一个请求前停止，不会继续发请求或回写同步元数据。真实运行时 `cx.spawn` 返回的是 `Task` 句柄而不是 Promise，因此同步任务会另行发布一个完成 Promise（`sync.promise`）供断开等待，并在 pass 结束时清空它、递增 `sync.finished`；断开要等该任务结束后才清除凭据，避免在途请求在断开后继续发出或回写同步元数据。关闭面板有宿主给的短响应预算（约 250 ms），因此只置取消信号、不等待在途请求：任务在下一个请求前停止，并跳过保存与重绘。
- 处于限流阻塞窗口（`blockedUntil` 晚于现在）时不发任何请求，只显示可在什么时间之后再试；本地改动触发的自动 pass 会排到窗口结束之后。自动 pass 出错（网络/服务端/凭据等）不会立刻循环重试，等下一次本地改动、手动点击或下一个周期；限流窗口跨重启保留。
- 启动时若已有保存的凭据，读取并显示上次同步时间、上次错误与阻塞窗口，不清空这些状态；若未到设置的周期不会立即发请求（到期则 2 秒后自动同步）；重新连接成功或断开连接才会重置这些同步元数据。

### 同步什么

- 待办 ↔ Habitica 的 todo：标题、备注、完成状态；待办子项 ↔ Habitica checklist（双向，上限 20 项，超出部分只留本地）。本地标题上限 120 字符、备注上限 200 字符（空白折叠）；远端更长的文本在本地未编辑该字段时保持原样，一旦在本地改了这个字段，推送时会按本地上限截断覆盖远端超出部分。
- 每日任务 ↔ Habitica 的 daily：标题、备注、重复周期（frequency / everyX / 每周的星期 / 每月的日期 / startDate）与今日完成状态；`doneDays` 只保留最近 400 天且不回写 Habitica。
- 每日任务的子项、`paused`、排序只留在本地；priority、tags、reminders、`weeksOfMonth`、历史完成次数不回写。
- 远端 monthly 任务若配置了多个 `daysOfMonth` 或非空 `weeksOfMonth`，排程双向写入会整体跳过（保留远端规则；本地排程编辑暂不同步），避免把多日规则压成单日。
- 首次连接：本地已有任务按标题匹配远端未关联任务（本地值胜出并推送差异；按标题配对上的子项才进入合并基线，远端独有的 checklist 项不会被删除，而是作为新子项导入本地）；远端未完成的 todo 与全部 daily 会导入本地；远端已完成的 todo 不批量导入（只用于匹配已关联任务）；Habitica 的 habit / reward 忽略。

### 冲突、删除与限流

- 每个已关联任务用「上次一致的快照」做三路合并：只有一边改了推那一边，两边改同一字段以本地为准，两边改成一样则只收敛不写远端。checklist 项的完成度用幂等 PUT 设置（不用 toggle 接口）。
- 单任务合并出错时（包括首次按标题配对的合并），错误消息会以任务标题作前缀（截断到 200 字符），在设置卡显示，便于定位是哪一条。
- 本地删除任务或清空已完成：不删除远端任务，只解除关联并把远端 id 记入 `ignored` 墓碑，后续不会再把它们导入回来。
- 撤销与同步：撤销删除会把任务连同远端关联恢复，并把该远端 id 从 `ignored` 移除；对当前仍存在的任务，撤销只回滚内容（标题、备注、子项），保留当前的关联、快照与子项 `hid`，因此撤销后的值表现为新的本地改动，在下一次同步（手动或自动）时按本地推送。撤销「恢复备份」时，恢复前快照里的墓碑会合并进当前 `ignored`（去重、上限 200），避免恢复前的删除记录丢失而在下次同步重新导入已删任务。
- 远端删除任务：本地任务保留、清掉关联与子项 hid、打上 `habiticaDetached` 并显示「仅本地」徽标。
- 限流：429 记下 `blockedUntil`（取 `Retry-After` 与限流窗口较晚者），窗口内不再发请求，界面显示可再试时间与记录的错误消息；阻塞窗口跨重启保留。
- 错误显示：非阻塞错误显示本地化错误类别与已脱敏的原始消息；阻塞时显示限流说明、可再试时间与记录的消息。
- 时区：发送的 daily `startDate` 按当地零点编码，往返稳定；「今日」完成状态按 `GET /user` 得到的 `preferences.timezoneOffset` 计算并保存在状态里，界面里的「今日」按本机时区，两者不一致时以 Habitica 时区为准对齐每日任务完成状态。若 profile 返回的 `timezoneOffset` 缺失或非法，它不会被写入状态（本轮按本机时区计算），下次同步会再次读取直到拿到有效值。

### 验证状态

- 针对 Habitica API v3 的行为对照过 Habitica 源码（`tasks.js`、`libs/tasks`、`task.js`）与官方 API Usage Guidelines；同步引擎与面板接线由 `tests/habitica-*.test.mjs` 里的内存假服务器 / 假 fetch 覆盖（全仓 231 项测试全过；22 个 `*.test.mjs` 测试文件与 4 个辅助 `.mjs`（lint 分开计数）：auto-sync 13、commands 3、derive 4、habitica-client 12、habitica-controller 2、habitica-credentials 13、habitica-mapping 8、habitica-sync 20、lint-rules 4、logic 39、panel-auto-sync 7、panel-dailies 8、panel-habitica 26、panel-session 11、panel-settings 13、panel-todos 8、panel-views 4、paths 2、perf 5、store 16、strings 5、undo 8））。
- 覆盖的场景：手动触发（启动时不立即发请求）、自动同步（同步字段指纹与本地专属字段忽略、约 2 秒去抖合并、30 秒冷却与排队、运行中改动、预算部分自动续跑、启动与自适应检查定时、按配置周期的到期判断与重试上限、周期设置清洗与步进、设置改变后的重排与到期重检、限流窗口延后、无凭据/断开/关闭守卫、关闭取消定时器、设置卡调整周期并持久化）、首次创建、二次无写、首次配对保留远端独有 checklist、远端拉取、本地推送、冲突、多日 monthly 保护、时区「今日」、profile 时区缺失重取、远端删除、墓碑、撤销×同步、撤销恢复备份保留墓碑、预算部分提示（含从面板真实耗尽预算并续跑）、429 阻塞跨重启保留与阻塞时点击不发请求、401 手动重试、请求 30 秒超时（含响应体挂起）与超时后可断开、断开/关闭时在下一请求前取消进行中的 pass、异常兜底保留未过期阻塞窗口并清掉过期值、已连接原地更新凭据（聚焦/Esc/切语言保留输入与焦点）、断开中立即重绘提示、断开与断开竞态、关闭面板、凭据损坏恢复、并发保存凭据使用唯一临时文件与清理、目录权限 0700、运行时 `fs/promises` 子集下通过 `chmod`/`mv` 保存与清理（含命令失败清理临时文件、非目录路径判 io）、点击回调 `Context` 在 `await` 后失效不再复用（连接转由点击当下的 `cx.spawn` 任务执行，任务用自身 `AsyncContext` 发起同步与通知）、`cx.spawn` 返回 `Task` 而非 Promise（mock 返回 `{ cancel, is_done }` 形状；请求在途时断开先等待同步完成 Promise，再取消后续请求并清除凭据，不改 `lastSyncAt`）、`spawn` 失败时 `sync.running` 复位、凭据加载/清理在无法识别错误时用 `exists` 兜底、Token 与 User ID 脱敏、输入框无障碍标签、备份/恢复在 `spawn` 抛错或存储异常时显示本地化的不可用提示（重新发起或关闭设置卡会清除）、同步 pass 结束后清空完成 Promise 并递增 `sync.finished`。
- 2.4.3 新增覆盖：路径与 store/凭据布局一致、控制器独立状态机与重连/断开清空账号级同步元数据（含旧 partial 提示消失）、离线改动在凭据就绪后自动排队、被拒启动与 `spawn` 失败按 30 秒冷却退避、共享 periodic 定时器的 `refresh()` 重排、归档展开全部月份、关闭设置卡清理确认与错误态、`runCommands` 异常隔离与关闭通道、lint 规则对合成环、单/双引号导入与视图写状态的合成夹具自测。
- 2.4.4 新增/加强覆盖：周期启动被拒整周期退避、设置卡关闭清理 Habitica 编辑/断开确认/输入框、视图写状态规则的方括号/delete/解构别名夹具、命令通道 spawn 抛错与异步 handler 拒绝、撤销保留钩子与通用撤销分离（含无钩子回退快照）、墓碑合并与截断、字符串双向键集、store 实际写入路径与凭据同目录。
- 2.4.5 新增/加强覆盖：视图写状态规则对 `app.x++/--`、复合赋值（`??=`/`&&=`/`||=`）、`Object.assign(app...)`/`Reflect.set(app...)`、`let/var`/裸别名与 `application` 负向边界的新夹具；`timer.js` 的 `normalizeSub` 改用 `cleanRemoteId` 后由既有逻辑测试覆盖；`habitica-merge.js` 五阶段拆分由既有 `habitica-sync` 20 项合并场景覆盖；`sync-normalize.js` 拆分与 `defaultSyncState()` 复用由 `habitica-mapping` / `habitica-sync` 测试和 lint 可达性/无环检查覆盖；bench 多次采样（`--samples`）与 lint 区分 test files/helpers 已由脚本输出核对。
- **真实运行时验证进展**：已在真实 Herdr 运行时确认导出与行为——`herdr.exec` 可用且 `chmod`/`mv` 实际生效，`fs/promises` 只有精简子集；用户在真实界面输入凭据后成功保存（`habitica.json` 0600、数据目录 0700）并显示已连接，启动时的 io 误报消失。首次真实连接暴露出点击回调的 `Context` 在 `await saveCredentials` 后失效、`startSync(cx)` 的 `spawn` 失败而 `sync.running` 停在 true，导致界面卡在「同步中…」且没有发出任何请求；现已把所有需要 `await` 的动作（连接、断开、备份、恢复）改为在点击当下 `cx.spawn` 的任务里执行，任务内使用自己的 `AsyncContext` 发起同步、调度请求超时定时器并通知重绘，`spawn` 失败也会复位 `running`，并补了两项回归测试（模拟点击 `Context` 在 `await` 后失效、`spawn` 抛错）；2.2.3 又修复了断开时把 `cx.spawn` 的 `Task` 返回值当 Promise 等待的问题（同步任务自行发布完成 Promise 供断开等待，mock 改为返回 `Task` 形状并新增请求在途时断开的测试）；2.2.4 起该完成 Promise 在 pass 结束时清空并递增 `sync.finished`，关闭面板只发取消信号、不等待在途同步（保持在 close 的 250 ms 预算内），备份/恢复在 `spawn` 失败或存储异常时显示中英文的不可用提示；2.3.0 起新增主动自动同步（本地改动去抖合并 + 30 秒冷却 + 周期检查），2.4.0 起周期可在设置中调整（默认 24 小时，1 小时–7 天），2.4.2 起抽出 `sync-period.js` / `habitica-controller.js` / `data-tools.js` / `habitica-actions.js` 等模块并加入 import 环检查；2.4.3 起进一步抽出 `panel-tick.js` / `keyboard.js` / `panel-render.js` / `paths.js` / `spawn-task.js` 等模块，`strings.js` 拆成中英文表，lint 加入“视图不写状态”规则并自测；2.4.4 起把同步状态结构与清洗抽到 `sync-state.js`（`store.js` 不再依赖 `habitica-mapping.js`），`undo.js` 只保留通用快照恢复并通过 `preserveUndoSync` 钩子保留同步元数据，设置卡关闭清理 Habitica 编辑/断开确认/输入，命令通道与 lint 规则进一步加固，相关行为由 `tests/auto-sync.test.mjs`、`tests/panel-auto-sync.test.mjs` 共 20 项以及其他新增单测覆盖；2.4.5 起新增 `sync-normalize.js` 中和规范化边界（消除 mapping→sync-state 反向依赖，并由 `timer.js` 复用 `cleanRemoteId`）、`habitica-form.js` 统一表单清理、`habitica-merge.js` 五阶段拆分、`habitica-sync.js` 复用 `defaultSyncState()`，lint 计数区分测试与辅助文件、bench 改为多次采样，视图写状态规则补复合赋值与 `Reflect.set`。**真实账号同步已验证成功**：用户在界面点「立即同步」后 `lastSyncAt` 写入、`lastError` 为空、Habitica 时区 `-480` 已保存、5 条每日任务完成关联。周期步进按钮按压反馈已由用户实机确认；开关、分段选择与文字链接的按压反馈也已由用户在真实界面按住检查。其余控件按压态、归档展开按钮、周期定时触发与重连换账号界面尚未在真实界面观察（由 mock 宿主与面板端到端测试覆盖）。尚未在实机上切换过浅色外观或英文。

## 约定

- 文案只在 `strings.js` / `strings-zh.js` / `strings-en.js`；视图里不写中文，也不写颜色字面量（lint 会拦）。
- 可点击控件统一走 `ui.js` 的 `press()`：带 hover 与按压态（`active` 按下时降低不透明度：默认 0.7，开关/分段选择 0.55，文字链接 0.65 并换选中底色，步进按钮 0.8 并换选中底色；`toggle.js` 也走同一个 `press()`）。
- 视图不直接写 `app.*`（含 `app.ui.expanded[key]`、`delete app.x`、`app.x++/--`、`??=`/`&&=`/`||=`、`Object.assign(app...)`/`Reflect.set(app...)` 以及本地/解构别名和 `let/var`/裸别名，lint 会拦）：交互走动作模块（`settings.js` / `data-tools.js` / `habitica-actions.js` / `ui-actions.js`），账号同步状态、pass 状态机与断开/关闭迁移由 `habitica-controller.js` 持有，Habitica 表单清理统一走 `habitica-form.js`；同步状态清洗/墓碑/撤销保留在 `sync-state.js`，远端 id 与时区规范化在 `sync-normalize.js`（无 import），通用 `undo.js` 不依赖 Habitica。
- `scripts/lint.mjs` 检查 import 可达性、无环依赖、源码 600 行上限、运行时限制、文案与颜色约定，以及 `*-view.js` 不直接给 `app.*` 赋值（规则覆盖方括号路径、`delete`、`++/--`、`??=`/`&&=`/`||=`、`Object.assign(app...)`/`Reflect.set(app...)` 与 `const/let/var`/裸别名，不误报 `application` 等非 `app` 对象）；图分析、导入扫描与视图写状态规则抽在 `scripts/lint-rules.mjs`，由 `tests/lint-rules.test.mjs` 自测；lint 输出分开统计 `test files` 与 `test helpers`（当前 22 + 4）。
- 颜色只来自 `theme()`，由 `theme.js` 统一映射，所以外观切换不用改代码。
- 缓存按对象身份失效：动作要**替换数组**而不是原地改（`doneDays` / `sub` / `sessions`）。
- 文本输入框只能在 `init`、事件处理或 `cx.spawn` 宿主任务里创建（`InputState.new` 不能在 `render` 里调用），由 `panel.inputs` 保管并在条目消失时 `release()`（清空已完成也会释放）。异语言状态在 `cx.spawn` 加载完成后重建输入框，已在实机用英文状态验证占位符。
- 失焦提交用 `cx.timer.after(0, …)` 延后一拍，让同一时刻的 Esc 取消优先。
- 无障碍标签挂在输入控件本身上：`ui.inputRow` 的可选 `label` 会加到内部 `Input` 元素，而不是外层容器行。

## 测试

`tests/helpers.mjs` 提供 mock 的 herdr 宿主与 gpui 上下文，`bootPanel` 在临时 home 里加载一份独立的 panel 副本（测试 Habitica 时可以预置 `habitica.json` 或替换 `globalThis.fetch`）。`tests/fake-habitica.mjs` 是共享的内存 Habitica（任务、checklist、限流与错误注入）以及把真实客户端的 HTTP 请求接到它的假 fetch。覆盖：纯逻辑、存取与迁移、文案表、撤销、派生缓存、Habitica 凭据 / 客户端 / 映射 / 同步引擎 / 面板连接区、面板端到端（会话、待办、每日任务、设置、视图结构与主题、性能预算）。`tests/` 顶层共 26 个 `.mjs`：22 个 `*.test.mjs` 测试文件（合计 231 项）与 4 个辅助模块（`helpers.mjs`、`fake-habitica.mjs`、`loader.mjs`、`fixtures.mjs`）；`tests/mocks/` 另有 4 个 mock 模块；lint 输出分别显示 `22 test files, 4 test helpers`。

mock 构件会对照 `gpui-kit.d.ts` 校验每一个方法：声明里没有的名字直接抛错；`tooltip()` 也只接受字符串，和真实运行时一致。限制：校验按名字做，不按具体接口（同名方法出现在别的接口里也算存在）。

限制：没有真实的指针与键盘自动化，交互靠 mock 端到端测试加 `docs/screenshots/` 里的实机截图；浅色外观由主题单测和结构快照覆盖，没有在实机上切过。纯函数连续天数覆盖长周期（每月 every=12、每年 26 次、每 99 周）与缺失到期日中断；恢复会话按 `active.endsAt` 归因。leave 模式内存里的 `lastSeenAt` 每 5 秒刷新，但状态文件最多每 15 秒写一次。

## 已知限制

- 没有提醒功能：插件只在本机面板运行期间有宿主定时器，应用退出后无法触发。
- Esc 只在面板里有输入框持有键盘时到达（改名时一定成立）；面板不抢终端的键盘焦点，所以排程编辑器和确认框要靠它们自己的「收起」/「取消」按钮关闭。
- 撤销只覆盖破坏性操作，单条，12 秒。
- 每年周期在目标日期不存在的年份按当月最后一天。
- 没有类型检查门禁：仓库有 `jsconfig.json`（`checkJs`）和完整的 `gpui-kit.d.ts`，但环境里没有 `tsc`，CI 只跑语法、lint（含 import 环检测与视图写状态规则）、测试和 `herdr-app check`。
- 每日任务历史 `doneDays` 最多保留最近 400 条，连续天数只能在保留范围内计算。
- Habitica 自动同步只在本插件面板运行期间生效（面板关闭或应用退出后不发请求）：本地改动去抖约 2 秒，两次自动同步至少间隔 30 秒；周期检查按 `min(1 小时, 周期/4)` 轮询是否到期（默认 24 小时周期每小时一次，周期可在设置中调为 1 小时–7 天）；自动 pass 失败不会立刻重试（周期 pass 被拒按整周期退避，不会每小时重复排队）；本地删除任务仍不会删除远端任务（只解除关联并记墓碑）。不覆盖全部字段：priority、tags、reminders、`weeksOfMonth`、多日 monthly 排程、每日任务子项、排序、`paused` 与完成天数历史不回写；待办 checklist 最多 20 项；本地标题/备注上限 120/200 字符；远端已完成的 todo 不批量导入。
- 真实账号连接与手动同步已在本机实测成功（5 条每日任务关联、时区 `-480`）；真实 429 限流与其余错误分支仍由内存假服务器覆盖，未触发过真实限流；自动同步的定时触发、归档展开按钮与重连换账号界面尚未在真实界面等待或点击验证；周期步进、开关、分段选择与文字链接的按压反馈已由用户实机检查；浅色外观与英文界面未在实机切换。
