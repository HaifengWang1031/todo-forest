# 专注花园（todo-forest）

A focus timer, todo list and daily task mod for Herdr, with optional two-way Habitica sync.

专注花园是 Herdr 右侧栏/独立标签页里的一个 mod：拖圆盘定时间，种一棵树；旁边是待办和每日任务，可连接 Habitica 双向同步。界面跟随 Herdr 的浅色/深色外观，默认中文，设置里可切换 English。

![专注花园中文面板实机截图](docs/screenshots/zh-panel.png)

## 安装与入口

把本目录放到 `~/.config/herdr-app/mods/todo-forest/`（`mod.json` 保持在目录根），Herdr 会自动发现 mod；保存任意文件即可热重载。命令面板搜索「专注花园」，`mod.json` 提供「右侧栏」（开关布局里的 `focus-panel` 区块）和「独立标签页」两个入口。

```sh
herdr-app check ~/.config/herdr-app/mods/todo-forest
herdr-app status   # errors 应为 []
```

## 功能

- **专注计时**：圆盘 5–180 分钟（步进 5 分钟、两端硬停）；点击圆盘后可用方向键按 5 分钟调节（强调描边表示聚焦）；植物随分钟变档。计时中、歇息、完成三种卡片，完成后可一键勾掉绑定的待办。纯图标按钮、勾选框与圆盘都带无障碍标签。
- **中断规则**：离开即枯萎 / 手动放弃才枯萎（默认）/ 无枯萎。
- **待办**：添加、勾选、点标题改名、上移下移、备注、子清单（最多 20 项）、删除、清空已完成、▶ 绑定一次专注。
- **每日任务**：Habitica 式排程——每天 / 每周 / 每月 / 每年、重复间隔、激活日、每月第 N 天（短月按月末）、开始日期、暂停与启用、排序；按天记录完成，连续天数只算到期日，非到期日不可勾选。
- **森林与统计**：今日森林、最近 7 天（点某天看明细）、更早记录（按月归档，默认最近 6 个月，可展开全部月份）与统计行。
- **设置与可靠性**：中断规则、结束提示音、隐藏今日无需任务、界面语言、Habitica 连接 / 断开 / 立即同步 / 自动同步周期、立即备份、从最近备份恢复、清空历史与统计。保存失败有 banner 与重试；状态读不出来或来自更新版本时先备份原文并提示；破坏性操作有 12 秒撤销；面板输入框持有键盘时 Esc 逐层退出。

## Habitica 同步

### 连接与显示

在设置卡最下方的 **Habitica** 区域输入 User ID 与 API Token（Habitica 网页 Settings → Site Data 里可见），点「连接」。凭据只由用户本人在界面输入，不经过聊天、命令行或环境变量。已连接后可点「更新凭据」原地替换（打开时聚焦用户 ID，Esc 或「取消」退出并清空输入，无需先断开），或「断开连接」（需确认，删除本机凭据）。设置卡显示掩码 ID、上次同步时间、自动同步说明、本地化错误与已脱敏消息、限流窗口（含可再试时间）与预算提示；远端删除的任务留在本地并显示「仅本地」。

### 何时同步

- 触发时机：点「连接」成功后一次、点「立即同步」、本地待办/每日任务发生同步相关改动后，以及周期检查。自动规划在 `auto-sync.js`：只对会同步到 Habitica 的字段变化（待办标题/备注/完成/子项，每日任务标题/备注/排程/完成日）计算指纹，忽略关联快照、墓碑、排序、`paused`、每日任务子项、会话和设置；改动后约 2 秒去抖合并，两次自动 pass 至少间隔 30 秒，冷却期间新改动排队；未就绪期间的本地改动不推进 baseline，凭据恢复就绪后自动排队；自动 pass 被拒或 `cx.spawn` 失败按 30 秒冷却退避。定时器全部走宿主 `cx.timer.after`（不使用 `setTimeout`/`setInterval`）。
- 周期检查：距 `lastSyncAt` 达到设置的「自动同步周期」且成功同步过时触发。周期默认 24 小时，可在设置卡用步进控件在 1/2/4/6/12/24/48/72/168 小时（1 小时–7 天）间调整，保存在 `state.settings.syncPeriodHours`。检查间隔为 `min(1 小时, 周期/4)`，启动时也会检查一次（到期则 2 秒后同步）；从未成功同步过（`lastSyncAt` 为 0）时不自动触发。周期 pass 被拒或失败会记录本次周期尝试，整周期退避；限流阻塞窗口内跳过，窗口结束后再由到期检查触发。改变周期会立即重排检查并重新判断到期；周期 pass 触发前再次校验当前周期。
- 每次 pass 最多发 24 个请求（`MANUAL_BUDGET`）；预算用尽且无错误时设置卡提示并在 30 秒后自动续跑（手动点「立即同步」可立刻继续）；服务端 `remaining <= 1` 时提前停下。
- 每个 HTTP 请求（含读取 JSON 响应体）由宿主 `cx.timer.after` 设 30 秒超时；超时按网络错误记下并结束本轮，`sync.running` 复位，不会锁死按钮或断开。断开或关闭面板时，进行中的 pass 在下一个请求前取消，不继续发请求或回写同步元数据；关闭面板只置取消信号、不等待在途请求。面板关闭或应用退出后不自动同步。

