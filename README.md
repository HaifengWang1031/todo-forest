# 专注花园（todo-forest）

A focus timer, todo list and daily task mod for Herdr, with optional two-way Habitica sync.

专注花园是 Herdr 右侧栏/独立标签页里的一个 mod：拖圆盘定时间，点圆盘中间的树可换树种，种一棵树；旁边是待办和每日任务，可连接 Habitica 双向同步。界面跟随 Herdr 的浅色/深色外观，默认中文，设置里可切换 English。

![专注花园中文面板实机截图（深色）](docs/screenshots/zh-panel.png)
![专注花园英文界面实机截图（浅色）](docs/screenshots/light-en-panel.png)

## 安装与入口

把本目录放到 `~/.config/herdr-app/mods/todo-forest/`（`mod.json` 与入口 `main.js` 保持在目录根，其余源码在 `src/` 下按职责分区），Herdr 会自动发现 mod；保存任意文件即可热重载。命令面板搜索「专注花园」，`mod.json` 提供「右侧栏」（开关布局里的 `focus-panel` 区块）和「独立标签页」两个入口。

```sh
herdr-app check ~/.config/herdr-app/mods/todo-forest
herdr-app status   # errors 应为 []
```

## 功能

- **专注计时**：圆盘 5–180 分钟（步进 5 分钟、两端硬停）；点击圆盘后可用方向键按 5 分钟调节（强调描边表示聚焦）；植物随分钟变档。计时中、歇息、完成三种卡片，完成后可一键勾掉绑定的待办。纯图标按钮、勾选框与圆盘都带无障碍标签。
- **树种选择**：直接点击圆盘中间的树（时间调节死区）在树框下方弹出锚定选择器（没有悬停灰底和气泡提示）；可选 8 套完整成长风格（植物标本 / 几何扁平 / 繁茂绘本 / 民间纹样 / 层叠松柏 / 经典自然树 / 奇幻梦树 / 剪纸剪影）、12 个补齐五档的树种（云片松 / 垂柳 / 猴面包树 / 银杏 / 枫树 / 樱花树 / 紫藤 / 翠竹 / 向日葵 / 幽灵蘑菇 / 星月树 / 树屋）与经典橡树，共 21 个条目，4 列网格。点选立即切换并写入设置；开始专注时把所选树种快照进会话，完成/枯萎/今日森林都按当次实际树种显示，计时进行中不开放更换。
- **中断规则**：离开即枯萎 / 手动放弃才枯萎（默认）/ 无枯萎。
- **待办**：添加、勾选、点标题改名、上移下移、备注、子清单（最多 20 项）、删除、清空已完成、▶ 绑定一次专注。
- **每日任务**：Habitica 式排程——每天 / 每周 / 每月 / 每年、重复间隔、激活日、每月第 N 天（短月按月末）、开始日期、暂停与启用、排序；按天记录完成，连续天数只算到期日，非到期日不可勾选。
- **森林与统计**：今日森林、最近 7 天（点某天看明细）、更早记录（按月归档，默认最近 6 个月，可展开全部月份）与统计行。
- **设置与可靠性**：中断规则、结束提示音、隐藏今日无需任务、界面语言、Habitica 连接 / 断开 / 立即同步 / 打开 Habitica 网页 / 自动同步周期、立即备份、从最近备份恢复、清空历史与统计。保存失败有 banner 与重试；状态读不出来或来自更新版本时先备份原文并提示；破坏性操作有 12 秒撤销；面板输入框持有键盘时 Esc 逐层退出。

## Habitica 同步

详细行为（连接与显示、何时同步、同步范围与冲突、凭据与运行时细节）见 [docs/habitica.md](docs/habitica.md)。要点：

