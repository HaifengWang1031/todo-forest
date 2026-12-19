# 更新记录

## 2.4.19 — 2026-12-19

### Habitica 同步失败修复、昨日每日任务确认（RYA）与验收修正

- 同步失败修复：请求超时记为独立 `timeout` 错误并本地化提示；自动同步在尚未发出写请求的读取阶段遇到 `network` / `timeout` / `server`（5xx）时按 60 秒 → 5 分钟 → 15 分钟最多重试 3 次，写阶段 `mutated` 失败、鉴权/校验/限流/协议错误不自动重试；成功、重连或断开时清零并取消待重试。
- 昨日每日任务确认（RYA）：每次 pass 先 `GET /user` 读取 `needsCron`、`timezoneOffset` 与 `dayStart`；新增纯逻辑 `src/habitica/habitica-rya.js` 计算昨日到期候选（daily/weekly/monthly/yearly、`weeksOfMonth`、`daysOfMonth` 短月钳制、`dayStart` 整小时语义）和完成历史；待确认期间跳过每日任务合并/导入/创建、锁定已关联每日任务及其子项并排除今日计数；确认只对勾选候选调用 v4 `bulk-score` 后执行 v4 `cron`，空候选自动 `cron`，失败保留待确认状态可重试；确认成功后刷新任务并补写待确认日历史，旧状态自动清洗并修复被污染的本日完成。
- 网页链接：设置卡 Habitica 区域与 RYA 卡片新增「打开 Habitica 网页」链接，通过宿主 `cx.open_url` 打开 `https://habitica.com/`，宿主报错静默忽略。
- 验收修正：`completedIds` 与待确认状态对齐只对待确认日到期且 `yesterDaily !== false` 的每日任务生效，未到期或关闭的任务不再污染本地完成历史；`weeksOfMonth` / `daysOfMonth` 非空但无有效值时不回退 `startDate`；小数 `dayStart` 改为整小时比较；RYA 锁定仅在 Habitica 已连接就绪时生效，凭据缺失/不可读时卡片隐藏且不锁定已关联每日任务。
- 测试、文档与 README 同步更新：304 项测试（31 个 `*.test.mjs`）全部通过；`node scripts/lint.mjs` 报告 `60 sources, 31 test files, 4 test helpers, 4 scripts, 108 artwork files — nothing to report`；覆盖率约 lines 99.50% / branches 91.67% / functions 97.88%；`bash scripts/ci.sh`（含 `herdr-app check`）通过；真实 Habitica 账号与真实 Herdr 浏览器打开尚未复验。

## 2.4.18 — 2026-12-18

### 圆盘弹层选择树种（8 套完整风格 + 12 个补齐五档的树种接入）

- 点击圆盘中间的树（原本的时间死区）打开 `gpui-base` 的受控 `Popover` 锚定选择器，锚点为 `top_center`，弹层出现在树框下方；触发树去掉悬停灰底与「点击更换树种」气泡，直接点击即可打开（保留无障碍标签）；Esc 与点外部/再点树关闭；专注进行中不开放更换。当前选中高亮，点选立即切换圆盘与专注卡植物并写入 `state.settings.species`。
- 选择器为 4 列网格（面板宽 312，缩略图 32），共 21 个条目：8 套完整风格（`botanical` 植物标本 / `geometric` 几何扁平 / `storybook` 繁茂绘本 / `folk` 民间纹样 / `conifer` 层叠松柏 / `almanac` 经典自然树 / `dream` 奇幻梦树 / `papercut` 剪纸剪影）、12 个补齐五档的树种（`pine` 云片松 / `willow` 垂柳 / `baobab` 猴面包树 / `ginkgo` 银杏 / `maple` 枫树 / `cherry` 樱花树 / `wisteria` 紫藤 / `bamboo` 翠竹 / `sunflower` 向日葵 / `ghost` 幽灵蘑菇 / `moon` 星月树 / `treehouse` 树屋）与 `oak` 经典橡树。
- 树种快照：开始专注时把当前选择的树种写入 `active.species`，完成/枯萎生成会话时带入 `sessions[].species`；圆盘、专注卡、完成卡、今日森林与枯萎图全部改走 `plantArt(tier, species)` / `plantWitheredArt(species)`；旧设置/旧会话缺失或无法识别的树种统一回退 `oak`（沿用根目录 `art/plant-*.svg`，历史不破坏）。
- 正式素材：`art/plants/<id>/plant-{seedling,sapling,tree,ancient,withered}.svg` 共 20 个树种目录 × 5 档（8 套取自 `art/proposals/style-a…h`，12 个树种取自 `art/proposals/species/<id>/`）；`scripts/lint.mjs` 递归校验物种目录与素材文件存在性，并跳过 `art/` 不作为运行时源码扫描。
- 新增 `src/actions/species.js`（`setSpeciesOpen` / `chooseSpecies`）与 `src/ui/views/species-view.js`（4 列缩略图网格）；`plant.js` 增加 `SPECIES_IDS` / `cleanSpecies` / `plantArt` / `plantWitheredArt`；`store.js`、`focus.js`、`sessions.js`、`dial-view.js`、`forest-view.js`、`session-view.js`、`keyboard.js`、中英文案同步；`gpui-base` mock 增加受控 `Popover` 支持并记录 `hover` 调用。
- 新增 `tests/panel-species.test.mjs` 与逻辑/动作/存储测试；测试 276 项（29 个 `*.test.mjs`），源文件 59 个，素材 108 个（含图标与经典橡树根素材）。验证：lint 通过、276 项测试通过、覆盖率约 99.47 / 91.53 / 97.62、`bash scripts/ci.sh`（含 `herdr-app check`）通过。

## 2.4.17 — 2026-12-18

### 归位微模块并移除 store 的路径透传（架构审查候选 05）

- 8 个微 module 按归属放置：`item-key.js` 从 `src/tasks/` 移回 `src/core/`（与 `paths.js` 同属共享契约，`ITEM_INPUT_SLOTS` / `itemInputKey` 保持不变），导入方 `actions/ui-actions.js`、`tasks/inputs.js`、`tasks/todo-view.js`、`tasks/daily-view.js`、`tasks/item-view.js` 同步更新；其余 7 个已在目标分区（`src/habitica/` 的 `habitica-decision.js` / `habitica-form.js` / `sync-normalize.js` / `sync-period.js`，`src/app/` 的 `spawn-task.js` / `shared-keys.js`，`src/core/` 的 `paths.js`）。
- `src/core/store.js` 删除 `export { backupDir, dataDir, statePath }` 三个路径透传（内部仍从 `paths.js` 导入使用），路径 seam 只保留在 `src/core/paths.js`（`pathsFor()` 与 5 个命名 thunk）；`tests/store.test.mjs` 改为直接从 `paths.js` 导入 `statePath` / `backupDir`，`tests/paths.test.mjs` 去掉对 store 透传的断言并新增「store 不再导出路径 thunk」断言；README 目录表与微模块约定同步。
- 总源文件仍为 57 个，测试仍为 269 项。验证：`node scripts/lint.mjs` 报告 `57 sources, 28 test files, 4 test helpers, 4 scripts, 8 artwork files — nothing to report`；269 项测试通过；覆盖率约 99.4 / 91.4 / 97.6；`bash scripts/ci.sh`（含 `herdr-app check`）通过。

## 2.4.16 — 2026-12-18

### 收窄 panel.js 组合根（架构审查候选 04）

