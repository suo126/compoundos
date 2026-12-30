# CompoundOS v2 设计体系

> 适用范围：v2 / v2.1 主界面（`src/components/v2/*`、`src/app/v2.css`）。旧工作台（`/legacy`）保持原样，不受约束。

## 1. 定位与原则

- **模式**：Operate（工具界面）+ 纸质手账/文具排版气质。可扫读、一致、精确；品牌感体现在留白、分割线与衬线阅读节奏，不靠装饰。
- **一件事一屏**：输出首页手机首屏只保留「接着上次」3 行状态条 + 输出捕获区 + 操作按钮 + 到期复习提示条；热力图收进桌面右栏与知识库卡片页，不抢占输入焦点。
- **安静**：不用 emoji、插画、渐变字、玻璃拟态、彩色左边框、hero 大数字模板、眉标（eyebrow）。层级靠字号、字重、留白和单层 `1px solid var(--v2-line)` 分割线。
- **移动优先**：主力设备 iPhone PWA。主操作在拇指区（底部 4 栏导航、整宽主按钮、吸底「确认入库」）。触控目标 ≥ 44px；输入框字号 ≥ 16px（防 iOS 聚焦放大）；适配安全区。
- **克制的愉悦**：全站只有一个被设计的动效时刻——入库成功（圆环弹入 + 勾线描绘 + 当天热力格轻跳一次）。其余只做状态过渡。尊重 `prefers-reduced-motion`。
- **不做噱头**：没有 XP、等级、盲盒。反馈来自真实进度：连续输出天数、本周输出、本周学习时长、热力图、书架页码、路线图进度与 PR 记录。

## 2. 颜色（token 见 `src/app/v2.css`，v2.1 保持不变）

一个强调色（松针绿），其余是暖纸灰中性色。浅色/深色各一套，组件与内联 SVG（含 `MuscleAnatomySvg` 的 `palette="v2"` 分支）只用 `--v2-*` token，不写死任何色值。

| Token | 浅色 | 深色 | 用途 |
| --- | --- | --- | --- |
| `--v2-bg` | `#F7F6F2` | `#111312` | 页面底 |
| `--v2-surface` | `#FFFFFF` | `#191C1A` | 卡片、输入框、底部导航 |
| `--v2-well` | `#EFEEE8` | `#202421` | 次级填充（标签、分段控件底） |
| `--v2-line` / `-strong` | `#E3E1DA` / `#CDCAC0` | `#2A2F2C` / `#3B413D` | 分割线 / 输入框描边 |
| `--v2-ink` | `#1B1C19` | `#ECEDE8` | 正文、标题 |
| `--v2-ink-2` | `#4B4D46` | `#B8BBB3` | 次要文字 |
| `--v2-ink-3` | `#6B6D65` | `#8F938B` | 辅助说明、占位 |
| `--v2-accent` | `#1F6B4E` | `#74D2A3` | 主按钮、选中、热力图最深档 |
| `--v2-accent-soft` / `-ink` | `#E2EEE7` / `#1A5E44` | `#1C2F25` / `#86DDB2` | 正向提示（「对」、到期提醒） |
| `--v2-warn(-soft)` | `#8A4E05` / `#FAEFDD` | `#E8B163` / `#2E2416` | 漏洞、AI 不可用 |
| `--v2-danger(-soft)` | `#B3261E` / `#FBE9E7` | `#F2827A` / `#2F1A18` | 删除、错误 |

**对比度（WCAG 2.1，实测）**：ink ≥ 13:1；ink-2 ≥ 7.3:1；ink-3 ≥ 4.5:1（在 bg / surface / well 上，浅深色均满足 AA 正文）；主按钮文字 6.4:1（浅）/ 9.8:1（深）。

热力图 5 档：`--v2-heat-0…4`，从中性灰到强调色。

## 3. 字体（衬线 / 无衬线分工）与字号