- 凭据由用户本人在设置卡输入，只存独立文件 `habitica.json`（`0600`）；更新凭据无需先断开，断开需确认；Token 不进入状态、备份、撤销、shared、通知或渲染文本，错误消息脱敏。
- 待办/每日任务按「上次一致的快照」三路合并（冲突本地胜，双方相同只收敛）；待办子项双向同步；远端删除留在本地并标记「仅本地」；本地删除只解除关联并记墓碑。
- 昨日每日任务确认（RYA）：每次同步先读 `GET /user` 的 `needsCron`；有待确认候选时列出昨日到期未完成且未关闭 `yesterDaily` 的每日任务（已完成但未到期或关闭 `yesterDaily` 的任务不写入历史），确认时只对勾选项调用批量计分再 `cron`；候选为空时按官方前端自动 `cron`；未确认且 Habitica 已连接就绪时跳过每日任务合并/导入/创建、锁定已关联每日任务及其子项勾选并从今日计数排除，只照常同步待办；凭据缺失/不可读时卡片隐藏且不锁定。
- 设置卡 Habitica 区域与 RYA 卡片都有「打开 Habitica 网页」链接，通过宿主 `cx.open_url` 用系统浏览器打开 `https://habitica.com/`。
- 本地改动约 2 秒去抖、自动 pass 至少间隔 30 秒；周期默认 24 小时（可设 1 小时–7 天）；每次 pass 最多 24 个请求，429 阻塞窗口跨重启保留并显示可重试时间。

## 数据与隐私

- 状态文件：`~/.config/herdr-app/data/todo-forest/state.json`（`version: 3`；读取 v2 自动升级并补 `habitica` 同步记录，同步失败不会降级）。读取时逐字段清洗：坏数字修正、无法识别的计时器/损坏快照或关联丢弃、`ignored` 去重截断；90 天以前会话折进按月 `archive`；写入串行且只写最新快照，发现文件被外部修改先把磁盘版本存进 `backups/` 再覆盖。
- 备份：`backups/` 含手动备份 `state-*`（保留最近 5 份）、损坏原文 `corrupt-*` 与更新版本原文 `future-*`；恢复时跳过读不出来或来自更新版本的备份，并告知跳过了几份。
- Habitica 凭据独立存储与运行时权限/原子替换细节见 [docs/habitica.md](docs/habitica.md)；凭据不进入 `state.json`、备份、撤销快照、shared 状态、通知或任何渲染文本。

## 开发

零依赖，Node `>=24`（CI 在 Node 24 与 26 上验证），使用内置 test runner 与覆盖率：

```sh
npm test          # 全部测试（304 项）
npm run lint      # 约定与运行时限制检查
npm run coverage  # 覆盖率门槛：lines ≥ 95%、branches ≥ 88%、functions ≥ 90%
npm run bench     # 重绘、派生行、保存耗时
npm run check     # lint + 测试
npm run ci        # 语法 + lint + 测试与覆盖率 + herdr-app check（未安装则跳过）
```

`.github/workflows/ci.yml` 在 Node 24 与 26 上运行 `npm run ci`（最小 `contents: read` 权限、并发取消与 10 分钟超时）。许可证为 [MIT](LICENSE)。

### 约定