- 删除 `panel.js` 中 12 个一行转发方法与 2 个 getter：`habitica` / `sync` getter 与 `loadHabitica` / `applyHabiticaCredentials` / `clearHabiticaCredentials` / `startSync` / `beginDisconnect` / `endDisconnect` / `waitForPass`（7 个 controller 转发）及 `openRename` / `toggleExpand` / `forgetItem` / `rebuildInputs` / `toggleEditor`（5 个 inputs 转发）；调用方改为直接使用 `app.habiticaController.*`（`habitica-actions.js`、`habitica-view.js`、`auto-sync` 回调）与 `inputs.*` / `ui-actions.*`（视图、`keyboard.js`、`panel.js`、`settings.js` 与 `scripts/bench.mjs`），`panel.js` 由 417 行降至 329 行（净减 88 行）。
- 按子域拆分 `app.ui`：设置卡与数据工具状态（`showSettings` / `confirmClear` / `confirmRestore` 及恢复/备份结果）归 `ui.settings`，由 `src/actions/settings.js` 持有默认值工厂 `defaultSettingsUi()` 与关闭复位 `toggleSettings()`；Habitica 表单状态（`connecting` / `editingHabitica` / `habiticaFocus` / `confirmDisconnect` / `habiticaFormError`）归 `ui.habitica`，由 `src/habitica/habitica-form.js` 持有默认值工厂 `defaultHabiticaUi()` 与统一复位；其余（展开/改名/编辑器/通用确认/完成卡等）保留在 `ui` 顶层。
- 依赖与行为保持：`clearConfirmations` 不再引用 Habitica（Esc 关闭确认时先清通用与设置确认，再按需调用 `habitica-actions.cancelDisconnect`）；`actions/ui-actions.js` 不再导入 `habitica-form.js`；`toggleEditor` 与 `forgetItem` 移入 `ui-actions.js`，保留输入槽 `ITEM_INPUT_SLOTS` / `itemInputKey` 定义在 `tasks/item-key.js`，避免 `todos` / `dailies` 与 `inputs.js` 形成导入环；关闭设置卡仍统一复位 Habitica 表单。
- 测试、基准与文档同步更新；总源文件仍为 57 个，测试仍为 269 项。验证：`node scripts/lint.mjs` 报告 `57 sources, 28 test files, 4 test helpers, 4 scripts, 8 artwork files — nothing to report`；269 项测试通过；覆盖率约 99.4 / 91.4 / 97.6；`bash scripts/ci.sh`（含 `herdr-app check`）通过。

## 2.4.15 — 2026-12-18

### 拆分 timer.js（架构审查候选 03）

- 把 454 行的 `src/focus/timer.js` 拆成四个按职责划分的纯 module（均无 herdr/gpui 导入、无文案）：`plant.js` 负责档位/圆盘几何与植物绘制规则，`text.js` 负责文本/ID/日期/时钟工具，`recurrence.js` 负责每日排程、连续天数与子项勾选规则，`focus.js` 负责专注会话生命周期与心跳/恢复；原 `timer.js` 的导出全部保留在对应 module（`STAGE_THRESHOLDS` 改为 `plant.js` 内部常量），行为不变。
- 消除纯逻辑层对 Habitica 的反向依赖：`cleanRemoteId`（含 `REMOTE_ID_RE`）从 `src/habitica/sync-normalize.js` 迁入 `src/focus/text.js`；`sync-normalize.js` 只保留 `normalizeTimezoneOffset`；`habitica-mapping.js` / `habitica-merge.js` / `habitica-merge-subs.js` / `sync-state.js`（以及因 `cleanText` 归属变化改为从 `../focus/text.js` 导入的 `habitica-import.js` / `habitica-sync.js`）全部改从 `../focus/text.js` 导入，`recurrence.js` 的 `normalizeSub` 直接用本地 `cleanRemoteId`。
- 26 个导入方（源码、测试与 `scripts/bench.mjs` / `scripts/lint.mjs`）按符号归属更新导入；相关注释与 README 目录表同步；`src/focus/` 现有 10 个 module，总源文件 57 个。
- 验证：`node scripts/lint.mjs` 报告 `57 sources, 28 test files, 4 test helpers, 4 scripts, 8 artwork files — nothing to report`；269 项测试通过；覆盖率约 99.46 / 91.40 / 97.61；`bash scripts/ci.sh` 与 `herdr-app check` 通过。

## 2.4.14 — 2026-12-18

### 功能域切片（架构审查候选 02）

- 新增 `src/focus/`：`timer.js` `stats.js` `derive.js` `sessions.js` `dial.js` `dial-view.js` `forest-view.js`（7 个）；新增 `src/tasks/`：`todos.js` `dailies.js` `item-key.js` `inputs.js` `todo-view.js` `daily-view.js` `item-view.js`（7 个）。`src/ui/` 保留 `ui.js` `theme.js` 与 4 个视图（`banner-view.js` `header-view.js` `session-view.js` `settings-view.js`），`src/actions/` 保留 `settings.js` `data-tools.js` `ui-actions.js`，`src/core/` 保留 `store.js` `paths.js` `undo.js`；`src/app/` 8、`src/habitica/` 16、`src/strings/` 3 不变，54 个源文件与 269 项测试不变，README 目录表同步更新。
- 切片边界保持单向：`src/tasks/` → `src/focus/`（`todos` / `dailies` / 列表视图引用计时、会话与派生），`src/focus/` 不导入 `src/tasks/`；`session-view.js` 因同时依赖 `sessions`（focus）与 `todos`（tasks）留在 `src/ui/views/`，避免报告预警的 `focus ↔ tasks` leakage。
- 验证：`node scripts/lint.mjs` 报告 `54 sources, 28 test files, 4 test helpers, 4 scripts, 8 artwork files — nothing to report`；269 项测试与覆盖率通过（约 99.46 / 91.39 / 97.61）。

## 2.4.13 — 2026-12-18

### 目录重组（架构审查候选 01）

- 源码从根目录平铺收进 `src/` 六个按职责划分的分区：`app/`（组合根与宿主接线 8 个）、`ui/`（`ui.js` `theme.js` `inputs.js` `dial.js` 与 `views/` 下 9 个视图）、`actions/`（6 个）、`core/`（7 个）、`habitica/`（16 个，含客户端、凭据、映射、合并、同步、`habitica-view.js`、`habitica-actions.js` 与 `sync-*` / `auto-sync`）、`strings/`（3 个）；根目录只保留入口 `main.js`、`mod.json`、配置文件、`art/`、`icons/`、`docs/`、`scripts/` 与 `tests/`。54 个源文件与测试数量不变，README 目录表与 `docs/habitica.md` 同步更新。
- 工具链适配新布局：`scripts/lint.mjs` 改为递归扫描（跳过 `.git` / `node_modules` / `tests` / `scripts` / `coverage`），`ALLOWED_THEME` / `ALLOWED_FS` / `STRING_FILES` 由 basename 改为相对路径；`package.json` 覆盖率包含 `main.js` 与 `src/**/*.js`；`scripts/ci.sh` 语法检查覆盖 `src` 子目录；`tests/strings.test.mjs` 递归读取 `src/` 源码；全部源码、测试与脚本的相对导入批量更新。
- 验证：`node scripts/lint.mjs` 报告 `54 sources, 28 test files, 4 test helpers, 4 scripts, 8 artwork files — nothing to report`；269 项测试通过；覆盖率约 99.4 / 91.4 / 97.6；`bash scripts/ci.sh` 与 `herdr-app check` 通过。

## 2.4.12 — 2026-12-18

### Node 24 兼容修复

- GitHub Actions 首次运行发现 Node 24 矩阵失败：Node 24 的 `node --test` 会把位置参数目录 `tests/` 当作模块路径（`Cannot find module .../tests`），Node 26 才支持目录参数。`package.json` 的 `test` / `check` / `coverage` 脚本去掉目录参数，改用测试运行器默认发现（仍为 28 个测试文件、269 项测试）。
- 已在 Node v24.24.0 临时运行时和 Node v26.8.2 本机验证：`npm test` 269/269 通过，`npm run coverage` 约 99.4 / 91.4 / 97.6 通过，`bash scripts/ci.sh` 通过；并用 GitHub Actions 的 Node 24 / 26 矩阵复验。

## 2.4.11 — 2026-12-18

### 复评收尾

- **英文单复数修正**：`strings-en.js` 新增 `forest.countOne`（`{0} tree · {1}`）与 `stats.totalOne`（`{0} tree total`），`strings-zh.js` 同步补齐同名键（中文输出不变）；`forest-view.js` 的 `forestCount` 与统计行按数量选择单数/复数，修复英文界面显示 `1 trees` 的问题。`tests/strings.test.mjs` 与 `tests/panel-views.test.mjs` 增加对应断言（269 项测试保持）。
- **CI 去重**：`scripts/ci.sh` 去掉单独重复运行测试的 `tests` 步骤，由 `tests + coverage` 一次运行完整测试并校验覆盖率门槛（syntax → lint → tests + coverage → herdr-app check）；README 命令说明同步更新。
- 本轮其余无改动；重新运行 lint、269 项测试、覆盖率与 `scripts/ci.sh` 通过，之后再更新实机英文截图（当前 `light-en-panel.png` 仍显示修复前的 `1 trees`，待用户补拍替换）。

## 2.4.10 — 2026-12-18

### 截图证据

- 新增用户提供的真实 Herdr 截图 `docs/screenshots/light-en-panel.png`（800×1798，176,510 字节，PNG 原图保存、内容未修改；同时展示浅色外观与 English 界面）。README 图片区新增引用，「验证状态」与「已知限制」同步更新；仓库现有 `zh-panel.png`（深色中文）与 `light-en-panel.png`（浅色 English）两张实机截图。
- 本轮无源码改动；提交前重新运行 lint、269 项测试与覆盖率。

