# CompoundOS「去 AI 味精修」Round 1 设计审计报告

- **基线版本**：`origin/main @ 17bdeb4`（分支 `feat/ui-deslop-polish`）
- **审计范围**：6 个主视图（`today` / `english` / `coding` / `reading` / `fitness` / `vault`）+ 公共组件（`globals.css`、`AppShell`、`DesktopSidebar`、`MobileChrome`、`DynamicIsland`、`PageHeroBanner`、`PillarMetricStrip`、`PastelBentoGrid`、`SegmentedTabs`、`MoreMenu`、`SubViewQuickDock`、`TodayVisuals`、`RestTimerCard`、`LiftPRLogger` 等）
- **审计基准**：6 条「去 AI 味」规范（间距标尺 / 同心圆角 / 对齐基准轨 / 主卡减法与克制用色 / 人类语义标签 / 字体与静谧容器）+ 桌面一屏收口（1440×900 & 1280×800 双主题 `scrollHeight ≤ innerHeight`）+ 手机 375×812 空闲胶囊零遮挡。

---

## 一、基线量化快照（`17bdeb4` 实测）

### 1. 各主视图首屏高度实测（本地生产构建 `next start`，未配云端空态）

| 视图 | 1440×900 浅色 | 1440×900 深色 | 1280×800 浅色 | 1280×800 深色 | 375×812 浅色 | 溢出判定 |
|---|---:|---:|---:|---:|---:|---|
| `today` | 900 (main 745) | 900 (main 753) | 800 (main 741) | 800 (main 749) | 1433 | 桌面达标；手机空闲胶囊遮挡阅读/健身卡 |
| `english` | 900 (main 807) | 900 (main 813) | 800 (main 699) | 800 (main 705) | 1206 | 桌面达标；工程味 warning 占 28px |
| `coding` | 900 (main 877) | 900 (main 883) | 800 (main 783) | 800 (main 789) | 1290 | **P0 边缘极紧**（余量仅 11–17px，字体微差异即破 800/900） |
| `reading` | 900 (main 825) | 900 (main 829) | 800 (main 717) | 800 (main 721) | 1233 | 桌面达标；长工程 warning 暴露 `.env.local` |
| `fitness` | **937 (+37)** | **943 (+43)** | **845 (+45)** | **851 (+51)** | 1380 | **P0 全部超一屏**；表盘数字撑破红环 |
| `vault` | 900 (main 878) | 900 (main 880) | 800 (main 748) | 800 (main 750) | 1050 | 桌面达标；空态文案暴露 Supabase |

### 2. 代码静态扫描统计

- **杂数任意间距（TSX/CSS）**：`AppShell.tsx`（`lg:pl-[244px]` / `lg:pl-[276px]`）、`DesktopSidebar.tsx`（`w-[244px]` / `py-[4.5px]` / `py-[2px]`）、`VaultCardModal.tsx`（`py-[1px]` / `mt-[7px]`）、`SettingsTargetsSection.tsx`（`gap-[2px]` / `p-[1px]`）、`MotivationPanel.tsx`（`gap-[5px]` / `gap-[2px]` / `p-[1px]`）、`globals.css`（`--mobile-tabbar-height: 102px` / `+ 10px` / `0.375rem` / `0.875rem`）。
- **圆角碎片化**：全站存在 **20 种不同任意像素圆角**（`3 / 4 / 5 / 6 / 7 / 9 / 10 / 11 / 12 / 13 / 14 / 15 / 16 / 18 / 20 / 22 / 24 / 28px`），其中 `rounded-[10px]` 23 处、`rounded-[11px]` 13 处、`rounded-[22px]` 10 处、`V12IconThumb` 单组件混用 5 种圆角。
- **工程味文案**：5 个内页 Hero 下方直接透出 `Supabase 环境变量尚未配置…`、`请在 .env.local 填写 SUPABASE_URL 与 SUPABASE_SERVICE_ROLE_KEY`；`ReviewBlindBox`、`VaultTab`、`WeeklyReviewView`、`BookshelfSection`、`DesktopSidebar` 亦直接出现 `Supabase` / `服务端环境变量`；`MuscleAnatomySvg` 出现全大写英文 `FRONT` / `BACK`；`InAppAiInterrogator` 使用 `uppercase`。
- **`tabular-nums` 遗漏**：`MotivationPanel`（5 处）、`WeeklyReviewView`（1 处）、`VaultCardModal`（3 处）、`ReadingTab`（1 处）、`FitnessTab`（2 处）、`LiftPRLogger`（2 处）、`EnglishMiningView`（1 处）、`WeeklyCommitmentsBar`（1 处）存在数值 `font-mono` 未加 `tabular-nums`。