- 文案只在 `src/strings/` 的 `strings.js` / `strings-zh.js` / `strings-en.js`；颜色只来自 `theme()`（由 `src/ui/theme.js` 映射）；视图 `*-view.js` 只接收 `v = { app, S, L, cx, now, today }`，不直接写 `app.*`。
- 可点击控件统一走 `src/ui/ui.js` 的 `press()`：带 hover 与按压态（`active` 降低不透明度：默认 0.7，开关/分段选择 0.55，文字链接 0.65 并换选中底色，步进按钮 0.8 并换选中底色；`src/app/toggle.js` 也走同一个 `press()`）。
- 交互走动作模块：`src/focus/sessions.js`、`src/tasks/` 的 `todos.js` / `dailies.js`、`src/actions/` 的 `settings.js` / `data-tools.js` / `ui-actions.js` / `species.js`，以及 `src/habitica/habitica-actions.js`；Habitica 账号状态、pass 状态机与断开/关闭迁移由 `habitica-controller.js` 持有；Habitica 表单清理统一走 `habitica-form.js`；RYA 候选、历史与锁定规则在纯逻辑 `habitica-rya.js`；同步状态清洗/墓碑/撤销保留在 `sync-state.js`，时区与自定义日起点规范化在 `sync-normalize.js`（远端 id 清洗 `cleanRemoteId` 在 `src/focus/text.js`，纯逻辑层与 Habitica 共用），合并决策在 `habitica-decision.js`，任务与子项合并分别在 `habitica-merge.js` / `habitica-merge-subs.js`；通用 `undo.js`（`src/core/`）不依赖 Habitica。
- 面板的非持久化 UI 状态按子域归属：`ui.settings`（设置卡、清空/恢复确认与备份结果）由 `actions/settings.js` 定义默认值与关闭复位，`ui.habitica`（连接表单、编辑/聚焦/错误、断开确认与 RYA 勾选）由 `habitica-form.js` 定义默认值与统一复位，其余展开/改名/编辑器/通用确认/完成卡与圆盘树种弹层的 `ui.speciesOpen` 等留在 `ui` 顶层。`panel.js` 不转发 controller 或 inputs 方法：调用方直接使用 `app.habiticaController.*`、`tasks/inputs.js` 与 `actions/ui-actions.js`。
- 动作通过 `app.commit` 落盘，异步任务在 `cx.spawn` 中执行（`src/app/spawn-task.js` 统一失败兜底）。
- 运行时禁止 `setTimeout`/`setInterval`/`document`/`localStorage` 等；定时器用宿主 `cx.timer.after`；文本输入框只能在 `init`、事件处理或 `cx.spawn` 中创建（不能在 `render`），由 `panel.inputs` 保管并在条目消失时 `release()`；缓存按对象身份失效，动作要替换数组（`doneDays`/`sub`/`sessions`）；失焦提交用 `cx.timer.after(0, …)` 让 Esc 取消优先；无障碍标签挂在输入控件本身。
- `scripts/lint.mjs` 递归扫描根目录与 `src/`（跳过 `art/` 等非运行时目录），三张白名单（主题/文件系统/文案）按相对路径判定；检查 import 可达性、无环依赖、源码 600 行上限、运行时限制、文案/颜色约定、视图写状态以及 `art/plants/<id>/` 与物种目录的素材对应（覆盖方括号路径、`delete`、`++/--`、`??=`/`&&=`/`||=`、`Object.assign(app...)`/`Reflect.set(app...)` 与 `const/let/var`/裸别名，不误报 `application` 等非 `app` 对象）；纯规则抽在 `scripts/lint-rules.mjs`，由 `tests/lint-rules.test.mjs` 自测；lint 分开统计 `test files` 与 `test helpers`。

### 目录

源码统一放在 `src/`：`focus/` 与 `tasks/` 按功能域切片，其余按职责分区（`app/`、`ui/`、`actions/`、`core/`、`habitica/`、`strings/`）；根目录只保留入口 `main.js`、配置与文档。8 个微 module 按归属放置：`src/habitica/` 的 `habitica-decision.js` / `habitica-form.js` / `sync-normalize.js` / `sync-period.js`，`src/app/` 的 `spawn-task.js` / `shared-keys.js`，`src/core/` 的 `paths.js` / `item-key.js`；路径 seam 只在 `paths.js`，`store.js` 不再重新导出路径 thunk。