## 2.4.9 — 2026-12-18

### 最终复评收尾

- `tests/entry.test.mjs` 的 toggle 用例补上点击标签栏按钮 `tf-toggle` 的断言（触发 `layout.toggle` 隐藏 `focus-panel`），`toggle.js` 的函数覆盖率由 85.71% 升到 100%（lines 100% / branches 96.30%）。
- 更正 CHANGELOG 2.4.6 条目的 README 体积为当时实测的 7.2 千字符（12.7 KB）；2.4.7 条目的覆盖表述明确为 `toggle.js` lines 100%。
- 本轮无源码改动；lint、269 项测试、覆盖率、`scripts/ci.sh` 与无声明文件干净副本验证通过。

## 2.4.8 — 2026-12-18

### 实机验证收尾

- 用户于 2026-12-18 在真实 Herdr 中确认 1–6 项全部正常通过：浅色外观、English 界面、展开「更早记录」全部月份、自动同步周期调到 1 小时后的定时触发、断开后换账号重连界面、真实 429 限流。README 的「验证状态」与「已知限制」同步更新；仓库未新增对应截图（`docs/screenshots/` 仍只有既有的 `zh-panel.png`），未伪造任何实机证据。
- 本轮无源码改动；提交前重新执行 lint、269 项测试、覆盖率、`scripts/ci.sh` 与无声明文件干净副本验证。

## 2.4.7 — 2026-12-18

### 复评收尾与加固

- **无声明文件时方法名守卫继续生效**：新增 `tests/mocks/kit-methods.txt`（从本地 `gpui-kit.d.ts` / gpui-shell 0.7.1 解析出的 3606 个方法与属性名快照，约 36 KB）；`tests/mocks/element.mjs` 优先解析本地生成的声明文件，缺失时（新克隆、CI）回退到该快照，只有两者都不存在才跳过校验。新增断言确保守卫已加载且会拒绝 kit 未声明的方法。
- **入口 `main.js` 纳入测试与覆盖率**：新增 `tests/entry.test.mjs` 4 项测试，覆盖 `props().role` 为 `toggle` / `panel` / 缺省时的视图选择、`initial` 与 `props` 的优先级、`render` / `close` 委托，以及无声明文件时的守卫。入口文件由覆盖率盲区变为 100% 覆盖；`tests/loader.mjs` 将测试中的 `toggle.js` 统一解析到固定的 `?copy=toggle` 模块 URL，使各套件覆盖汇总到同一 toggle 模块。
- **CI 加固**：`.github/workflows/ci.yml` 增加顶层 `permissions: contents: read`、`concurrency`（按 ref 自动取消旧任务）、job `timeout-minutes: 10` 与 Node 24 / 26 矩阵。
- **文档与口径**：更正 2.4.6 条目中 README 与 `docs/habitica.md` 的体积单位（此前把字符数写成 KB）；`tests/panel-core.test.mjs` 过期注释改为与 `bootPanel` 共用同一模块 URL；README 更新测试数、测试文件数、lint 统计、方法名快照与 CI 矩阵说明。

### 测试与验证

- `node scripts/lint.mjs` 报告 `54 sources, 28 test files, 4 test helpers, 4 scripts, 8 artwork files — nothing to report`；`node --test tests/` **269/269 通过**（28 个 `*.test.mjs` + 4 个辅助 `.mjs`，共 32 个顶层测试模块）；`npm run coverage` 通过（约 99.4 / 91.3 / 97.5，`main.js` 100%，`toggle.js` lines 100%）；`bash scripts/ci.sh` 全部通过。
- 不含 `gpui-kit.d.ts` 的干净副本上，守卫从 `tests/mocks/kit-methods.txt` 加载并通过 269 项测试，确认新克隆与 CI 的校验强度不降级。
- 实机确认与提交邮箱：6 项实机验证随后由用户确认通过（见 2.4.8）；Git 提交作者邮箱是否改为 GitHub noreply 仍待用户提供地址。

## 2.4.6 — 2026-12-18

### 发布卫生与工程化

- **自动生成声明文件不再入库**：`gpui-kit.d.ts` 与 `tests/gpui-kit.d.ts` 取消 Git 跟踪并写入 `.gitignore`；`tests/mocks/element.mjs` 在声明文件存在时继续按方法名校验，缺失时安全跳过并在注释中说明原因，保证新克隆与 CI 在没有该文件时仍能完整运行 lint、测试与覆盖率（已用无 `gpui-kit.d.ts` 的干净副本验证）。
- **许可证与包元数据**：新增 MIT `LICENSE`；`package.json` 升至 2.4.6，移除 `private`，补 `description`、`author`、`license`、`engines.node >= 24` 与 `coverage` 脚本。
- **GitHub Actions 与覆盖率门禁**：新增 `.github/workflows/ci.yml`（Node 24 运行 `npm run ci`）；`npm run coverage` 使用 Node 内置 test coverage，门槛 lines ≥ 95%、branches ≥ 88%、functions ≥ 90%；`scripts/ci.sh` 在测试后执行覆盖率步骤。
- **覆盖率统计修复**：`tests/helpers.mjs` 的 `bootPanel` 改为加载同一份 `panel.js` 模块（每次实例化新 Panel、仍使用独立临时 home），toggle 测试统一使用固定的 `?copy=toggle` 副本，使 Node 的跨进程覆盖率正确汇总全部端到端测试。

### 架构与可维护性

- **合并模块拆分**：三路合并决策函数 `decide` 移至中性的 `habitica-decision.js`（12 行）；待办 checklist 五阶段合并移入 `habitica-merge-subs.js` 并导出 `createSubMerger`（233 行）；`habitica-merge.js` 由 542 行降至 305 行，保持原行为与导入无环。

### 测试

- 新增 5 个测试文件、34 项测试（总计 **265 项全部通过**）：`tests/actions.test.mjs` 12 项（待办/每日任务动作、数据工具、Habitica 连接操作及错误/不可用分支）、`tests/ui-modules.test.mjs` 9 项（输入框生命周期、Esc 层级、主题回退、spawn 兜底、表单清理）、`tests/panel-core.test.mjs` 4 项（面板组合根查找、共享状态异常、撤销与保存失败、关闭容错）、`tests/habitica-import.test.mjs` 6 项（标题配对/子项配对、远端导入、批量创建与协议错误、合并决策）、`tests/edge-cases.test.mjs` 3 项（自动同步定时器异常、圆盘边界、toggle 渲染）。
- 覆盖率从 lines 83.09% / branches 73.88% / functions 56.92% 提升到约 **99.4% / 91.3% / 97.5%**（门槛 95/88/90）；`habitica-actions.js`、`habitica-import.js`、`panel.js`、`keyboard.js`、`inputs.js`、`theme.js`、`spawn-task.js`、`habitica-form.js`、`todos.js`、`dailies.js` 等主要模块达到或接近全覆盖。

### 文档

- README 由 111 行 / 17 KB 精简至 100 行 / 约 7.2 千字符（12.7 KB）；Habitica 详细行为（连接与显示、触发时机、同步范围与冲突、凭据与运行时细节）拆到 `docs/habitica.md`（33 行 / 约 3.3 千字符，7.0 KB）；更新目录表、命令、覆盖率门槛、CI、许可证与生成文件说明。

### 测试与验证

- `node scripts/lint.mjs` 报告 `54 sources, 27 test files, 4 test helpers, 4 scripts, 8 artwork files — nothing to report`；`node --test tests/` 265/265 通过；`npm run coverage` 通过（实测约 99.4/91.3/97.5）；`bash scripts/ci.sh` 全部通过（syntax、lint、265 项测试、coverage、`herdr-app check`）；`herdr-app status` 的 `errors` 为空。
- 2026-12-18 本机 `node scripts/bench.mjs --json`（`samples: 3`）：首次重绘 7.373 ms，稳定重绘 2.380 ms [2.228–2.700]，设置卡打开 2.152 ms [2.138–2.469]，专注中 1.946 ms [1.915–2.000]，缓存每日行 0.066 ms [0.061–0.068]，重算 0.587 ms [0.574–0.600]，缓存会话索引 0 ms，重建 0.015 ms [0.015–0.024]，保存 415 KB 状态 1.735 ms [1.225–1.984]；随后一次无 `--json` 采样结果在相近区间（稳定重绘 2.393 ms，保存 1.567 ms）。数值随机器负载波动，以当次输出为准。
- 干净副本（无 `gpui-kit.d.ts`）lint、265 项测试与覆盖率全部通过；临时目录残留 0。所有测试使用临时 home 与假 fetch，不触发真实网络；未读取真实 `habitica.json` 内容（仅核对 125 字节、0600），`state.json` 只读核对任务/关联/同步字段计数与验收基线一致。