---

## 二、逐项问题审计表

| 页面 / 组件 | 维度 | 问题 | 现状 | 改法 | 优先级 |
|---|---|---|---|---|---|
| `RestTimerCard.tsx` | 1. 间距留白 | 组间休息 180s 表盘文字撑破红环且贴边 | 紧凑模式表盘 `90px`（SVG `82px`，红环内径仅 ~55px），`03:00` 用 `text-[26px]` 横向冲出红环，`推 180s` 距底环仅 ~3px | 扩大紧凑表盘至 `104px`/`112px`、优化圆环半径 `r=74, strokeWidth=6.5`，主数字收至 `text-[18px] wide:text-[20px]`、副字 `text-[9.5px]`，确保文字四周距红环 ≥8px | **P0** |
| `DynamicIsland.tsx` + `globals.css` | 1/6. 手机零遮挡 | 375×812 非健身页空闲「专注就绪」胶囊浮于内容正中 | `124×30px` 居中固定在 `bottom: 110px`（`y=672..702`），直接覆盖今日页阅读/健身 Bento 卡文字与数据 | 改为**底栏上缘右肩挂耳式微把手**（`<lg` 空闲态贴靠浮动底栏上缘 `bottom: 69px`，高 `22px`、宽 `76px`，与中央 `+` 按钮齐平，**0px 额外垂直遮挡**）；运行/完成态仍完整三态变形上浮；保留 `data-testid="v13-dynamic-island"`、`data-dark-surface="true"`、`aria-label="打开专注番茄钟"`、`suppressIdle` 及桌面空闲居中胶囊不变 | **P0** |
| `FitnessTab.tsx` + `LiftPRLogger.tsx` + `MuscleAnatomySvg.tsx` | 高度收口 / 4/6 | 1440×900（937/943px）与 1280×800（845/851px）超一屏；框套框且重复展示 `1RM` | `PageHeroBanner` wide 占 114px + warning 28px；`MuscleAnatomySvg` 占 124px；`首次记录` 独立描边框重复显示下方已有的 `1RM`；Bento 含多余 `本栏还有` 眉标 | 收紧 `PageHeroBanner` compact 高度、精简 `MuscleAnatomySvg` 紧凑态高度、将 `首次记录` 改为细分隔线页脚、压缩冗余垂直缝隙与框套框，使双主题在 1440×900 ≤ 900px 且 1280×800 ≤ 800px | **P0** |
| `CodingTab.tsx` + `CodingCompanionCard.tsx` | 高度收口 / 5/6 | 1280×800 余量极窄（783–789px，不同字体环境易超 800px/900px）；重复标题与内部代号 | Tab「伴学开工」与卡片标题「伴学开工」逐字重复；徽章暴露 `L1→L3`；AI 预览按钮独占一行占 28px | 卡片主标题改为「今日伴学台」、徽章改为「启发式引导 · 禁喂整段代码」；将「预览提示词」收进顶部提示行右侧，净省 ~28px，确保双主题稳收一屏 | **P0** |
| `PageHeroBanner.tsx` + 5 内页 Tab | 4. 主卡减法 | Hero 塞入 3–4 组同权重数字且 `0/60m` 重复出现两次 | `summary` 写 `今日专注 0/60m · 待复习 0 词 · 词库总数 0`，右侧进度条又写 `0/60m`，且下方 40px 处 `PillarMetricStrip` 已完整展示四环 | 按「一卡一主角」重构 Hero：突出 1 个主指标（如 `0/60m` 或 `0 组`），其余状态收敛进右上/同行淡色胶囊与细进度条，删除 `0/60m` 二次重复与同权重数字堆砌 | **P0** |
| `PageHeroBanner.tsx` + `humanize-ui-copy.ts` + `VaultTab` / `ReviewBlindBox` / `WeeklyReviewView` / `BookshelfSection` | 5. 语义标签 | 界面直接暴露 `Supabase`、`.env.local`、`SUPABASE_URL`、`SUPABASE_SERVICE_ROLE_KEY` | API 未配置时返回的开发者提示原文渲染在 Hero 下方及空态卡中 | 新增纯前端 `humanizeServiceWarning()` 映射层（不改 API 逻辑），统一转为人类可读状态（如「云端词库暂未连接 · 当前展示本地演示数据」）；清理 6 主视图静态文案中的 `Supabase` 字样 | **P0** |
| `PastelBentoGrid.tsx` + `PageHeroBanner.tsx` + `PillarMetricStrip.tsx` + `TodayVisuals.tsx` + `SegmentedTabs.tsx` + `MoreMenu.tsx` + `SubViewQuickDock.tsx` | 2. 同心圆角 | 全站 20 种杂数圆角、嵌套不满足 `inner = max(0, outer - padding)` | Hero `22px`、Bento `18/20px`、缩略图 `12/13/14/15/16px`、`SegmentedTabs` 内项 `9px`、按钮 `10/11px`、Badge `6/7px`、`MoreMenu` `p-1.5 + rounded-lg` | 建立统一 Radius Token（Hero `24px` / 大卡 `20px` / 子卡与弹窗容器 `16px` / 缩略图与控件 `12px` / 次级标签与细分按钮 `8px` / 胶囊 `full`）；按公式校核全部嵌套层 | **P0** |
| `DesktopSidebar.tsx` + `AppShell.tsx` | 1/3/6. 间距与对齐轨 | 侧栏宽 `244px`、存在 `py-[4.5px]`/`py-[2px]`/`rounded-[5px]`；4 组条目左缘错位（14/18/20/22px）；6 个带描边小方格造成框套框 | Logo/CTA/导航/当前进行中各自采用不同 `px`；「我↔AI↔知识库」与「Notion/Sheets/Docs」叠 6 个 `border-hairline` 小框 | 侧栏收敛至 `w-[240px]`（8px 基准）并同步 `AppShell`/`DynamicIsland`；统一外 `px-3` + 内 `px-2` 锁定单条 `20px` 图标左轨；次级列表补齐竖向层级引导线；6 个统计/通道胶囊去灰描边改柔底 Tonal Surface | **P1** |
| `TodayHeroCard` (`TodayVisuals.tsx`) + `TodayTab.tsx` | 4/6. 主卡减法与静谧容器 | 顶栏 4 个带框胶囊抢戏；4 张支柱卡在粉彩底上仍叠硬描边与带框徽章 | `Lv.1` / `0 天` / `护盾 1` / `周复盘` 全部加 `border`；支柱卡状态胶囊 `border` 过重 | `TodayHeroCard` 仅保留 `Lv.1` 主胶囊与「周复盘」轻按钮，连胜与护盾降噪为无框半透明元数据；4 张支柱卡去重边框、状态徽章改无框柔底，底栏操作区用极浅细线分层 | **P1** |
| `LiftPRLogger.tsx` + `PastelBentoGrid.tsx` + `SubViewQuickDock.tsx` + `PillarCueStrip.tsx` | 4/6. 去框套框与克制用色 | 多处 `border` + `shadow` 同用，或 `tactile-well` 内再叠硬框；健身记录卡 5 色齐飞 | 肌群/动作胶囊浅色下也画 `border-b-[2.5px]`；Bento 卡与内徽章双重描边；`SubViewQuickDock` 芯片在凹槽内再加 `border + shadow` | 全面转向 Tonal Surface（柔底 + 微阴影/内高光，去多余灰描边）；浅色下移除次级筛选胶囊的粗底边与彩色外框，仅主 CTA 与激活项保留语义色点睛 | **P1** |
| `MuscleAnatomySvg.tsx` + `InAppAiInterrogator.tsx` | 5/6. 语义与大小写 | 解剖图使用全大写英文 `FRONT` / `BACK`；对话角色标签用 `uppercase` | 全大写生硬标签 + 旧版 V10 霓虹红渐变 `#ff6b6b -> #d2333e` | 改为自然中文 `正面` / `背面`，渐变收敛至 Sage Warm 陶土/琥珀色系；移除 `InAppAiInterrogator` 的 `uppercase tracking-wider` | **P1** |
| `ReadingTab.tsx` + `VaultTab.tsx` | 5. 文案去重 | 阅读 Hero「2 分钟接续」与下方卡片徽章「今日 2 分钟接续」紧邻重复；复利库未连接时 Hero 徽章仍写「今日已清空」 | 相邻模块标题/徽章复读 | 阅读卡徽章去重改为「当前在读」；复利库未连接云端时 Hero 徽章改为「本地演示」以诚实表达状态 | **P1** |
| `VaultCardModal.tsx` + `MotivationPanel.tsx` + `SettingsTargetsSection.tsx` + `globals.css` | 1/2/3. 杂数清零与等宽数字 | `py-[1px]`/`mt-[7px]`/`gap-[5px]`/`gap-[2px]`/`p-[1px]`/`102px` 等杂数，及多处数值缺 `tabular-nums` | 遗留临时像素补丁；热力图/周复盘/详情卡等数字无 `tabular-nums` | 全量收敛至 4/8px 步进与标准圆角 Token，补齐全部数值的 `tabular-nums` | **P2** |