### 同步范围与冲突

- 待办 ↔ Habitica todo：标题、备注、完成状态；子项 ↔ checklist（双向，上限 20 项，超出只留本地）。本地标题上限 120 字符、备注上限 200 字符（空白折叠）；远端更长文本在本地未编辑该字段时保持原样，本地编辑后推送会按上限截断。
- 每日任务 ↔ Habitica daily：标题、备注、重复周期（frequency / everyX / 每周星期 / 每月日期 / startDate）与今日完成状态；`doneDays` 只保留最近 400 天且不回写。每日任务子项、`paused`、排序只留本地；priority、tags、reminders、`weeksOfMonth`、历史完成次数不回写。远端 monthly 有多个 `daysOfMonth` 或非空 `weeksOfMonth` 时跳过排程双向写入（保留远端规则）。
- 首次连接：本地已有任务按标题匹配远端未关联任务（本地值胜出并推送差异；按标题配对上的子项才进入合并基线，远端独有 checklist 导入本地）；远端未完成 todo 与全部 daily 导入本地；已完成 todo 不批量导入（只用于匹配已关联任务）；habit / reward 忽略。
- 已关联任务用「上次一致的快照」三路合并：只有一边改了推那一边，两边改同一字段以本地为准，两边改成一样只收敛不写远端；checklist 完成度用幂等 PUT（不用 toggle 接口）。单任务合并报错（含首次按标题配对的合并）以任务标题作前缀（截断 200 字符）显示。
- 本地删除/清空已完成不删除远端任务，只解除关联并把远端 id 记入 `ignored` 墓碑（去重保序，上限 200），后续不会重新导入。撤销删除会恢复任务关联并把远端 id 移出墓碑；对仍存在的任务只回滚内容，保留当前关联、快照与子项 `hid`；撤销「恢复备份」会把恢复前快照里的墓碑合并进当前 `ignored`。远端删除任务时本地保留、清掉关联与子项 hid、标上 `habiticaDetached` 并显示「仅本地」。
- 限流 429 记下 `blockedUntil`（取 `Retry-After` 与限流窗口较晚者），窗口内不发请求并显示可再试时间；阻塞窗口跨重启保留。自动 pass 出错不会立刻循环重试，等下一次本地改动、手动点击或下一个周期。错误消息把 Token 与 User ID 替换成 `[redacted]`。
- 时区：daily `startDate` 按当地零点编码，往返稳定；「今日」完成状态按 `GET /user` 的 `preferences.timezoneOffset` 计算并保存（缺失或非法时不写入，下次同步再读取），界面「今日」按本机时区。

## 数据与隐私

- 状态文件：`~/.config/herdr-app/data/todo-forest/state.json`（`version: 3`；读取 v2 自动升级并补 `habitica` 同步记录，同步失败不会降级）。读取时逐字段清洗：坏数字修正、无法识别的计时器/损坏快照或关联丢弃、`ignored` 去重截断；90 天以前会话折进按月 `archive`；写入串行且只写最新快照，发现文件被外部修改先把磁盘版本存进 `backups/` 再覆盖。
- 备份：`backups/` 含手动备份 `state-*`（保留最近 5 份）、损坏原文 `corrupt-*` 与更新版本原文 `future-*`；恢复时跳过读不出来或来自更新版本的备份，并告知跳过了几份。
- Habitica 凭据：独立文件 `~/.config/herdr-app/data/todo-forest/habitica.json`，写入前校验格式（只允许字母、数字、短横线、下划线，最长 128）；保存时数据目录收紧为 `0700`（用户连接前保持原有权限），每次写入用带唯一后缀的临时文件 `0600` 写完原子替换并收紧权限，并发保存不会互踩；清空时顺带删除遗留的 `habitica.json.*.tmp`；读写失败返回错误而不是抛出。
- 运行时兼容：Herdr 的 `fs/promises` 只有精简子集（`readFile`、两参数 `writeFile`、`readdir`、`exists`、`unlink`、`mkdir`，没有 `chmod`/`rename`/`rm`/`stat`，缺失文件错误的 `.code` 不一定是 `ENOENT`），因此权限与原子替换在真实运行时通过 `herdr.exec` 的 `chmod`/`mv` 完成（检测到 `fs.chmod`/`fs.rename` 的测试环境直接使用 Node fs），缺失判断同时检查错误码与消息并在未知错误时用 `exists` 兜底，非目录路径仍判为 `io`；`store.js` 的备份写入只用两参数 `writeFile`、旧备份清理用 `unlink`。
- 凭据不会进入 `state.json`、备份、撤销快照、shared 状态、通知或任何渲染文本；API Token 只存在于客户端闭包与请求头，错误消息会把 Token 与 User ID 替换成 `[redacted]`。