## 2.4.5 — 2026-12-18

### 架构与可维护性

- **中和规范化边界**：新增 `sync-normalize.js`（无 import，仅 `REMOTE_ID_RE`、`cleanRemoteId`、`normalizeTimezoneOffset`）；`sync-state.js`、`habitica-mapping.js`、`habitica-sync.js`、`habitica-merge.js` 统一从它导入，消除 `habitica-mapping.js` → `sync-state.js` 的反向依赖；`timer.js` 的 `normalizeSub` 也改用 `cleanRemoteId`，不再内联同一正则。
- **表单清理去重**：新增 `habitica-form.js` 的 `resetHabiticaForm(app)`，统一清空 `editingHabitica`、`habiticaFocus`、`habiticaFormError`、`confirmDisconnect` 并 blur/清空两个凭据输入框；`ui-actions.js` 的 `resetSettingsUi`、`habitica-actions.js` 的连接成功/取消编辑与 `habitica-controller.js` 的 `clear()` 共用。
- **待办子项合并分阶段**：`habitica-merge.js` 的 `mergeTodoSubs` 从约 230 行的集中五阶段拆为 `makeSubContext` 与 `syncRemovedLocalSubs`、`recreateRemotelyDeletedSubs`、`mergeCommonSubs`、`pushLocalAddedSubs`、`pullRemoteAddedSubs` 五个阶段函数加薄调度，行为不变（542 行）。
- **同步默认状态复用**：`habitica-sync.js` 改为调用 `defaultSyncState()` 构造缺失的同步状态，不再内联一份默认对象。
- **视图写状态门禁加强**：`scripts/lint-rules.mjs` 的 `viewStateWrites` 补上 `app.x++/--`、复合赋值（`??=`/`&&=`/`||=`）、`Object.assign(app...)`/`Reflect.set(app...)`、`let/var`/裸别名与非 `app` 对象（如 `application`）负向边界；`tests/lint-rules.test.mjs` 补对应夹具（测试数保持 231 项）。
- **工程化口径**：`scripts/lint.mjs` 分开统计 `*.test.mjs` 与辅助 `.mjs`，输出 `52 sources, 22 test files, 4 test helpers, 4 scripts, 8 artwork files`；`scripts/bench.mjs` 支持 `--samples=N`（默认 3，范围 1–7），每项输出中位数 `ms` 与 `min`/`max`，顶层包含 `samples`。README 不再固化易过期精确区间，改为量级加波动上限并指向当次 `--json` 输出；2.4.4 的 bench 记录改写为量级说明。

### 测试与验证

- 全仓 **231 项全部通过**（22 个 `*.test.mjs` 测试文件 + 4 个辅助 `.mjs`）；`node scripts/lint.mjs` 报告 52 个源文件、22 个测试文件、4 个辅助测试模块、4 个脚本、8 个 artwork 文件无问题；`bash scripts/ci.sh` 全部通过（syntax、lint、231 项测试、`herdr-app check` 通过）；`herdr-app status` 的 `errors` 为空。
- 2026-12-18 本机多次运行 `node scripts/bench.mjs --json`（`samples: 3`）：重绘稳定约 2–3 ms（单次 min–max 约 2.0–3.5，首次含 JIT 约 7–10 ms）、设置卡打开约 1.8–2.4 ms、计时中约 1.8–2.2 ms、缓存每日行约 0.05–0.10 ms（重算约 0.55–0.70 ms）、保存 415 KB 约 1.2–2.6 ms。采样会随机器负载波动，精确 median/min/max 以当次命令输出为准。
- 真实数据目录未改动（只读核对哈希/大小/权限与周期/任务计数未变）；用户已在真实界面按住检查开关、分段选择与文字链接的按压反馈（周期步进此前也已确认）；浅色、英文、归档展开、周期定时触发与重连换账号界面仍由 mock/单测覆盖，待真实界面确认。

## 2.4.4 — 2026-12-18

### 修复与加固

- **周期启动被拒的整周期退避**：`auto-sync.js` 的 `run()` 在 `start()` 被拒且 `reason === "periodic"` 时同时记录 `lastPeriodicTryAt`；每小时的到期检查不会在同一个周期内不断重新排队，满一个周期后才再次到期重试（自动 pass 被拒仍按 30 秒冷却并保留 pending）。README 周期说明与 `tests/auto-sync.test.mjs` 同步更新。
- **关闭设置卡清理完整**：`ui-actions.js` 抽出 `clearConfirmations(app)` 并让 `keyboard.js` 的 Esc 确认态清理共用；关闭设置卡时额外清空 `confirmDisconnect`、`editingHabitica`、`habiticaFocus`、`habiticaFormError`，blur 并清空 `habiticaUserInput` / `habiticaTokenInput`，避免下次打开残留编辑/断开确认或敏感输入。
- **`App` 契约补全**：`panel.js` 的 JSDoc typedef 补上实际使用的 `dial`（`drag/angle/lastRaw`）、`inputLang`、`lastReq`、`stringsCache`、`dailyCache`、`sessionIndex` 与 `habiticaController`，与 init/视图/动作/控制器字段一致。
- **命令通道异常隔离**：`commands.js` 的 `runCommands` 捕获 `cx.spawn` 抛错并返回 `null`、安全调用 `cx.notify?.()`；命令 handler 现在 `await` 并捕获同步/异步拒绝，单个失败命令不会终止循环。
- **视图写状态门禁加强**：`scripts/lint-rules.mjs` 的 `viewStateWrites` 覆盖 `app.ui.expanded[key] =` 等方括号路径、`delete app.x`、本地别名（`const ui = app.ui; ui.x =`）与解构别名（`const { ui } = app` / `const { ui: panelUi } = app`），同时不误报读取与其他对象的别名；`scripts/lint.mjs` 的 theme 提示补上 `panel-render.js`。
- **架构解耦**：新增 `sync-state.js` 收纳同步状态结构与清洗（`REMOTE_ID_RE`、`cleanRemoteId`、`normalizeTimezoneOffset`、快照/关联/账号记录清洗、`addIgnored`/`rememberDeleted`/`clearTaskLink`/`detachTask`、`mergeIgnored` 与 `preserveUndoSync`）；`store.js` 持久层不再依赖 `habitica-mapping.js`（`store.js` → `sync-state.js`），`habitica-mapping.js` 只保留 API 形状转换、快照与创建载荷（362→212 行）。`undo.js` 只保留通用撤销核心（无 Habitica 导入，50 行），`panel.js` 组合根注入 `preserveUndoSync` 钩子保留任务关联/墓碑语义；键盘与设置卡共用 `clearConfirmations`。
- **交互与测试打磨**：`ui.js` 的 chip 高度 22→26px；`tests/strings.test.mjs` 增加中英键集双向校验；`tests/paths.test.mjs` 实际通过 `createStore` 写入 `state.json` 并验证与 `habitica.json` 同目录；`tests/lint-rules.test.mjs`、`tests/commands.test.mjs`、`tests/auto-sync.test.mjs`、`tests/habitica-mapping.test.mjs`、`tests/undo.test.mjs`、`tests/panel-settings.test.mjs`、`tests/panel-habitica.test.mjs` 新增/加强对应用例。

### 测试与验证

- 全仓 **231 项全部通过**（22 个测试文件）：`auto-sync` 13（周期被拒整周期退避）、`commands` 3（spawn 抛错与异步 handler 拒绝）、`lint-rules` 4（方括号/delete/别名夹具）、`panel-habitica` 26（关闭设置卡取消编辑/断开确认）、`panel-settings` 13（关闭设置卡清理完整）、`habitica-mapping` 8（墓碑合并与截断）、`undo` 8（通用撤销无钩子回退与保留钩子），其余计数见 README。
- 2026-12-18 本机实测：`node --test tests/` 231/231 通过；`node scripts/lint.mjs` 报告 50 个源文件、22 个测试文件与 4 个辅助测试模块（当时合并显示为 26 个测试文件）、4 个脚本、8 个 artwork 文件无问题；`bash scripts/ci.sh` 全部通过（syntax、lint、231 项测试、`herdr-app check` 通过）；`herdr-app status` 的 `errors` 为空；bench 当时单次记录：稳定重绘约 2–4 ms（首次含 JIT 约 7–9 ms）、每日行缓存约 0.06–0.07 ms（重算约 0.6 ms，快约 8–10 倍）、保存 415 KB 约 2–3 ms（2.4.5 起改为多次采样并输出 median/min/max，精确值以当次命令为准）。
- 真实数据目录未改动（只读核对哈希/大小/权限与周期/任务计数）；归档展开、周期触发、重连换账号界面、浅色/英文界面仍由 mock/单测覆盖，待真实界面人工确认；按压反馈的实机检查见 2.4.5。