| 路径 | 职责 |
| --- | --- |
| `main.js` | Herdr 入口：按 `props().role` 选择 toggle/panel，并委托 `render` / `close` |
| `src/app/` | `panel.js` `panel-render.js` `panel-tick.js` `toggle.js` `commands.js` `keyboard.js` `shared-keys.js` `spawn-task.js`：组合根（状态、生命周期、撤销、命令与渲染/同步接线，不转发 controller 或 inputs 方法）、心跳与跨日重绘、标签栏按钮、命令前缀分发、共享 key、Esc 逐层退出、元素树与主题读取、异步任务兜底 |
| `src/focus/` | `plant.js` `text.js` `recurrence.js` `focus.js` `stats.js` `derive.js` `sessions.js` `dial.js` `dial-view.js` `forest-view.js`：植物档位/树种目录与圆盘几何、文本/ID/日期/时钟工具、每日排程与连续天数、专注会话生命周期与心跳恢复、统计、派生缓存、会话动作、圆盘控制与闲置/森林视图 |
| `src/tasks/` | `todos.js` `dailies.js` `inputs.js` `todo-view.js` `daily-view.js` `item-view.js`：待办与每日任务动作、列表输入框生命周期与待办/每日/条目视图 |
| `src/ui/` | `ui.js` `theme.js` 与 `views/` 下 `banner-view.js` `header-view.js` `session-view.js` `settings-view.js` `species-view.js`：通用构件与 `press()`、主题映射、横幅/标题栏/会话/设置/树种选择器视图（`habitica-view.js` 归 Habitica 子系统） |
| `src/actions/` | `settings.js` `data-tools.js` `ui-actions.js` `species.js`：设置动作与设置卡默认状态/关闭复位、备份恢复与清空历史、通用 UI 状态与条目输入清理、树种选择器开关与选树持久化 |
| `src/core/` | `store.js` `paths.js` `undo.js` `item-key.js`：状态存取/迁移、路径布局（唯一路径 seam，store 不再透传）、通用撤销、条目键与保留输入槽 key |
| `src/habitica/` | `habitica-controller.js` `habitica-credentials.js` `habitica-client.js` `habitica-actions.js` `habitica-form.js` `habitica-view.js` `habitica-mapping.js` `habitica-decision.js` `habitica-merge.js` `habitica-merge-subs.js` `habitica-import.js` `habitica-rya.js` `habitica-sync.js` `sync-state.js` `sync-normalize.js` `sync-period.js` `auto-sync.js`：Habitica 连接、凭据独立文件、API v3/v4 客户端（不抛错、不重试、不 sleep、超时由宿主定时器兜底、错误脱敏）、映射、三路合并、昨日每日任务确认规则、同步编排、表单状态默认值与统一复位、控件与自动同步调度 |
| `src/strings/` | `strings.js` `strings-zh.js` `strings-en.js`：中英文案与格式化 |
| `art/` `icons/` `docs/` `tests/` `scripts/` | 单色 SVG 素材（根目录保留经典橡树 `plant-*.svg`，`art/plants/<id>/` 存放 20 套树种各 5 档）；中文实机截图与 [Habitica 详细文档](docs/habitica.md)；测试与 mock；lint、基准、CI |
| `.github/workflows/ci.yml` `LICENSE` | GitHub Actions（Node 24 / 26 运行 `npm run ci`）；MIT 许可证 |

### 测试与基准

`tests/helpers.mjs` 提供 mock 的 herdr 宿主与 gpui 上下文，`bootPanel` 在临时 home 中加载 panel 并预置状态或凭据（可替换 `globalThis.fetch`）；`tests/fake-habitica.mjs` 是共享内存 Habitica（任务、checklist、限流与错误注入）与把真实客户端请求接到它的假 fetch。mock 构件按声明校验元素方法名：本地存在 `gpui-kit.d.ts`（由 gpui-shell 生成并写入 `.gitignore`）时解析它，否则回退到冻结的 `tests/mocks/kit-methods.txt` 方法名快照，因此新克隆与 CI 仍会拦住 kit 未声明的方法调用；两者都不存在时才跳过校验。`tooltip()` 只接受字符串，其余事件、树结构与行为测试照常运行。

`tests/` 顶层共 35 个 `.mjs`：31 个 `*.test.mjs`（合计 304 项）与 4 个辅助模块（`helpers`/`fake-habitica`/`loader`/`fixtures`），`tests/mocks/` 另有 4 个 mock 模块与方法名快照 `kit-methods.txt`（其中 `gpui-base` mock 支持受控 `Popover` 的开关与内容渲染）；lint 输出分别显示 `31 test files, 4 test helpers`。当前覆盖率实测约 lines 99.5%、branches 91.6%、functions 97.9%（多次运行略有波动，门槛 95/88/90）。