- **无衬线（UI 控件与数据）**：Inter（西文/数字）+ 系统中文（苹方）。用于按钮、标签、表单非正文输入、计时读数、日期、页码、重量/次数；所有数字加 `.v2-num`（`tabular-nums`）。
- **衬线（反思阅读与写作文字）**：`--v2-font-serif: Georgia, 'Noto Serif SC', 'Songti SC', 'STSong', serif`。
  - `.v2-serif`（行高 `1.7`，字距 `0.005em`）：用于输出 textarea 正文、书摘与原话、AI 纠正与一句话核心、追问问题、复习题、周复盘正文与复盘提示词。
  - `.v2-serif-title`（行高 `1.45`，字重 `600`）：用于知识卡片标题、书名、SavedPanel 标题与周复盘 headline。
- 字号阶梯（px）：12 辅助 · 13 小标签/分组标题 · 14 次要正文 · 15–16 正文 · 17–18 卡片标题 · 20–22 区块/页面标题（手机） · 28 页面标题（桌面） · 56–64 计时读数。
- 字重：400 正文 / 500 控件 / 600 标题与数字。不使用 700+ 的粗黑。

## 4. 间距与形状

- 4/8 栅格：组内 4–12，组间 24–32，区块间 32–48。标题上方空间大于下方。
- 圆角：标签/胶囊 999；按钮 10–14；输入框与卡片 12–16；底部面板 20。
- 阴影只用于浮层（底部面板、Toast、休息条），带偏移和柔和模糊；平面元素用单层 1px 分割线组织，禁止卡片套卡片。

## 5. 组件与子分区（Segmented Sub-tabs）

- `Button`：primary（强调色实心）/ secondary（白底描边）/ ghost / danger；默认 `md` 44px · `lg` 48px（行内与子页交互按钮统一用 ≥44px）。
- `Chip`：单选胶囊，高度 `44px`（`h-11`，触控达标），选中为反色（ink 底）。用于来源、分化、预设时长、词库与书架筛选。
- 开关（`role="switch"`）与 `TimerPill`：所有开关外层按钮固定 `44×48px`（`h-11 w-12`）触控区，内层绘制 `24×40px` 视觉轨道，兼顾克制视觉与触控精度；顶栏/侧栏 `TimerPill` 高度 ≥`44px`（header `h-11`、rail `h-14`）。
- 装饰分隔符（`·` / `|`）：文本节点一律使用 `text-v2-ink-3` 并标注 `aria-hidden="true"`，禁止用 `text-v2-line-strong` 充当文字色；`bg-v2-accent-soft` 上文字与图标统一使用 `text-v2-accent-ink`。
- `Tag`：只读小标签，neutral / accent / warn。
- `Sheet`：手机底部面板、桌面居中对话框；Esc / 点遮罩关闭，锁滚动，回焦。
- **子分区（Segmented Sub-tabs）**：主导航严格保持 4 个 Tab（输出 / 复习 / 知识库 / 健身），绝不新增第五个主 Tab。知识库（卡片 / 书架 / 编程 / 英语 / 复盘）与健身（记录 / 身体与PR）使用顶部单行可横向滚动分段条（`.v2-scroll-x`，每项 `h-11`），并与 URL `?tab=...&section=...` 同步。

## 6. 核心交互机制（v2.1）

- **FSRS 默认不入队（Opt-in）**：新建 v2 输出卡片默认只归档到知识库（不写入 `_srs`），避免把随手输出塞满每日复习队列。用户在反馈预览勾选「加入复习排程」或在知识库卡片详情切换「加入/移出复习排程」后，才参与每日 FSRS 排程。旧版复利库卡片保持原有排程逻辑不变。
- **AI 快/深模式**：`/api/output/analyze` 默认走 `mode: 'fast'`（`maxTokens: 900`、`timeoutMs: 6000`），点击「让 AI 递一句」即时回应；打开「深度追问」开关或提交第二轮追问补答时自动切到 `mode: 'reasoning'`（`maxTokens: 1200`）。点击「直接存下来」零延迟归档原话。
- **相关旧卡重逢**：纯函数 `findRelatedCards` 基于共享标签（+3）与标题/正文关键词（ASCII ≥3 词 / CJK 2-gram，+1；同来源仅作 +0.5 排序加分，基础分 ≥3 才入选），在写作中（防抖 300ms）、反馈预览、入库完成与卡片详情安静浮现最多 2 条相关旧卡，点击直达。

## 7. 布局与文案