## 2.4.3 — 2026-12-18

### 架构与可维护性

- **路径唯一真相源**：`paths.js` 新增 `pathsFor(homeDir)`，`habitica-credentials.js` 不再自行拼接 `data/todo-forest`/`habitica.json` 字面量，`store.js` 与凭据存储共用同一目录布局；新增 `tests/paths.test.mjs` 断言两者解析一致。
- **同步控制器独占状态机与账号元数据**：`habitica-controller.js` 新增 `beginDisconnect/endDisconnect/waitForPass/close/resetAccountMeta`，`habitica-actions.js` 不再直接写 `sync.disconnecting` 或等待 `sync.promise`，`panel.close()` 改由控制器置关闭标志；重新连接/断开时清空 `lastSyncAt/lastError/blockedUntil/timezoneOffset/ignored` 与 `sync.lastSummary`，避免换账号后显示旧同步时间或旧 partial 提示。
- **组合根进一步收薄**：从 `panel.js` 抽出 `panel-tick.js`（心跳与 active 会话推进）、`keyboard.js`（Esc 逐层退出）、`panel-render.js`（元素树组装与主题读取）；`panel.js` 由 488 行降至 409 行（2.4.4 补全 `App` 契约后为 417 行），只做组合根接线、状态/持久化/撤销与委托；补全 `App` 契约（JSDoc typedef 覆盖视图与动作使用的主要字段/方法；2.4.4 补齐内部字段 `dial`/`inputLang`/`lastReq`/`habiticaController`/`dailyCache`/`sessionIndex`/`stringsCache`）。
- **收敛动作层模板**：`spawn-task.js` 新增 `spawnTask`，统一处理 `cx.spawn` 同步失败兜底，`data-tools.js` 与 `habitica-actions.js` 的 4 处重复 try/catch 移入共用封装；`commands.js` 对 `nextCommand()` 拒绝与 handler 抛错做隔离。
- **视图不写状态成为门禁**：`ui-actions.js` 新增 `dismissNotice` 与 `toggleArchive`，`banner-view.js` 不再直接写 `app.notice`；`scripts/lint-rules.mjs` 抽出 `IMPORT_RE`、`findImportCycles`、`viewStateWrites` 纯函数，`scripts/lint.mjs` 新增“`*-view.js` 不得给 `app.*` 赋值”规则，并允许三个文案模块；新增 `tests/lint-rules.test.mjs` 对环检测/导入扫描/写状态规则做合成夹具自测。
- **文案拆分**：`strings.js` 拆为 `strings-zh.js`、`strings-en.js` 与格式化/调度文本模块（597 行 -> 97 行；中英文表 263/250 行），远离 600 行上限；lint 的白名单改为三个文案模块。

### 修复与改进

- **自动同步退避与就绪恢复**：`start()` 被拒和 `spawn` 失败（`onPassFinished(null)`）都按 30 秒冷却退避并保留 pending（周期启动被拒的整周期退避见 2.4.4），不再每 2 秒重试；`noteLocalChange` 未就绪时不推进 baseline，`auto-sync.js` 新增 `resume()` 并在凭据就绪时由控制器调用，使离线期间的本地改动恢复就绪后自动排队；`refresh()` 取消共享的 periodic 定时器时会把 pending 改动重排为自动 pass。
- **重连/断开的同步元数据重置**：见上；补面板端到端测试（重连时旧 `lastSyncAt`/`ignored`/`timezoneOffset`/`lastSummary` 立即清空，旧 partial 提示消失）。
- **关闭设置卡清理确认与错误态**：`toggleSettings` 关闭时同时清除 `confirmRestore/confirmClear`、恢复提示与备份错误/完成态，避免下次打开残留。
- **归档可展开全部月份**：“更早记录”默认显示最近 6 个月，月份更多时提供“展开全部（N 个月）/收起更早记录”按钮（`ui.showAllArchive`），不再限制历史月份不可见。
- **触达尺寸**：`ui.js` 的 `SIZE.icon` 24→28、`smallIcon` 20→24、`step` 26→28。
- **文档纠偏**：修正 2.4.2 条目中 `panel.js` 行数/职责与 `paths.js` 统一进度；README 更新目录表、同步元数据重置字段、lint 门禁、归档展开与已知限制、验证状态。

### 测试与验证

- 新增 16 项测试（总计 **226 项全部通过**）：`tests/habitica-controller.test.mjs` 2 项（控制器状态机、元数据重置、拒绝 spawn）、`tests/paths.test.mjs` 2 项（单一布局与 store/凭据一致）、`tests/commands.test.mjs` 2 项（前缀分发、异常与关闭通道）、`tests/lint-rules.test.mjs` 3 项（环检测、导入扫描、视图写状态规则自测）、`tests/auto-sync.test.mjs` +2 项并改写 1 项（拒绝启动退避、spawn 失败 null 退避、未就绪恢复、共享 periodic 定时器的 refresh 竞态）、`tests/panel-auto-sync.test.mjs` +2 项（离线改动就绪后自动排队、拒绝 spawn 退避）、`tests/panel-habitica.test.mjs` +1 项（重连元数据重置与旧 partial 清理）、`tests/panel-settings.test.mjs` +1 项（关闭设置卡清理确认/错误）、`tests/panel-views.test.mjs` +1 项（归档展开）。
- 2026-12-18 本机实测：`node --test tests/` 226 项全过；`node scripts/lint.mjs` 报告 49 个源文件、22 个测试文件与 4 个辅助测试模块、4 个脚本、8 个 artwork 文件无问题；`bash scripts/ci.sh` 全部通过（syntax、lint、226 项测试、`herdr-app check` 通过）；`herdr-app status` 的 `errors` 为空；bench 稳定重绘约 2.6–3.9 ms（首次含 JIT 约 8.5–9.2 ms）、每日行缓存 0.068–0.070 ms（重算 0.624–0.63 ms，快约 9 倍）、保存 415 KB 约 2.2–3.0 ms。
- 真实数据目录未改动；周期步进按压反馈已由用户实机确认，其余控件按压态（含新增归档展开按钮）、周期定时触发与重连换账号界面仍待真实界面人工确认。

## 2.4.2 — 2026-12-18

### 架构重构

- **抽出周期设置领域模块**：新增 `sync-period.js`，集中 1–168 小时范围、默认 24、预设步进、`cleanPeriodHours`、`periodMsForHours` 与 `stepPeriodHours`；`store.js`、`settings.js`、`habitica-view.js`、`panel.js` 改为依赖它，`auto-sync.js` 只保留调度规则并注入 `getPeriodMs`。
- **拆分动作层与同步控制器**：`settings.js` 只保留设置动作；新增 `data-tools.js`（备份、恢复、清空历史与确认态）、`habitica-actions.js`（连接、更新凭据、断开、立即同步）、`ui-actions.js`（视图触发的 UI 状态切换）与共享 `spawn-task.js`；新增 `habitica-controller.js` 持有 `habitica`/`sync` 状态和同步 pass 状态机，`panel.js` 由 589 行降至 488 行（组合根保留状态、生命周期、撤销、缓存与渲染，Habitica 状态与同步通过 getter/委托交给控制器；2.4.3 起再抽出 tick、键盘与渲染），视图不再直接写 `app.ui`。
- **消除反向依赖与重复**：新增 `item-key.js` 切断 `inputs.js` → `item-view.js` 的依赖；新增 `paths.js` 数据目录模块并让 `store.js` 接入（`habitica-credentials.js` 的路径字面量在 2.4.3 统一；`store.js` / `habitica-credentials.js` 保留原导出）；新增 `commands.js` 与 `shared-keys.js`，`panel.js` 与 `toggle.js` 共用命令前缀分发与共享 key；`toggle.js` 改走 `press()`，获得与其他控件一致的按压态。
- **门禁与文档**：`scripts/lint.mjs` 增加 import 环检测；README 目录表、约定与已知限制同步更新。

### 修复