`node scripts/bench.mjs --json` 输出机器可读结果：每项默认 3 次采样（`--samples=N` 指定 1–7 次），包含中位数 `ms` 与 `min`/`max`，首次绘制为单次并标明包含 JIT 预热，顶层含 `samples`。在 mock 宿主里，300 条待办、40 个每日任务、720 条会话时，一次重绘稳定后量级约 2–4 ms（首次含 JIT 约 7–11 ms），缓存后的每日行计算约 0.05–0.10 ms（重算约 0.55–0.70 ms，约快 8–11 倍），保存 415 KB 状态约 1–4 ms；这些数字随机器负载波动，精确值以当次 `--json` 输出的 median/min/max 为准，且为 mock 元素树数字，不含真实 GPUI 布局与绘制。

**验证状态**：全仓 **304 项测试通过**（31 个 `*.test.mjs` + 4 个辅助 `.mjs`）；`node scripts/lint.mjs` 报告 `60 sources, 31 test files, 4 test helpers, 4 scripts, 108 artwork files — nothing to report`；`npm run coverage` 通过（实测约 99.50/91.67/97.88）；`bash scripts/ci.sh` 与 `herdr-app check` 通过；树种选择器由 `tests/panel-species.test.mjs` 覆盖打开/选择/持久化/Esc 与点外部关闭/专注会话快照/森林按会话树种显示，并断言弹层锚定在树框下方、触发树无 tooltip 与悬停底色；新版弹层位置与鼠标交互待用户在真实 Herdr 中复验；`herdr-app status` 的 `errors` 为空。真实运行时已验证凭据保存（`habitica.json` 0600、数据目录 0700）、连接与手动同步成功（5 条每日任务关联、时区 `-480`）；实机检查了周期步进、开关、分段选择与文字链接的按压反馈。用户于 2026-12-18 在真实 Herdr 中确认浅色外观、英文界面、归档展开、周期定时触发、重连换账号界面与真实 429 限流均正常；仓库新增浅色外观 + English 界面实机截图 `docs/screenshots/light-en-panel.png`（原图保存，未修改内容）。

更早版本与修复记录见 [CHANGELOG.md](CHANGELOG.md)。

## 已知限制

- 只在插件面板运行期间有宿主定时器：没有系统提醒，面板关闭或应用退出后不自动同步。
- Esc 只在面板里有输入框持有键盘时到达（改名时一定成立）；面板不抢终端键盘焦点，排程编辑器和确认框靠自带「收起」/「取消」按钮关闭。
- 撤销只覆盖破坏性操作，单条 12 秒；每年周期在目标日期不存在的年份按当月最后一天。
- 每日任务历史 `doneDays` 最多保留最近 400 条，连续天数只能在保留范围内计算。
- 自动同步只覆盖上述字段：priority、tags、reminders、`weeksOfMonth`、多日 monthly 排程、每日任务子项、排序、`paused` 与完成天数历史不回写；本地删除任务不删除远端任务（只解除关联并记墓碑）；待办 checklist 最多 20 项；本地标题/备注上限 120/200 字符；远端已完成 todo 不批量导入。
- 没有 `tsc` 类型检查门禁：仓库有 `jsconfig.json`（`checkJs`），`gpui-kit.d.ts` 由 gpui-shell 在本地生成且不提交；CI 运行语法、lint、测试、覆盖率与 `herdr-app check`（未安装时跳过）。
- 交互没有真实指针/键盘自动化，靠 mock 端到端测试与实机截图（`docs/screenshots/zh-panel.png` 为深色中文，`docs/screenshots/light-en-panel.png` 为浅色 English）；浅色外观、英文界面等 6 项已由用户在真实 Herdr 中确认（2026-12-18）；圆盘中心树弹层选择器（锚定树框下方、无悬停提示与灰底）的新位置与鼠标交互待用户在真实 Herdr 中复验；昨日每日任务确认（RYA）与打开 Habitica 网页仅由 fake server 与 mock 宿主测试覆盖，尚未在真实 Habitica 账号、真实 Herdr 宿主浏览器中复验。
- 树种选择器提供 8 套完整成长风格 + 12 个补齐五档的树种 + 经典橡树共 21 个条目；`art/proposals/` 仅保留美术草案与预览页，不参与运行时。