- 手机（< 1024）：顶栏（页面标题 + 计时胶囊 + 设置）→ 内容 → 底部 4 栏导航（输出 / 复习 / 知识库 / 健身）。组间休息在别的页面进行时，导航上方出现一条休息条。
- 桌面（≥ 1024）：左侧 232px 导航栏（底部是计时器和设置）；输出页两栏（主区 + 320px 进度右栏）；知识库最大宽 860px；健身记录页两栏（记录 + 吸顶休息计时）。
- 文案中文、简短、口语，按钮写动作（「让 AI 递一句」「直接存下来」「确认入库」「记一组」）。错误说清问题和下一步。

## 8. v2.2 全功能原生迁移

> 在不破坏 4-Tab 骨架与手机首屏清爽度的前提下，将 `/legacy` 剩余 10 块实用功能全部用 v2 纸质手账语言原生迁入，**明确不搬** XP / 等级 / 7 日四栏分布 / 复习盲盒动画 / 按日期回看当天记录。

### 信息架构（零新增主 Tab）
- **知识库 → 书架**（`BooksSection.tsx`）：顶部单行可横向滚动分段条切换 `书单 | 灵感箱 | 模型墙`。
  - **书单**：每本书操作行新增「目录」入口（已配目录安静显示 `N 章`），打开 `BookTocSheet` 支持批量粘贴解析、逐章增删改与读前预热提示词（复制 / 带去输出）。
  - **灵感箱**（`ReadingInboxSection.tsx`）：书摘 / 推文 / 灵感快速捕获、待整理/已整理筛选、单条/多选打包复制整理提示词、「转去输出」直达输出页。
  - **模型墙**（`MentalModelsSection.tsx`）：通过 `isQuickReadingLogCard` 过滤快速阅读日志，支持关键词搜索、阅读/思考筛选、高频标签与手风琴式展开（要点、反例与失效边界、应用场景、复习题）。
- **知识库 → 英语**（`EnglishSection.tsx`）：顶部单行可横向滚动分段条切换 `词库 | 热身 | 采矿`，顶部保留 `四级刷题 ↗`、`实验精学 /lab ↗` 与「联合练习」入口。
  - **48 词预置词包**（`StarterVocabPacksBlock.tsx`）：收进「导入单词」Sheet 与「采矿」子页，严格通过 `await import('@/components/english/starter-vocab-packs')` 按需动态加载，避免增大首页 JS bundle。
  - **多词库联合造句**（`MultiDeckBuilderSheet.tsx`）：多选词库、4/6/8 词、只看今天到期开关、换一批确定性抽词、复制提示词或带去输出。
  - **热身**（`EnglishWarmupSection.tsx`）与 **采矿**（`EnglishMiningSection.tsx`）：安静统计与到期闪卡速热身；词库筛选、单词表检索、SRS 阶段标签、分页与删除。
- **知识库 → 编程**（`CodingSection.tsx`）：顶部动作区新增「导入历史」打开 `HistoryImportSheet`，支持复制提取提示词、粘贴 JSON 自动解析预览、勾选导入（>10 条自动按每批 10 条分块串行提交）、可选点亮路线图里程碑与五通道回执。
- **知识库 → 复盘 & 输出页**（`WeeklySection.tsx` / `WeeklyCommitmentsSection.tsx` / `WeeklyCommitmentsStrip.tsx`）：复盘页顶部管理本周 If-Then 承诺（周切换、上周未完成结转、完成勾选、增删与本地降级）；输出页捕获区下方仅放置一条**默认折叠的极薄单行入口**（无承诺时自动隐藏），不占用手机首屏。
- **输出页 & 卡片详情**（`OutputView.tsx` / `CardsSection.tsx`）：捕获区工具行新增「贴 JSON 结账」（`PasteJsonCheckoutSheet.tsx`，复用 `parseCheckoutText` 与 `POST /api/checkout`，四路同步回执无 XP 弹窗）与「多轮拷问」（`AiInterrogatorSheet.tsx`，四角度切换、`localStorage` 保留历史、60 秒超时可重试、一键「落为知识卡草稿」带回输出页）。