- **周期清洗边界**：`cleanPeriodHours` 现在对 `null`、空串/空白、布尔值、数组、对象等非数值回退默认 24（此前 `Number(null/""/false/[])=0` 会被钳到 1 小时），数值仍限制在 1–168 并取整；补齐边界测试。
- **自动同步不丢待同步改动**：`start()` 被拒时保留 pending，不再让这次改动被静默丢弃；未就绪期间的本地改动不再推进 baseline（2.4.3 起由控制器在就绪时调用 `resume()` 真正自动排队，并补上失败退避）；补充测试。
- **凭据最终 chmod 防御性失败**：临时文件替换前已是 0600，原子替换后的最后一次防御性 `chmod` 失败不再把已成功保存的凭据误报为 `io`，目标文件仍保持 0600。
- `linkButton` 去掉对内层显式文字色无效的 hover/active 颜色配置，保留按压底色与不透明度反馈；`stepButton` 去掉无效的 activeColor 配置。

### 测试与验证

- 全仓 **210 项全部通过**（加强断言：周期清洗边界、自动同步 pending 保留与未就绪改动、凭据最终 chmod、按压精确不透明度 0.55/0.65/0.7/0.8、toggle 按压态；lint 44 个源文件并检查无 import 环）。
- 2026-12-18 本机：`node scripts/lint.mjs` 无问题；`bash scripts/ci.sh` 全部通过（210 项测试、`herdr-app check` 通过）；`herdr-app status` 的 `errors` 为空；真实数据目录未改动。
- 周期设置控件与到期重检由 mock 端到端测试覆盖；周期步进按钮按压反馈已由用户实机确认，其余控件按压态与周期定时触发仍待真实界面人工确认。

## 2.4.1 — 2026-12-18

### 修复

- **可点击控件补上按压视觉反馈**：`ui.js` 的公共 `press()` 之前只挂 `hover`，按下时没有样式变化。现在统一挂 GPUI `active` 样式：按住时整体不透明度降低（默认 0.7；开关与分段选择加强到 0.55；文字链接按钮加强到 0.65 并叠加选中底色；步进按钮 0.8 并换成选中底色且保持图标文字颜色）；覆盖设置开关、模式选择、周期步进、分段选择、chip、按钮、文字链接按钮、复选框、切换开关与横幅动作等所有经由 `press()` 的控件。
- 设置卡测试与自动同步面板测试新增按压态断言（存在 `active` 回调、不透明度在 0 与 1 之间、步进按钮按下背景为选中色）；全仓 **210 项全部通过**。
- 2026-12-18 本机：`node scripts/lint.mjs` 无问题；`bash scripts/ci.sh` 全部通过（210 项测试、`herdr-app check` 通过）；`herdr-app status` 的 `errors` 为空；真实数据目录未改动。按压样式结构由 mock 校验，真实界面按住效果需人工确认（未做真实指针自动化）。

## 2.4.0 — 2026-12-18

### 新增

- **可调的周期性同步检测**：设置卡 Habitica 已连接区域新增「自动同步周期」步进控件，可在预设之间调整周期（1/2/4/6/12/24/48/72/168 小时，即 1 小时到 7 天，默认 24 小时），旁边有说明行；调整后立即保存到 `state.settings.syncPeriodHours`，并显示在「自动同步」说明行中（中英文）。
  - 状态迁移与清洗：旧状态缺少该字段时补默认 24；读取时把非法值回退到 24，并限制在 1–168 小时、取整。
  - 调度器 `auto-sync.js` 新增 `getPeriodMs` 注入：到期判断、失败后的重试间隔、限流阻塞时的延迟上限都使用当前设置周期；周期检查定时器间隔改为 `min(1 小时, 周期/4)` 自适应（4 小时及以上每 1 小时检查，1 小时周期每 15 分钟检查）；周期 pass 的定时器触发前会再次校验当前周期是否仍到期。
  - 新增 `refresh()`：在设置里改变周期时立即按新周期重排检查并重新判断是否到期；缩短周期使账号立即到期时排队一次自动同步，调长周期会取消已排队但不再到期的周期 pass。
  - 连接提示与「自动同步」说明改为按当前设置周期显示，默认仍为 24 小时。

### 测试与验证

- 新增 5 项测试：`tests/store.test.mjs` 周期设置清洗与范围限制 1 项；`tests/auto-sync.test.mjs` 3 项（周期清洗/步进与格式、配置周期下的到期判断/重试间隔/自适应检查间隔、`refresh()` 重排与取消）；`tests/panel-auto-sync.test.mjs` 1 项（设置卡步进调整周期、缩短到 1 小时立即到期并自动同步、边界与持久化）。更新文案断言与既有设置断言；全仓 **210 项全部通过**。
- 2026-12-18 本机：`node scripts/lint.mjs` 无问题；`bash scripts/ci.sh` 全部通过（210 项测试、`herdr-app check` 通过）；`herdr-app status` 的 `errors` 为空；真实数据目录未改动。
- 周期设置控件与到期重检由 mock 端到端测试覆盖；尚未在真实界面点击该步进控件或等待周期到达观察触发。

## 2.3.0 — 2026-12-18

### 新增

- **主动自动同步（本地改动 + 24 小时周期）**：新增 `auto-sync.js` 调度器并在 `panel.js` 接入。
  - 本地待办/每日任务发生同步相关改动（新增、删除、完成、标题/备注、待办子项、每日排程与完成日）后，约 2 秒去抖合并触发一次自动双向同步；只对同步字段计算指纹，关联快照、墓碑、排序、`paused`、每日任务子项、会话和设置变化不触发。
  - 两次自动 pass 启动至少间隔 30 秒（冷却期间的新改动排队），遵循 Habitica 对后台脚本的间隔规范；全部用宿主 `cx.timer.after`（不使用 `setTimeout/setInterval`）。
  - 距上次成功同步满 24 小时自动更新一次：每小时检查一次是否到期，启动时也检查一次（到期则 2 秒后执行）；定时尝试失败后 24 小时内不重复重试；限流窗口内延后；从未成功同步过（`lastSyncAt` 为 0）时等待用户操作。
  - 预算耗尽且无错误时 30 秒后自动续跑；自动 pass 出错不循环重试；关闭面板或断开时取消排队与周期定时器；手动「立即同步」会取消已排队的自动 pass。
  - 设置卡已连接区域新增「自动同步」说明，连接提示与预算提示文案更新为主动同步说法（中英文）。

### 测试与验证

- 新增 11 项测试：`tests/auto-sync.test.mjs` 7 项（同步字段指纹范围、去抖与 30 秒冷却、就绪/断开/关闭守卫、启动被拒、运行中改动与预算部分续跑、限流窗口延后、24 小时检查与每日重试上限及每小时链），`tests/panel-auto-sync.test.mjs` 4 项（本地新增待办与每日合并推送、完成与删除已关联待办触发同步与墓碑规则、启动补同步与每小时到期检查、限流延后/无凭据跳过/close 取消定时器）。更新既有文案断言；全仓 **205 项全部通过**。
- 2026-12-18 本机：`node scripts/lint.mjs` 无问题；`bash scripts/ci.sh` 全部通过（205 项测试、`herdr-app check` 通过）；`herdr-app status` 的 `errors` 为空；真实数据目录未改动。
- 自动同步定时器由 mock 宿主定时器验证；尚未在真实界面等待 2 秒或 24 小时观察触发。

## 2.2.4 — 2026-12-18

### 修复

- **同步完成 Promise 的生命周期收口**：pass 无论是成功、被取消、异常兜底还是关闭面板时结束，都会清空 `sync.promise` 并递增 `sync.finished`，不再常驻一个已完成 Promise；移除只赋值不读取的 `sync.task` 字段。断开仍在有 pass 时等待它结束再清除凭据；关闭面板保持在宿主给的约 250 ms 响应预算内，只置取消信号、不等待在途请求（任务在下一个请求前停止并跳过保存与重绘），并更正 2.2.3 更新记录中“关闭面板路径同样等待任务收尾”的误述。
- **备份/恢复失败不再静默或给出误导提示**：`backupNow` / `restoreLatest` 的 `spawn` 同步抛错时分别显示本地化的“暂时无法执行备份/恢复”（新增 `set.backupUnavailable`、`set.backupFailed`、`set.restoreUnavailable` 中英文案）；`restoreLatest` 在存储层抛错时设置 `ui.restoreError` 并提示，而不是显示“还没有备份”；`backupError` 不再拼进 `banner.saveFailed`；重新发起恢复或关闭设置卡会清除恢复错误。

### 测试与验证

- 新增 1 项设置与数据工具回归测试：`spawn` 抛错时的备份/恢复提示、存储层恢复异常不误报“还没有备份”、重新发起恢复清除错误且正常备份成功、英文界面文案；同步测试改用 `sync.finished` 计数等待 pass 结束，并断言结束后 `sync.promise` 为 null；全仓 **194 项全部通过**。README 的 bench 数字更新为 2026-12-18 本机 3 次实测范围（重绘约 2.1–2.6 ms、每日行缓存比重算快约 7–10 倍、保存 415 KB 约 2–2.5 ms）。
- 2026-12-18 本机：`node scripts/lint.mjs` 无问题；`bash scripts/ci.sh` 全部通过（194 项测试、`herdr-app check` 通过）；`herdr-app status` 的 `errors` 为空；真实数据目录未改动。