---

## 三、Round 1 统一设计 Token 规范

### 1. 间距标尺（4px / 8px Base Unit）
- 基准档位：`4px (1)` / `8px (2)` / `12px (3)` / `16px (4)` / `20px (5)` / `24px (6)` / `32px (8)` / `40px (10)` / `48px (12)`。
- 亲密性：组内 `4–12px`，卡片内部留白 `≥12px`（紧凑卡片横向 `≥12px`、纵向 `≥8–12px`），大区块之间 `12–16px`（宽屏 `16–20px`）。
- 侧栏宽度：`240px`（收起 `64px`），全部为 `8px` 整数倍。

### 2. 圆角与同心公式（`inner = max(0, outer - padding)`）
| 层级 | Token / 类名 | 圆角值 | 内边距 | 子元素同心圆角 |
|---|---|---:|---:|---:|
| 主 Hero 横幅 / 弹窗外壳 | `--radius-hero` (`rounded-[24px]`) | `24px` | `12px` | `12px`（CTA 按钮） / `full`（胶囊徽章） |
| 主功能卡 / 指标条 / Bento 卡 | `--radius-card` (`rounded-[20px]`) | `20px` | `8px` / `12px` | `12px`（激活项 / 3D 缩略图 / 内凹槽） |
| 次级容器 / 分段轨道 / 弹出菜单 | `--radius-sub` (`rounded-[16px]` / `rounded-2xl`) | `16px` | `4px` / `8px` | `12px` / `8px`（滑块 / 菜单项 / 快跳芯片） |
| 标准按钮 / 输入框 / 3D 缩略图 | `--radius-control` (`rounded-[12px]` / `rounded-xl`) | `12px` | `4px` | `8px`（内嵌小徽章 / 步进键） |
| 紧凑标签 / 微芯片 / 小图标底 | `--radius-chip` (`rounded-[8px]` / `rounded-lg`) | `8px` | — | — |
| 状态胶囊 / 指示点 / 桌面空闲岛 | `rounded-full` | `9999px` | — | — |