### 数据、持久化与规范
- **复用现有 API 与存储**：零数据库迁移、零后端路由改动。BookToc 由 v2 本地 hook（`useV2BookTocStore`）持久化（与 v1 同 `localStorage` 键 `compoundos_v8_book_toc_v1` / `_meta_v1`；DEMO 仅本地零请求；非 DEMO 时读/写 `/api/learning-loop`）；承诺条在未配置或离线时自动降级到 `compoundos_weekly_commitments_local_v1`；多轮拷问历史保存在 `compoundos_v2_interrogator_v1`。
- **Token / 触控 / 弹层**：沿用 `--v2-*` 全套 token（零硬编码色值）、触控目标 ≥44px、输入框 ≥16px；全部弹层复用 `Sheet`（封装 `ModalShell`）。
- **测试覆盖**：`scripts/v2-2-features.test.mjs` 覆盖 `src/lib/v2/v22.ts` 纯函数与动态导入、无硬编码色值、无自造弹层、默认折叠等源码守卫。

## 9. v2.3 剩余 6 块 + Lab 对接

> 在保留 4-Tab 骨架、纸质克制风与手机首屏清爽度的前提下，将 `/legacy` 剩余 6 块功能与英语 CET-4 Lab 对接卡全部用 v2 语言原生迁入；此轮合法引入 XP / 等级 / 连胜 / 大满贯，但不引入 3D 大图、悬浮金标、动态岛或重动效。

### 信息架构（零新增主 Tab）
- **输出页标题行胶囊 → `MotivationSheet`**（`OutputView.tsx` / `MotivationSheet.tsx`）：标题「刚学了什么？」同一行右侧放置极简可点胶囊 `Lv.{level} · {total_xp} XP`（`h-11`），点击打开「动力与复盘」宽抽屉，内部分割线呈现等级 XP 进度、连胜与护盾、今日四栏打卡状态、7 日四栏分布与默认折叠的原子习惯四定律轻提示。
- **大满贯 / 升级纸质横幅**（`MilestoneBanner.tsx`）：位于输出页主按钮区下方、「本周承诺」上方，不挤压手机首屏输入区；大满贯或升级命中时安静展示，支持一键关闭并记录到 `localStorage` 当天不再重复。
- **7 日四栏分布与动力**（`WeeklyPillarChart.tsx` / `MotivationPanel.tsx`）：纯 CSS 绿阶堆叠柱状图（`--v2-bar-english/coding/reading/fitness`，浅深双主题均定义）、本周动力摘要与「今日最小动作建议」（调用 `pomodoro.start(pillar, 2)` 破冰），复用于「知识库 → 复盘」顶部与 `MotivationSheet`。
- **复习盲盒**（`ReviewView.tsx` / `BlindBoxSheet.tsx`）：复习页顶部与空态新增「抽一张盲盒」入口，有到期卡走评分模式（`PATCH /api/reviews`），无到期卡走知识库随机温习模式；揭晓区使用 240ms `.v2-blind-reveal` 轻过渡并在 `prefers-reduced-motion: reduce` 下关闭。
- **热力图按日期回看**（`Progress.tsx` / `DayReplaySheet.tsx`）：输出页桌面右栏（18 周）与知识库卡片页（24 周）热力图支持 `onSelectDate` 交互；点选或键盘 `Enter`/`Space` 打开「回看 YYYY-MM-DD」抽屉，展示当天记录、专注时段、XP 汇总与「去知识库看 / 补记一条」入口。
- **全局 AI 速问抽屉**（`V2App.tsx` / `AiQuickSheet.tsx`）：手机顶栏与桌面侧栏底部新增「AI 助手」入口，打开四模式抽屉（`快问` / `阅读伴读` / `编程排错` / `英语造句`），支持快/深切换、按需懒加载书架/路线图/词卡上下文、结果区纸质展示与一键「存为草稿」带回输出页。
- **英语 CET-4 Lab 对接卡**（`EnglishSection.tsx`）：位于「英语 → 词库」子页顶部快捷行下方，展示对接状态、外链直达（`#invite=` 本地 Hash 自动解锁，认证码仅存 `sessionStorage` 不上传）、导入词卡以及「去四级站刷题并回记」闭环按钮。