## 开发

零依赖，只需要 Node（使用内置 test runner）：

```sh
npm test         # 全部测试（231 项）
npm run lint     # 约定与运行时限制检查
npm run bench    # 重绘、派生行、保存耗时
npm run check    # lint + 测试
npm run ci       # 语法 + lint + 测试 + herdr-app check（未安装则跳过）
```

### 约定

- 文案只在 `strings.js` / `strings-zh.js` / `strings-en.js`；颜色只来自 `theme()`（由 `theme.js` 映射）；视图 `*-view.js` 只接收 `v = { app, S, L, cx, now, today }`，不直接写 `app.*`。
- 可点击控件统一走 `ui.js` 的 `press()`：带 hover 与按压态（`active` 降低不透明度：默认 0.7，开关/分段选择 0.55，文字链接 0.65 并换选中底色，步进按钮 0.8 并换选中底色；`toggle.js` 也走同一个 `press()`）。
- 交互走动作模块（`sessions.js` / `todos.js` / `dailies.js` / `settings.js` / `data-tools.js` / `habitica-actions.js` / `ui-actions.js`），Habitica 账号同步状态、pass 状态机与断开/关闭迁移由 `habitica-controller.js` 持有，Habitica 表单清理统一走 `habitica-form.js`；同步状态清洗/墓碑/撤销保留在 `sync-state.js`，远端 id 与时区规范化在无 import 的 `sync-normalize.js`，通用 `undo.js` 不依赖 Habitica；动作通过 `app.commit` 落盘，异步任务在 `cx.spawn` 中执行（`spawn-task.js` 统一失败兜底）。
- 运行时禁止 `setTimeout`/`setInterval`/`document`/`localStorage` 等；定时器用宿主 `cx.timer.after`；文本输入框只能在 `init`、事件处理或 `cx.spawn` 中创建（不能在 `render`），由 `panel.inputs` 保管并在条目消失时 `release()`；缓存按对象身份失效，动作要替换数组（`doneDays`/`sub`/`sessions`）；失焦提交用 `cx.timer.after(0, …)` 让 Esc 取消优先；无障碍标签挂在输入控件本身。
- `scripts/lint.mjs` 检查 import 可达性、无环依赖、源码 600 行上限、运行时限制、文案/颜色约定与视图写状态（覆盖方括号路径、`delete`、`++/--`、`??=`/`&&=`/`||=`、`Object.assign(app...)`/`Reflect.set(app...)` 与 `const/let/var`/裸别名，不误报 `application` 等非 `app` 对象）；纯规则抽在 `scripts/lint-rules.mjs`，由 `tests/lint-rules.test.mjs` 自测；lint 分开统计 `test files` 与 `test helpers`。

### 目录

| 路径 | 职责 |
| --- | --- |
| `main.js` `toggle.js` `commands.js` `shared-keys.js` | 入口按 `props().role` 选 toggle/panel；标签栏按钮；共用命令前缀分发与共享状态 key |
| `panel.js` `panel-tick.js` `keyboard.js` `panel-render.js` | 组合根（状态、生命周期、撤销、输入与命令接线）；心跳与跨日重绘；Esc 逐层退出；元素树与主题读取 |
| `*-view.js` `ui.js` `theme.js` `strings.js` `strings-zh.js` `strings-en.js` | 视图与通用构件、主题映射、中英文案 |
| `inputs.js` `dial.js` `item-key.js` | 输入框生命周期、圆盘指针换算与分钟落盘、条目键 |
| `sessions.js` `todos.js` `dailies.js` `settings.js` `data-tools.js` `habitica-actions.js` `ui-actions.js` `habitica-form.js` `spawn-task.js` | 动作层、Habitica 表单共享清理、异步任务兜底 |
| `store.js` `paths.js` `timer.js` `stats.js` `derive.js` `undo.js` `sync-period.js` `auto-sync.js` | 状态存取/迁移与路径布局、计时/排程/统计、派生缓存、通用撤销、周期规则与自动同步调度 |
| `habitica-controller.js` `habitica-credentials.js` `habitica-client.js` | 同步控制器（凭据加载/应用/清除、pass 状态机、断开/关闭迁移）；凭据独立文件；API v3 客户端（不抛错、不重试、不 sleep、超时由宿主定时器兜底、错误脱敏） |
| `sync-state.js` `sync-normalize.js` `habitica-mapping.js` `habitica-merge.js` `habitica-import.js` `habitica-sync.js` | 同步状态清洗/墓碑/撤销保留钩子；中性规范化；映射与快照；三路合并（五阶段子项合并）；配对/导入/创建；一次同步的预算、限流窗口、错误定位与时区计算 |
| `art/` `icons/` `docs/screenshots/` `tests/` `scripts/` | 单色 SVG 素材；实机截图；测试与 mock；lint、基准、CI |