### 3. 移动端空闲「专注就绪」胶囊方案（挂耳式微把手）
- **形态**：`< 1024px` 且 `morphState === 'idle'` 时，胶囊停靠于浮动底栏上缘右肩（`inset-x-3 mx-auto max-w-md justify-end pr-7`，`bottom: calc(env(safe-area-inset-bottom, 0px) + 70px)`），尺寸 `76×20px`，`rounded-t-lg rounded-b-none`（`8px` 上圆角），无下边框，与底栏深炭色浑然一体。
- **几何优势**：顶端实测 `y = 722px`（底缘 `y = 742px` 紧贴底栏上缘），严格低于中央悬浮 `+` 按钮顶端（`y = 721px`），水平距 `+` 按钮光晕 ≥36px，对滚动中的卡片内容实现 **0px 额外纵向遮挡**。
- **不变量保持**：`active` / `completed` 仍以 `data-island-expanded="true"` 上浮居中展开三态变形；桌面 `lg+` 仍保持居中 `128×28px` 胶囊；`data-testid="v13-dynamic-island"`、`data-dark-surface="true"`、`aria-label="打开专注番茄钟"`、`suppressIdle` 全部不变。

---

## 四、Round 1 精修后实测验收（Playwright 真实渲染 + 质量门禁）

