# Habitica 同步

专注花园的可选双向同步：本地待办、每日任务与 Habitica 的 todo / daily 对齐。同步只在面板打开、凭据就绪且满足触发条件时运行；不使用后台服务。凭据只由用户本人在界面输入，不经过聊天、命令行或环境变量。

## 连接与显示

在设置卡最下方的 **Habitica** 区域输入 User ID 与 API Token（Habitica 网页 Settings → Site Data 里可见），点「连接」。凭据写入独立文件 `~/.config/herdr-app/data/todo-forest/habitica.json`（`0600`），数据目录在连接时收紧为 `0700`，不进入 `state.json`、备份、撤销快照或 shared 状态。

已连接后可点「更新凭据」原地替换（打开时聚焦用户 ID，Esc 或「取消」退出并清空输入，无需先断开），或「断开连接」（需确认，删除本机凭据）。设置卡显示掩码 ID、上次同步时间、自动同步说明、本地化错误与脱敏消息、限流窗口（含可再试时间）与预算提示；远端删除的任务留在本地并显示「仅本地」。

## 何时同步

- 触发时机：点「连接」成功后一次、点「立即同步」、本地待办/每日任务发生同步相关改动后，以及周期检查。自动规划在 `src/habitica/auto-sync.js`：只对会同步到 Habitica 的字段变化（待办标题/备注/完成/子项，每日任务标题/备注/排程/完成日）计算指纹，忽略关联快照、墓碑、排序、`paused`、每日任务子项、会话和设置；改动后约 2 秒去抖合并，两次自动 pass 至少间隔 30 秒，冷却期间新改动排队；未就绪期间的本地改动不推进 baseline，凭据恢复就绪后自动排队；自动 pass 被拒或 `cx.spawn` 失败按 30 秒冷却退避。瞬态自动重试：任意 pass 若在尚未发出任何写请求的读取阶段因 `network`、`timeout` 或 `server`（5xx）失败，按 60 秒 → 5 分钟 → 15 分钟最多自动重试 3 次；成功同步、重新连接/更换凭据或断开时清零并取消待执行重试；写请求阶段失败不自动重试（避免丢失响应后重复创建或计分），鉴权、校验、限流与协议错误也不重试。
- 周期检查：距 `lastSyncAt` 达到设置的「自动同步周期」且成功同步过时触发。周期默认 24 小时，可在设置卡用步进控件在 1/2/4/6/12/24/48/72/168 小时（1 小时–7 天）间调整，保存在 `state.settings.syncPeriodHours`。检查间隔为 `min(1 小时, 周期/4)`，启动时也会检查一次（到期则 2 秒后同步）；从未成功同步过（`lastSyncAt` 为 0）时不自动触发。周期 pass 被拒会记录本次周期尝试并整周期退避；瞬态读取失败由上述有限自动重试补跑，重试耗尽后不再额外触发，直到下一个周期、手动点击或本地改动。限流阻塞窗口内跳过，窗口结束后再由到期检查触发。改变周期会立即重排检查并重新判断到期；周期 pass 触发前再次校验当前周期。
- 每次 pass 最多发 24 个请求（`MANUAL_BUDGET`）；预算用尽且无错误时设置卡提示并在 30 秒后自动续跑（手动点「立即同步」可立刻继续）；服务端 `remaining <= 1` 时提前停下。
- 每个 HTTP 请求（含读取 JSON 响应体）由宿主 `cx.timer.after` 设 30 秒超时；超时记为独立的 `timeout` 错误（界面用 `habitica.err.timeout` 文案并保留原始消息）并结束本轮，`sync.running` 复位，不会锁死按钮或断开。断开或关闭面板时，进行中的 pass 在下一个请求前取消，不继续发请求或回写同步元数据；关闭面板只置取消信号、不等待在途请求。面板关闭或应用退出后不自动同步。
- 定时器全部走宿主 `cx.timer.after`，不使用 `setTimeout`/`setInterval`。

## 同步范围与冲突