## 2.2.3 — 2026-12-18

### 修复

- **断开连接在真实运行时不会等待进行中的同步**：评分复测发现 `cx.spawn()` 在真实运行时返回 `Task { cancel(), is_done() }` 而不是 Promise，`disconnectHabitica` 里的 `await app.sync.promise`（当时存的是 `Task`）会立刻继续，导致 `disconnecting` 被提前复位、在途 pass 继续发剩余请求并在断开后回写同步元数据。现在 `startSync` 自行发布一个原生完成 Promise（`sync.promise`）并在任务结束时 resolve，`Task` 句柄另存于 `sync.task`；断开等待该完成 Promise 后才清除凭据与复位状态，`shouldStop` 仍会在下一个请求前取消 pass。关闭面板只置取消信号（不等待在途请求，见 2.2.4 的更正）。
- `backupNow` / `restoreLatest` 捕获 `spawn` 同步抛错并给出反馈/重绘，不再让异常逃出点击回调；`startSync` 失败路径复位 `running` / `task` / `taskCx` / `promise`。
- 文档修正：删除 README 已知限制里与“真实账号同步已验证成功”矛盾的陈旧条目，并把 `Task` 非 Promise 的运行时差异与断开语义写清楚。

### 测试与验证

- `tests/helpers.mjs` 的 mock `spawn` 改为返回与运行时一致的 `Task` 形状（`{ cancel, is_done }`，非 thenable），并新增 4 项测试：mock 返回 Task 形状、**请求在途时断开**（等待 pass 结束、只发 1 个请求、下一请求前取消、`lastSyncAt` 不更新、凭据在 pass 结束后才删除）、凭据 `load` 的 `exists` 兜底、`clear` 对无法识别 `unlink` 错误的 `exists` 兜底；凭据 13 项、面板连接区 24 项、全仓 **193 项全部通过**。
- 2026-12-18 本机：`node scripts/lint.mjs` 无问题；`bash scripts/ci.sh` 全部通过（193 项测试、`herdr-app check` 通过）；`herdr-app status` 的 `errors` 为空；TMPDIR 的 `tf-*` 历史残留已清理且测试后无新增；真实数据目录仍为 0700、`habitica.json` 0600，`state.json` 同步元数据（`lastSyncAt`、`lastError: null`、`timezoneOffset: -480`、5 条每日任务已关联）未变。

## 2.2.2 — 2026-12-18

### 修复

- **点击「连接」后界面一直停在「同步中…」**：点击回调的 `Context` 只在本次宿主调用内有效，`settings.connectHabitica` 在 `await saveCredentials` 之后仍把它传给 `startSync(cx)` 并调用 `cx.notify()`；`startSync` 已把 `sync.running` 置为 true，随后 `c.spawn` 因过期上下文失败，任务没有启动，界面便永远停在「同步中…」，也没有发出任何请求、没有错误记录。现在连接、断开、立即备份、恢复备份都在点击当下通过 `cx.spawn(async (taskCx) => …)` 启动，之后只用任务自己的 `AsyncContext` 通知重绘；同步任务把它的 `AsyncContext` 交给客户端做 30 秒请求超时定时器，并在结束时用任务上下文通知。`startSync` 捕获 `spawn` 失败并复位 `running` / `promise`，不会再冻结「立即同步」按钮；`connectHabitica` / `disconnectHabitica` 也捕获凭据读写的意外异常。
- 同步超时与断开路径在任务 `AsyncContext` 下运行（`sync.taskCx`），避免继续依赖初始化时保存的上下文调度定时器。

### 测试与验证

- 新增 2 项面板连接区回归测试：点击 `Context` 在 `await` 后失效时连接仍能完成一次同步；`spawn` 抛错时 `sync.running` 复位、按钮回到「立即同步」；面板连接区 22 项、全仓 **189 项全部通过**。
- 2026-12-18 本机：`node scripts/lint.mjs` 无问题；`bash scripts/ci.sh` 全部通过（189 项测试、`herdr-app check` 通过）；`herdr-app status` 的 `errors` 为空；真实运行时已成功保存凭据（`habitica.json` 0600、数据目录 0700）并显示已连接；用户在界面点「立即同步」后真实同步成功（`lastSyncAt` 写入、`lastError` 为空、`timezoneOffset: -480`、5 条每日任务已关联）。

## 2.2.1 — 2026-12-18

### 修复

- **真实 Herdr 运行时 `fs/promises` 兼容**：运行时只提供 `readFile`、两参数 `writeFile`、`readdir`、`exists`、`unlink`、`mkdir`，没有 `chmod`/`rename`/`rm`/`stat`。`habitica-credentials.js` 不再依赖这些缺失的 API：目录 0700、临时文件与最终文件 0600 以及原子替换在运行时通过 `herdr.exec` 的 `chmod`/`mv` 完成（检测到 `fs.chmod`/`fs.rename` 时在 Node 测试环境直接使用），`writeFile` 只用两参数，删除改用 `unlink`；`loadCredentials` 不再只认 `e.code === "ENOENT"`，缺失文件同时按错误消息与 `exists` 兜底判断，非目录路径仍返回 `io`。这修复了真实界面点击「连接」时报告「无法读写本机凭据文件」以及启动即显示 io 提示的问题。
- `store.js`：备份写入改用两参数 `fs.writeFile`，旧备份清理改用 `fs.unlink`（不再调用运行时没有的 `fs.rm`）。
- 抽出 `createCredentialsStore({ fsImpl, execImpl })` 便于测试模拟运行时子集；`tests/mocks/herdr.mjs` 增加 `exec` 导出并在测试 helper 中重置调用记录。

### 测试与验证

- 新增 3 项凭据测试（运行时 fs 子集下 chmod/mv 保存、加载与清理；非目录路径判 io；chmod/mv 命令失败或无法启动时返回 io 且不留下临时文件）；凭据 11 项、全仓总计 **187 项全部通过**。
- 2026-12-18 本机：`node scripts/lint.mjs` 无问题；`bash scripts/ci.sh` 全部通过（187 项测试、`herdr-app check` 通过）；`herdr-app status` 的 `errors` 为空；真实 `state.json` 未被改动（SHA-256 仍为 `8f9fab08…d52a`、仍为 915 字节，数据目录无 `habitica.json`）；TMPDIR 无 `tf-*` 残留。
- 真实 Habitica 账号连接仍待用户在插件界面重新输入凭据后验证。

## 2.2.0 — 2026-12-18

### 新增

- **Habitica 双向同步**：在设置卡里连接 Habitica 账号（User ID + API Token 由用户本人输入），待办与每日任务双向同步；同步**只由用户点击触发**（「连接」成功后一次、之后点「立即同步」），不做启动同步、轮询或本地改动触发的后台请求，也没有任何后台自动化调用；连接区显示掩码 ID、上次同步时间、本地化错误类别与已脱敏消息、限流窗口（带可再试时间）与预算耗尽提示，已连接时可点「更新凭据」原地替换凭据并「重新连接」；每个请求有 30 秒宿主定时器超时，挂起的请求不会锁死同步或断开；支持需确认的「断开连接」。
- `habitica-credentials.js`：凭据独立文件 `data/todo-forest/habitica.json`（保存时把数据目录收紧为 0700、文件 0600、每次写入用带唯一后缀的临时文件 + `rename` 原子写、清空时删除遗留的 `habitica.json.*.tmp`、格式校验、失败返回错误而不抛出）；凭据不进入 `state.json`、备份、撤销快照、shared、通知或渲染文本。
- `habitica-client.js`：Habitica API v3 客户端（tasks / checklist / score / user），不抛错、不重试、不 sleep；支持由面板注入的宿主定时器做 30 秒请求超时，覆盖 fetch 与读取 JSON 响应体（超时归类为 network 并取消定时器）；错误分类（credentials / network / auth / not-found / rate-limit / validation / server / http / protocol / api），解析限流响应头与 `Retry-After`，错误消息脱敏 token 与 User ID。
- `habitica-mapping.js` `habitica-merge.js` `habitica-import.js` `habitica-sync.js`：字段映射与快照清洗（标题 120、备注 200、空白折叠）；已关联待办/每日任务的三路合并（冲突本地胜、双方相同只收敛）；待办子项 ↔ Habitica checklist 五阶段合并；按标题配对、导入远端未完成 todo 与 daily；首次批量创建与本地已完成项计分；单次手动同步请求预算 24、429 阻塞窗口、`remaining <= 1` 主动停止；时区从 `GET /user` 取一次并保存；`sessionOutdated` 经 `getTask` 复核；单任务出错时错误消息以任务标题作前缀。
- `habitica-view.js`：设置卡里的 Habitica 连接区（未连接/读取中/损坏/读写失败/已连接/断开确认），输入框带无障碍标签，令牌输入框掩码显示。
- 同步状态：`lastError` / `blockedUntil` / `lastSyncAt` 持久化在 `state.habitica`，启动加载凭据时保留、只有重新连接成功才重置；阻塞窗口内点「立即同步」不发请求并显示可再试时间；远端删除的任务留在本地并标「仅本地」。