### 1. 桌面端六主视图高度对比（`scrollHeight` / `main` 内容高度）
| 视图 | 1440×900 浅色（前 → 后） | 1440×900 深色（前 → 后） | 1280×800 浅色（前 → 后） | 1280×800 深色（前 → 后） | 溢出判定 |
|---|---|---|---|---|---|
| 今日 `today` | 900 (745) → **900 (800)** | 900 (753) → **900 (808)** | 800 (741) → **800 (782)** | 800 (749) → **800 (790)** | 全零溢出 |
| 英语 `english` | 900 (807) → **900 (787)** | 900 (813) → **900 (793)** | 800 (699) → **800 (723)** | 800 (705) → **800 (731)** | 全零溢出 |
| 编程 `coding` | 900 (877) → **900 (851)** | 900 (883) → **900 (857)** | 800 (783) → **800 (787)** | 800 (789) → **800 (795)** | 全零溢出 |
| 阅读 `reading` | 900 (825) → **900 (777)** | 900 (829) → **900 (781)** | 800 (717) → **800 (711)** | 800 (721) → **800 (717)** | 全零溢出 |
| **健身 `fitness`** | **937 (+37)** → **900 (873)** | **943 (+43)** → **900 (879)** | **845 (+45)** → **800 (788)** | **851 (+51)** → **800 (794)** | **全收进一屏** |
| 复利库 `vault` | 900 (878) → **900 (853)** | 900 (880) → **900 (855)** | 800 (748) → **800 (767)** | 800 (750) → **800 (773)** | 全零溢出 |

### 2. 自动化扫描与门禁结果
- 静态扫描：`src/` 非 4/8px 杂数间距 **0 处**、`globals.css` 非 4/8px 间距/圆角 **0 处**、`uppercase` TSX **0 处**、主视图 DOM 内部工程词（`Supabase` / `SUPABASE_URL` / `.env.local` / `FRONT` / `BACK`）**0 处**。
- `npx tsc --noEmit`：0 错误通过。
- `npx eslint src scripts workers`：0 错误 0 警告通过。
- `npm test`：**189 / 189** 全部通过（0 失败，0 跳过）。
- `npm run build` & `npm run build:cf`：成功；Cloudflare Worker 打包体积 `7784.23 KiB` / **gzip `1661.43 KiB`**（远低于 `3072 KiB` 上限）。