- 待办 ↔ Habitica todo：标题、备注、完成状态；子项 ↔ checklist（双向，上限 20 项，超出只留本地）。本地标题上限 120 字符、备注上限 200 字符（空白折叠）；远端更长文本在本地未编辑该字段时保持原样，本地编辑后推送会按上限截断。
- 每日任务 ↔ Habitica daily：标题、备注、重复周期（frequency / everyX / 每周星期 / 每月日期 / startDate）与今日完成状态；`doneDays` 只保留最近 400 天且不回写。每日任务子项、`paused`、排序只留本地；priority、tags、reminders、`weeksOfMonth`、历史完成次数不回写。远端 monthly 有多个 `daysOfMonth` 或非空 `weeksOfMonth` 时跳过排程双向写入（保留远端规则）。
- 首次连接：本地已有任务按标题匹配远端未关联任务（本地值胜出并推送差异；按标题配对上的子项才进入合并基线，远端独有 checklist 导入本地）；远端未完成 todo 与全部 daily 导入本地；已完成 todo 不批量导入（只用于匹配已关联任务）；habit / reward 忽略。
- 已关联任务用「上次一致的快照」三路合并：只有一边改了推那一边，两边改同一字段以本地为准，两边改成一样只收敛不写远端；checklist 完成度用幂等 PUT（不用 toggle 接口）。单任务合并报错（含首次按标题配对的合并）以任务标题作前缀（截断 200 字符）显示。合并决策在 `src/habitica/habitica-decision.js`，任务级合并在 `src/habitica/habitica-merge.js`，五阶段子项合并在 `src/habitica/habitica-merge-subs.js`。
- 本地删除/清空已完成不删除远端任务，只解除关联并把远端 id 记入 `ignored` 墓碑（去重保序，上限 200），后续不会重新导入。撤销删除会恢复任务关联并把远端 id 移出墓碑；对仍存在的任务只回滚内容，保留当前关联、快照与子项 `hid`；撤销「恢复备份」会把恢复前快照里的墓碑合并进当前 `ignored`。远端删除任务时本地保留、清掉关联与子项 hid、标上 `habiticaDetached` 并显示「仅本地」。
- 限流 429 记下 `blockedUntil`（取 `Retry-After` 与限流窗口较晚者），窗口内不发请求并显示可再试时间；阻塞窗口跨重启保留。自动 pass 的瞬态读取失败按上述 60 秒 / 5 分钟 / 15 分钟有限重试；写阶段失败、非瞬态错误或重试耗尽后不会立刻循环重试，等下一次本地改动、手动点击或下一个周期。错误消息把 Token 与 User ID 替换成 `[redacted]`。
- 时区：daily `startDate` 按当地零点编码，往返稳定；「今日」完成状态按 `GET /user` 的 `preferences.timezoneOffset` 与 `preferences.dayStart` 计算（`dayStart` 为 0–24 小时，按 Habitica 的整小时语义：本地 `hour < dayStart` 时仍算前一天，允许小数但以整点判断，每次同步从 profile 读取、不持久化；`timezoneOffset` 有效时保存，缺失或非法时不写入，下次同步再读取），界面「今日」按本机时区。

## 昨日每日任务确认（RYA）

Habitica 在跨日时要求先确认昨天的每日任务（Record Yesterday's Activity）。本插件在插件内完成确认，并提供网页链接：