### 变更

- 状态文件升到 `version: 3`：读取 v2 自动升级并补齐 `state.habitica`；任务保留有效关联与 `habiticaDetached`，损坏的关联/快照被清洗；`normalizeSub` 保留合法的 checklist `hid`。
- 删除待办/每日任务或清空已完成时，对已关联任务写入远端 id 墓碑（`ignored`，上限 200），解除本地关联但不删除远端，避免导入回生。
- 首次按标题配对时只把配对上的子项放入合并基线，远端独有的 checklist 项保留并由合并导入本地，不再被删除。
- 同步的「今日」完成状态按 Habitica 时区（`localDayAt`）计算；界面仍按本机时区。profile 返回的 `timezoneOffset` 缺失或非法时不再写入 0 并固化，而是保持空值、本轮按本机时区计算，下次手动同步再读取。
- 连接失败/同步异常的兜底保留已持久化的 `blockedUntil`，不再清零。
- 首次按标题配对后的当轮合并错误也会带上任务标题前缀；连接提示与文档改为「连接成功后会立即同步一次」，凭据提示补充「保存时数据目录收紧为 0700」；已连接时可点「更新凭据」→「重新连接」原地替换凭据（打开时聚焦用户 ID，Esc 或取消清空输入并移除焦点，切换语言保留输入值与焦点）；断开等待挂起请求时立即重绘显示「正在断开…」；`syncHabitica` 接受 `shouldStop`，断开或关闭面板时正在进行的 pass 在下一个请求前取消且不更新 `lastSyncAt`；请求超时覆盖读取 JSON 响应体；同步异常的兜底保留未过期 `blockedUntil` 并清掉过期值。
- 远端 monthly 任务有多个 `daysOfMonth` 或非空 `weeksOfMonth` 时跳过排程双向写入，保留远端规则。
- 撤销与同步：撤销删除会恢复任务关联并把远端 id 从 `ignored` 移除；对仍存在的任务撤销只回滚内容，保留当前关联、快照与子项 `hid`，撤销后的值在下次手动同步按本地改动推送；撤销「恢复备份」会把恢复前快照里的墓碑合并进当前 `ignored`（去重、上限 200），避免丢失恢复前的删除记录。
- 断开连接期间阻止新的同步启动，避免「立即同步」点击与断开的清理竞态。
- 设置卡在「界面语言」与「数据」之间加入 Habitica 区域；新增 `habitica.*` 中英文案键（含动态错误/表单错误族与 `habitica.partial` / `habitica.connecting`）。
- `ui.inputRow` 支持可选的 `label` 无障碍标签，并挂在内部 `Input` 元素上。

### 测试与验证

- 新增测试：凭据 8 项、客户端 12 项、映射 8 项、同步引擎 20 项、面板连接区 20 项；2.2.0 时全仓总计 **184 项全部通过**（2.2.1 为 187 项）。
- 抽出 `tests/fake-habitica.mjs`（内存 Habitica 服务器 + 假 fetch 适配器 + 失败结果构造），同步引擎与面板测试共用；`bootPanel` 支持预置 `habitica.json`（0600）与替换 `fetch`。
- 新增回归覆盖：请求 30 秒超时（含响应体挂起）与超时后可断开、断开/关闭时在下一请求前取消进行中的 pass、异常兜底保留未过期阻塞窗口并清掉过期值、已连接原地更新凭据（聚焦/Esc/切语言保留输入与焦点）、断开中立即重绘提示、从面板真实耗尽预算并续跑的部分同步提示、首次配对合并错误标题前缀、profile 时区缺失重取、撤销恢复备份保留墓碑、并发保存凭据使用唯一临时文件与清理。
- 2026-12-18 本机：`node scripts/lint.mjs` 无问题；`bash scripts/ci.sh` 全部通过（当时 184 项测试、`herdr-app check` 通过）；`herdr-app status` 的 `errors` 为空；真实 `state.json` 未被改动（SHA-256 仍为 `8f9fab08…d52a`）。
- 尚未用真实 Habitica 账号联调（需要用户本人输入凭据）；同步协议行为对照过 Habitica 源码与官方 API Usage Guidelines，并由内存假服务器覆盖；新设置区未在真实窗口用真实账号点过，也未在实机切换浅色外观或英文。

## 2.1.0 — 2026-12-18

### 修复

- 长周期每日任务的连续天数不再被固定 500 天回看上限截断：按到期日回溯到 `startDate` 或最早记录日，覆盖每月 every=12、每年 26 次、每 99 周与更长的每月连续完成。
- 应用关闭期间结束的专注按 `active.endsAt` 记录日期与结束时间，不再算到重启当天；leave 模式重启时枯萎的树按最后一次看到的时间归因。
- 清空已完成时释放被删条目的备注/子项输入框（`forgetItem`）。
- 最新备份损坏时跳过并回退到更早的可解析备份，界面告知跳过了几份；全部不可读才提示没有备份。
- 来自更新版本的状态文件不再被静默按 v2 清洗回写：原文备份为 `future-*` 并显示提示 banner；恢复备份时也会跳过未来版本。
- leave 模式心跳写盘从每 5 秒降到最多每 15 秒（内存里的 `lastSeenAt` 仍每 5 秒刷新）。
- `derive.js` 改用 `dailySignature` 作为每日行缓存 key，删除另一套重复的 repeat key 逻辑。
- 无障碍：圆盘、纯图标按钮、勾选框、chip、分段按钮、开关、步进按钮都带 `accessibility_label`；圆盘通过 `cx.focus_handle()` 与 `track_focus` 接收键盘，点击圆盘（显示强调描边）后方向键调分钟并落盘，关闭面板时释放句柄；恢复备份时严格校验版本号与状态字段，并按「读不出来 / 更新版本」分别提示。

## 2.0.0 — 2026-12-17

### 新增

- 待办与每日任务：点标题改名、上移下移、暂停与启用、备注与子清单。
- 排程：每年周期、开始日期（步进与「今天」）。
- 设置：隐藏今日无需的任务、界面语言（中文 / English，标签栏按钮跟随）、立即备份、从最近备份恢复、清空历史与统计。
- 出错提示：保存失败 banner 与重试、状态文件损坏提示。
- 撤销：删除、清空、改名、恢复备份都有 12 秒撤销。
- 键盘：面板里有输入框持有键盘时，Esc 依次退出改名、排程编辑器、确认框。

### 变更

- `panel.js` 重写为组合根（输入框的生命周期在 `inputs.js`，圆盘的指针换算在 `dial.js`），动作与视图拆成独立模块，删除 `garden.js`。
- 文案集中到 `strings.js`（zh / en），颜色集中到 `theme.js`。
- 状态文件升到 `version: 2`：逐字段清洗，90 天以前的会话折进按月归档，写入冲突与损坏文件都先备份。
- 保存改为串行、只写最新快照。
- 每日行与按日会话索引加了缓存，重绘不再重算。
- 测试从 mock 事件测试改为 95 项：纯逻辑、存取、文案、撤销、派生缓存、面板端到端、视图结构与主题、性能预算。mock 构件对照 `gpui-kit.d.ts` 校验每个方法。
- 工程化：lint、基准、CI 脚本、README。

### 修复

- 保存的语言在加载时没有传到两个输入框的占位符：输入框只在切换语言时重建，现在采用状态时也会按状态里的语言重建。
- 有些控件没有 tooltip 文本（设置里的备份、恢复、清空，排程编辑器的「今天」「收起」，暂停徽标，banner 的关闭按钮），`ui.js` 仍把 undefined 传给 `tooltip()`，真实运行时会让整块面板报错并停在上一帧。现在只有字符串才挂 tooltip，mock 也会拒绝非字符串。

## 此前

圆盘计时（5–180 分钟）、单色植物素材、每日任务排程（重复周期、间隔、激活日、每月第 N 天）、完成 toast 一键勾掉待办。