### 数据、交互与无障碍
- **数据流（零数据库迁移）**：`V2App` 在 auth 就绪与 `refresh()` 时统一拉取 `GET /api/dashboard` 并经 `V2Context` 下发；按日期回看复用 `GET /api/vault?date=YYYY-MM-DD&include_micro=true&limit=100`；全局 AI 速问复用 `POST /api/ai/interrogate`（向后兼容新增可选 `mode: 'fast' | 'reasoning'`，默认 `reasoning`）、`POST /api/ai/assist` 与 `GET /api/ai/status`。所有新接口均经 `src/lib/v2/client.ts` 提供 `DEMO_MODE` 端到端 mock。
- **无障碍与触控**：可交互热力图使用 WAI-ARIA `role="grid"` / `role="gridcell"` + `tabIndex={0}` + `Enter`/`Space` 触发，并在手机端以 `.v2-scroll-x` 容器保证 20×20px 可点尺寸且默认滚至最近日期；移动端捕获区工具行与 AI 模式 Chips 采用紧凑单行/换行，不裁切不隐藏；其余按钮与切换项均保持 ≥44px 触控目标与 ≥16px 输入字号；所有弹层复用 `Sheet`。
- **测试覆盖**：`scripts/v2-3-features.test.mjs` 覆盖 `src/lib/v2/v23.ts` 纯函数单测及 v2.3 全量源码守卫（文案、无障碍属性、无硬编码色值、无 `confetti`/`level_up`、单文件 ≤1200 行、复用 `Sheet` 等）。

## 10. v2.4 可爱 3D 图标、定制 SVG、触感按键与微动效

> 在守住 v2 纸质手账骨架（暖白底、深绿强调、1px 细线分区、零卡片套卡片、无悬浮金标）与手机首屏一屏露出节奏的前提下，将仓库已有的 26 张 3D `.webp` 资产、5 类 `TactileIcons` 定制 SVG、软压感触感按键、液态底栏指示胶囊与隐藏式动态胶囊原生融入 v2。

### 26 张 `.webp` 一槽一图映射表（注册表：`src/lib/v2/v24.ts`）

所有路径统一经 `V24_ASSETS` 引入，`src/components/v2/**` 内禁止手写 `/images/` 字面量；同一视图（不含 Sheet Portal）内每个资产仅渲染一次，经 `V2Media.tsx`（`AssetIcon` / `HeroBanner`）承载并在暗色主题自动降亮（`filter: brightness(0.88) saturate(0.96)`）。

| 资产键（`V24_ASSETS`） | 文件路径 | 落点视图与位置 |
| --- | --- | --- |
| `outputQuill` | `/images/v13/icon-vault-quill.webp` | 输出页 `OutputView`「刚学了什么？」标签行内左侧 22px（不增行高） |
| `outputVaultHero` | `/images/v12/hero-vault.webp` | 输出页桌面右栏 `aside.hidden.lg:block` 顶部 `HeroBanner`（手机不渲染） |
| `reviewCards` | `/images/v13/icon-eng-cards.webp` | 复习页 `ReviewView` 队列进度左侧 24px / 空态 56px（互斥） |
| `reviewDice` | `/images/v13/icon-eng-dice.webp` | 复习页「抽一张盲盒」按钮 18px + `BlindBoxSheet` 标题左侧 28px |
| `vaultSearch` | `/images/v13/icon-vault-search.webp` | 知识库 → 卡片 `CardsSection` 搜索无结果空态 44px |
| `vaultBox` | `/images/v12/icon-vault-box.webp` | 知识库 → 卡片 `CardsSection` 全空态 56px |
| `heroReading` | `/images/v12/hero-reading.webp` | 知识库 → 书架 `BooksSection` 书单子页顶部 `HeroBanner` |
| `readShelf` | `/images/v13/icon-read-shelf.webp` | 知识库 → 书架 `BooksSection` 筛选行 24px / 全空态 48px（互斥） |
| `readPrism` | `/images/v13/icon-read-prism.webp` | 知识库 → 书架 → 模型墙 `MentalModelsSection` 标题行左侧 26px |
| `readingSpark` | `/images/v12/icon-reading-spark.webp` | 知识库 → 书架 → 灵感箱 `ReadingInboxSection` 标题行左侧 26px |
| `heroCoding` | `/images/v12/hero-coding.webp` | 知识库 → 编程 `CodingSection` 顶部 `HeroBanner` |
| `codeArchive` | `/images/v13/icon-code-archive.webp` | 知识库 → 编程 `CodingSection`「导入历史」按钮左侧 18px |
| `codeBug` | `/images/v13/icon-code-bug.webp` | 知识库 → 编程 `CodingSection`「踩坑记录」标题左侧 26px（始终渲染含空态） |
| `pitfallShield` | `/images/v12/icon-pitfall-shield.webp` | 知识库 → 编程 `CodingSection` 踩坑区底部安静单行防御提示 22px |
| `heroEnglish` | `/images/v12/hero-english.webp` | 知识库 → 英语 `EnglishSection` 顶部 `HeroBanner`（三子页共用一次） |
| `labFlask` | `/images/v12/icon-lab-flask.webp` | 知识库 → 英语 `EnglishSection`「CET-4 Lab 对接」标题左侧 24px |
| `vaultChart` | `/images/v13/icon-vault-chart.webp` | 知识库 → 复盘 `WeeklySection`「7 日与动力」标题左侧 24px |
| `heroFitness` | `/images/v12/hero-fitness.webp` | 健身 `FitnessView` 分区切换下方顶部 `HeroBanner`（两分区共用一次） |
| `fitBottle` | `/images/v13/icon-fit-bottle.webp` | 健身 → 身体与PR `BodyPrSection`「今日补剂」标题左侧 24px |
| `trophyPr` | `/images/v12/icon-trophy-pr.webp` | 健身 → 身体与PR `BodyPrSection`「关键 PR」标题左侧 24px |
| `vaultSageHero` / `heroStudy` / `pillarCoding` / `pillarEnglish` / `pillarFitness` / `pillarReading` | `/images/v12/alt-hero-vault-sage.webp`、`/images/v11/*.webp` | 资产注册表全量纳管保留（6 张备用，保证 26 项唯一覆盖） |