- 每次同步 pass 先 `GET /user` 读取 `needsCron`、`preferences.timezoneOffset` 与 `preferences.dayStart`。时区优先级：调用参数 > profile 有效偏移 > 本地缓存的偏移 > 本机时区；逻辑「今天」为当前时刻按该偏移与 `dayStart` 计算出的 Habitica 日期，「待确认日」为逻辑昨天。
- `needsCron` 为真时，从远端每日任务中列出候选：类型为 daily、不属于 group、`yesterDaily !== false` 且在待确认日到期；其中未完成的进入候选，已完成的只记入 `completedIds` 用于保留历史。到期规则按 Habitica `shouldDo`：`startDate` 按用户时区换算为本地日期且不能晚于待确认日；daily 按整天间隔与 `everyX`；weekly 按 `repeat` 的星期键（周一优先）与周差/间隔；monthly 优先 `weeksOfMonth`（从 0 开始的第几周）加星期，其次 `daysOfMonth`（短月把月末钳制到当月最后一天），都没有时回退 `startDate` 的日并同样钳制；yearly 按周年与年差/间隔。非法 type、frequency、`everyX`、`startDate`、排程字段类型不匹配，或 `weeksOfMonth` / `daysOfMonth` 非空但没有任何有效值时不视为到期（不回退 `startDate`）；候选按远端 id 去重，文本清洗后按 `{ id, text }` 记入。已完成但未到期、关闭 `yesterDaily` 或属于 group 的任务不会进入 `completedIds`，也不会写入本地完成历史。
- 有候选且未确认时，持久化 `state.habitica.rya = { needed: true, day, candidates }`，跳过所有每日任务的合并、按标题配对、导入与本地每日任务创建，只照常同步待办（含创建/合并/子项）。同时把已关联每日任务里被污染的「今天」完成记录去掉，并按远端 `completed` 对齐待确认日的 `doneDays` 与快照 `{ doneDay, done }`；只有待确认日到期且未关闭 `yesterDaily` 的任务才可能记为完成，其他任务即使远端 `completed` 为真也按未完成处理，远端已删除、group 或未关联的任务不动。未确认期间，Habitica 已连接就绪时面板显示 RYA 卡片，已关联的每日任务在界面上锁定勾选（含子项勾选）并显示「待确认」徽标，也不计入「今日」完成计数；仅本地每日任务仍可正常使用。凭据缺失/不可读或尚未就绪时 RYA 卡片隐藏，已关联每日任务不锁定（仍可本地打卡），重新连接后按持久化的待确认状态恢复锁定与确认入口。旧状态没有 `rya` 字段时按 `null` 读取；正常同步（`needsCron` 为假）会清掉过期 `rya`，旧数据里被污染的本日完成由常规三路合并自愈。
- 确认时只对「当前候选 ∩ 已勾选」调用 `POST /api/v4/tasks/bulk-score`（请求体为 `[{ id, direction: "up" }]`，只包含勾选项；过期或不在当前候选里的 id 被忽略），随后更新本地远端视图、重新计算候选与待确认对齐，再调用 `POST /api/v4/cron`（v4 路由代理到 v3 的 cron）。只有过期 id 或未勾选任何候选时不发计分请求，直接 `cron`。成功清空 `state.habitica.rya`，重新拉取待办/已完成待办/每日任务三个列表并继续常规同步；之前已完成或本次已计分的待确认日会补进相应已关联/新导入每日任务的 `doneDays`（`applyRyaHistory`），不改写新一天的快照。`bulkScore` 或 `cron` 失败时保留/更新待确认状态并标记 `mutated`，本次不自动重试写阶段，面板保留已勾选选择并可再次确认；`cron` 失败时已计分的候选会从剩余候选中移除。
- 候选为空时按官方前端行为自动 `cron` 开始新一天：先持久化空候选的待确认状态再发请求，失败时保留该状态，面板显示空候选提示与「开始新的一天」按钮可重试。确认动作在加载中、同步中、断开中、尚未就绪、没有待确认或仍处于限流阻塞窗口时不会启动 pass。RYA 的读取、计分、cron 与刷新请求计入同一 pass 的 24 请求预算；`bulkScore` 与 `cron` 属于写请求，先于它们发生的读取失败仍按瞬态自动重试规则处理，进入写阶段后不自动重试。
- 设置卡 Habitica 区域与 RYA 确认卡片各有一个「打开 Habitica 网页」链接，点击通过宿主 `cx.open_url("https://habitica.com/")` 用系统浏览器打开；宿主拒绝或抛错时静默忽略，不影响面板。两张卡片使用不同节点 id（`tf-habitica-web` 与 `tf-rya-web`），避免同一渲染树重复 id。

## 凭据与运行时细节

- API Token 只存在于客户端闭包与请求头；错误消息会把 Token 与 User ID 替换成 `[redacted]`；界面只显示掩码 User ID。
- 凭据写入前校验格式（只允许字母、数字、短横线、下划线，最长 128）；保存时数据目录收紧为 `0700`（用户连接前保持原有权限），每次写入用带唯一后缀的临时文件 `0600` 写完原子替换并收紧权限，并发保存不会互踩；清空时顺带删除遗留的 `habitica.json.*.tmp`；读写失败返回错误而不是抛出。
- Habitica 运行时的 `fs/promises` 只有精简子集（`readFile`、两参数 `writeFile`、`readdir`、`exists`、`unlink`、`mkdir`，没有 `chmod`/`rename`/`rm`/`stat`，缺失文件错误的 `.code` 不一定是 `ENOENT`），因此权限与原子替换在真实运行时通过 `herdr.exec` 的 `chmod`/`mv` 完成（检测到 `fs.chmod`/`fs.rename` 的测试环境直接使用 Node fs），缺失判断同时检查错误码与消息并在未知错误时用 `exists` 兜底，非目录路径仍判为 `io`。