### 测试与基准

`tests/helpers.mjs` 提供 mock 的 herdr 宿主与 gpui 上下文，`bootPanel` 在临时 home 中加载一份独立的 panel 副本（可预置 `habitica.json` 或替换 `globalThis.fetch`）；`tests/fake-habitica.mjs` 是共享内存 Habitica（任务、checklist、限流与错误注入）与把真实客户端请求接到它的假 fetch；mock 构件按 `gpui-kit.d.ts` 校验方法名，`tooltip()` 只接受字符串。`tests/` 顶层共 26 个 `.mjs`：22 个 `*.test.mjs`（合计 231 项）与 4 个辅助模块（`helpers`/`fake-habitica`/`loader`/`fixtures`），`tests/mocks/` 另有 4 个 mock 模块；lint 输出分别显示 `22 test files, 4 test helpers`。

`node scripts/bench.mjs --json` 输出机器可读结果：每项默认 3 次采样（`--samples=N` 指定 1–7 次），包含中位数 `ms` 与 `min`/`max`，首次绘制为单次并标明包含 JIT 预热，顶层含 `samples`。在 mock 宿主里，300 条待办、40 个每日任务、720 条会话时，一次重绘稳定后量级约 2–4 ms（首次含 JIT 约 7–11 ms），缓存后的每日行计算约 0.05–0.10 ms（重算约 0.55–0.70 ms，约快 8–11 倍），保存 415 KB 状态约 1–4 ms；这些数字随机器负载波动，精确值以当次 `--json` 输出的 median/min/max 为准，且为 mock 元素树数字，不含真实 GPUI 布局与绘制。

**验证状态**：全仓 231 项测试通过（22 个 `*.test.mjs` + 4 个辅助 `.mjs`）；`node scripts/lint.mjs` 报告 `52 sources, 22 test files, 4 test helpers, 4 scripts, 8 artwork files — nothing to report`；`bash scripts/ci.sh` 与 `herdr-app check` 通过；`herdr-app status` 的 `errors` 为空。真实运行时已验证凭据保存（`habitica.json` 0600、数据目录 0700）、连接与手动同步成功（5 条每日任务关联、时区 `-480`）；实机检查了周期步进、开关、分段选择与文字链接的按压反馈。浅色外观、英文界面、归档展开、周期定时触发与重连换账号界面目前由 mock/单测覆盖，尚未实机确认；真实 429 限流未触发过。

更早版本与修复记录见 [CHANGELOG.md](CHANGELOG.md)。

## 已知限制

- 只在插件面板运行期间有宿主定时器：没有系统提醒，面板关闭或应用退出后不自动同步。
- Esc 只在面板里有输入框持有键盘时到达（改名时一定成立）；面板不抢终端键盘焦点，排程编辑器和确认框靠自带「收起」/「取消」按钮关闭。
- 撤销只覆盖破坏性操作，单条 12 秒；每年周期在目标日期不存在的年份按当月最后一天。
- 每日任务历史 `doneDays` 最多保留最近 400 条，连续天数只能在保留范围内计算。
- 自动同步只覆盖上述字段：priority、tags、reminders、`weeksOfMonth`、多日 monthly 排程、每日任务子项、排序、`paused` 与完成天数历史不回写；本地删除任务不删除远端任务（只解除关联并记墓碑）；待办 checklist 最多 20 项；本地标题/备注上限 120/200 字符；远端已完成 todo 不批量导入。
- 没有 `tsc` 类型检查门禁：仓库有 `jsconfig.json`（`checkJs`）和 `gpui-kit.d.ts`，CI 只跑语法、lint、测试与 `herdr-app check`。
- 交互没有真实指针/键盘自动化，靠 mock 端到端测试与 `docs/screenshots/zh-panel.png` 实机截图；浅色外观与英文界面未在实机切换。