### `TactileIcons` 五类定制 SVG 落点（只读复用）
- **`CompoundBrandGlyph`**：桌面左侧栏品牌标题左侧（28px）与手机顶栏页面标题最左侧（24px）。
- **`FlameStreakSvg`**：输出页 `MotivationPill`（「Lv.X · XXX XP」胶囊）内文字左侧（16px）；`MotivationSheet` 连胜行不再重复放置。
- **`PillarEmblemSvg`**：`OutputStrip`（「接着上次」三行左侧 28px，附 `sr-only` 文案）、`MotivationSheet`（「今日四栏」每行左侧 28px）、`WeeklyPillarChart`（图例每柱 24px）。
- **`VocabDeckEmblemSvg`**：`EnglishSection`「词库总览」列表每行左侧（36px，按 `cet4`/`coding`/`tweet`/`daily` 唯一映射）。
- **`PitfallBadgeSvg`**：`CodingSection`「踩坑记录」首条卡片左侧（或无卡片时首条伴学微笔记右侧，36px，整区至多一枚）。

### 触感 CSS Token、软压感按键与 `prefers-reduced-motion` 策略
- **Token**（`src/app/v2.css` `/* ===== v2.4 Tactile & Motion ===== */`）：`--v2-ease-spring: cubic-bezier(0.22, 1.25, 0.36, 1)`、`--v2-ease-liquid: cubic-bezier(0.34, 1.38, 0.64, 1)`、`--v2-btn-highlight`、`--v2-btn-shadow`、`--v2-btn-press-shadow`、`--v2-shadow-subtle`、`--v2-pill-bg`（浅 `#1f4b3c` / 深 `#24463a`）、`--v2-pill-ink`（浅 `#f4f7f5` / 深 `#edf6f1`，对比度 ≥ 9:1）、`--v2-pill-indicator-bg`。
- **软压感按键（`.v2-tactile-btn`）**：统一施加于 `ui.tsx` 的 `Button`/`Chip`/`IconButton`、底栏导航、桌面侧栏及知识库/健身/书架/英语子 Tab；桌面悬浮轻浮 `translateY(-1px)`，按下 `scale(0.96)` + 内阴影，零布局位移。
- **底栏液态指示胶囊（`.v2-liquid-indicator`）**：手机 `nav.v2-tabbar` 内绝对定位胶囊随活跃 Tab 索引平滑弹性滑动（`280ms var(--v2-ease-liquid)`），激活图标附 `.v2-tab-icon-bounce`，不增底栏高度。
- **克制 1px 细环流光（`.v2-focus-glow` / `.v2-shimmer`）**：基于 `--v2-accent` 半透明锥形渐变，仅输出框 `:focus-within`、「让 AI 递一句」hover / `analyzing` 思考中及「AI 助手」入口 hover 时轻亮。
- **无障碍降级**：`@media (prefers-reduced-motion: reduce)` 关闭 `.v2-tactile-btn` 位移、`.v2-liquid-indicator` 滑动、`.v2-spring-in` / `.v2-flip-spring` / `.v2-pill-enter` / `.v2-tab-icon-bounce` / `.v2-spin-slow` 动画、`.v2-bar-elastic` 与热力图 `.v2-heat-cell-interactive` 缩放，以及细环流光；`ParticleBurstLayer` 内部已自带 `shouldReduceMotion()` 零节点保护。

### 隐藏式动态胶囊（`DynamicPill.tsx`）与微动效触发点
- **状态优先级**（纯函数 `resolveDynamicPill`）：`ai`（AI 思考中）> `timer`（番茄计时 `running`/`paused`）> `rest`（组间休息 `running`/`paused` 且位于 `tab === 'fitness'`）> `sync`（手动 `refresh()` 超过 350ms，首次加载不触发）> `null`（空闲完全不渲染，零文档流高度）。
- **交互与布局**：采用 `<header>` 与 `<main>` 之间的 normal-flow 弹性折叠槽位（`.v2-dynamic-pill-pos` → `.v2-pill-collapse` `0fr→1fr` 展开，空闲 0 节点不占位，激活时顺滑推开主内容、零压盖）；`DynamicPill` 显示计时态时，手机顶栏与桌面侧栏 `TimerPill` 经 `hideClock` 降级为纯入口按钮，确保全视口仅保留一处倒计时读数；高度 ≥44px，`role="status" aria-live="polite"` 仅播报状态文案，点击胶囊通过 `aria-expanded` 内联展开快捷操作，并支持点击外部或按 `Escape` 收起（归还焦点至主按钮）。
- **页面弹簧进入（`.v2-spring-in`）**：主 Tab、`LibraryView` 五分区、`FitnessView` 两分区、`BooksSection` 与 `EnglishSection` 各自三子页切入均执行 240ms 8px 轻弹进入。
- **微粒反馈（`ParticleBurstLayer` + `triggerParticleBurst`）**：5 处轻量触发——输出入库成功圆环（8 颗 mint）、盲盒「揭晓答案」（8 颗 celebration）、编程里程碑完成（8 颗 mint）、健身补剂打卡开启（7 颗 mint）、大满贯横幅首次出现（8 颗 celebration）。
- **卡片层叠与翻牌弹簧（`.v2-card-stack` / `.v2-flip-spring`）**：`ReviewView` 答案卡与 `BlindBoxSheet` 卡面下方提供两层轻纸边（`+8px` 底部留白不遮挡按钮），揭晓采用 320ms 3D 翻牌弹簧；进度条统一 `.v2-bar-elastic`，可交互热力格悬停/点击 `.v2-heat-cell-interactive` 微弹 `scale(1.12)`。

### 375×812 / 390×844 输出页首屏 Fold 收紧
- 在不缩字号、不改 `textarea rows={3}`、所有可点按钮保持 ≥44px 的前提下，轻量收紧手机顶栏 `h-14→h-[52px]`、`OutputStrip` 外边距 `mb-5→mb-4` 与行高 `min-h-[48px] py-1.5→min-h-[44px] py-0.5`、捕获区各段间距（`mt-2.5→mt-2`、`mt-3→mt-2`、`mt-4→mt-2.5`），修复基线在 375×812 下「今日待复习」被底栏截断 25px 的问题，使 390×844 与 375×812 均满足 `dueBottom ≤ tabbarTop − 8` 与 `saveBottom ≤ tabbarTop − 8`。
- **测试覆盖**：`scripts/v2-4-tactile.test.mjs` 覆盖 26 项 `.webp` 资产磁盘一致性、`resolveDynamicPill` / `formatPillClock` 纯函数单测及全量源码/样式/色值/红线守卫。
