# CompoundOS v2 版本台账

CompoundOS v2 主界面版本台账；每次合并进 `main` 即自动部署，日期为 Asia/Singapore。

| 版本 | 日期 | PR | 合并 SHA | 分支 | 规模 | 主要变化 |
| --- | --- | --- | --- | --- | --- | --- |
| v2.0 | 2026-12-29 | PR #13 | `56d0e42` | `feat/v2-output-loop` | — | 新 v2 主界面「输出闭环」：输出 → AI 纠错 → 知识卡片 → FSRS 复习 |
| v2.1 | 2026-12-30 | PR #14 | `d5896e5` | `feat/v2.1-restore-features-editorial` | — | 恢复旧版高频功能，确立纸质手账编辑排版 |
| v2.2 | 2026-12-30 | PR #15 | `fa366a0` | `feat/v2.2-full-feature-migration` | — | 完整功能迁移（书架 / 编程 / 英语 / 周复盘 / 盲盒等） |
| v2.3 | 2026-12-30 | PR #16 | `08a044d` | `feat/v2.3-remaining-legacy-features` | — | legacy 剩余功能迁移补齐 |
| v2.4 | 2026-12-30 | PR #17 | `4c72b03` | `feat/v2.4-tactile-svgs-motion` | 250 单测 | 专属触感 SVG 与动效精雕；Worker gzip 1823.73 KiB |
| v2.5 | 2026-12-31 | PR #18 | `7ec13251` | `feat/a1-cache-drafts-resilience` | 26 文件 +2736 / −749 | 信任底线止血：`/` 与 `/legacy` 动态 HTML 去 `s-maxage=31536000`（`force-dynamic`）；全链路离线草稿（主输出 / 多轮拷问 / share_target 抢存）+ 温和恢复提示；全站提交防连点锁；断网与 AI 超时静默兜底胶囊 |
| v2.6 | 2026-12-31 | PR #19 | `569307eb` | `feat/a2-card-echo-quiet-bridge` | 29 文件 +2607 / −196 | 知识卡片「关联回声」+ 双向手动锁定（零迁移：`app_settings.card_links_v1`，无向边 `a < b`）；计时结束改静音上下文胶囊；健身「记一组」弱网乐观队列；API 5xx 零依赖结构化 `console.error` 日志 |
| v2.7 | 2026-12-31 | PR #20 | `2a0f18b5` | `feat/a3-visual-polish-and-calm-review` | 13 文件 +862 / −83 | 实拍修复 3 处移动端视觉瑕疵（`.v2-ui` 字体栈、紧凑相对日期等）；关联回声边界加固；复习 8 张减压轮次（`calm-review.ts`） |
| v2.8 | 2026-12-31 | PR #21 | `195a6a83` | `feat/a4-sheets-audit-and-linked-web` | 9 文件 +491 / −43 | 知识库「已连」知识网入口（`card-linked.ts`）；无 footer 弹窗底部安全区；跨页预填不丢草稿（`mergePresetWithDraft`）；英语采矿「造句」桥；卡片详情并发保护 |
| v2.9 | 2026-12-31 | PR #22 | `61e07e75` | `feat/a5-workflow-polish-and-sw-audit` | 13 文件 +886 / −63 | `sw.js` 缓存安全（`/legacy` shell 隔离、`/_next/data` 排除、4.5s 导航超时、缓存名 v15）；连卡返回栈（`card-nav.ts`）；复习快捷键 Space / 1–3；输出 `Cmd/Ctrl+Enter` 提交；加载失败重试态；桌面 44px「全部」；286 单测；Worker gzip 1840.44 KiB |
| v2.10 | 2026-12-31 | PR #23 | `3312042b` | `feat/a6-quick-jump-and-pwa-audit` | 12 文件 +1066 / −8 | 全站快寻面板 `Cmd/Ctrl+K`（`quick-jump.ts`，零 API / 零 DB：搜卡片标题·标签·摘要 + 直达 4 栏 / 知识库 5 子页 / AI 助手·计时·盲盒·设置，`↑↓/Enter/Esc`）；桌面侧栏低调「快寻 ⌘K」入口（手机顶栏零新增）；PWA / robots 审计修复（`metadata.robots` noindex+nofollow 与 `X-Robots-Tag`）；输出框超 4000 字不静默截断（保留原文 + 计数上限 + 温和提示）；版本台账 |
| v2.11 | 2027-01-01 | PR #24 | `f6ea5c69` | `feat/v2.11-ssr-xrobots-and-polish` | 17 文件 +267 / −14 | SSR 响应头补齐 `X-Robots-Tag: noindex, nofollow`（`next.config.ts` 真实配置单测）；回填 v2.10 合并 SHA（`3312042b`）；4 项体验与稳健性精修（非卡片导航与 `popstate` 清理残留 `focusCardId`；⌘K `QuickJumpSheet` 移除 `autoFocus` 恢复关闭回焦；多轮拷问落稿去重、`persist('ai')` 4000 字上限裁切与清空请求防误报超时；`Cmd/Ctrl+Enter` 与 `DynamicPill` Esc 的 IME/弹窗守卫及移动端 44px 触控目标补齐） |
| v2.12 | 2027-01-01 | PR #25 | 待合并 | `feat/v2.12-markdown-export-nightly-mood-freepractice` | 26 文件 +3774 / −38 | 知识库 Markdown 导出（单 `.md` / 复制 / 零依赖 Store-Only `.zip` 含 Obsidian `[[wikilink]]` 与 `LOG.md` 今日夜结，动态懒加载不入 SSR Worker）；今日 8 行夜结（默认折叠卡片 + ⌘K 入口 + `review-log.ts` 正式复习计数）；零内疚今日状态色块（4 纸质色点本地轻记不改产出/XP）；碎片时间「自由抽练」（本地随机抽卡与队尾复练，零 FSRS/后端副作用）；回填 v2.11 合并 SHA（`f6ea5c69`）；303 单测；Worker gzip 1852.18 KiB |
| v2.13 | 2027-01-01 | PR #26 | 待合并 | `feat/v2.13-warm-craft-redesign` | 60 文件 +1802 / −1010 | 「奶油手账 + 黑橘高对比 + 黏土图标」全站视觉重设计：重铸 `v2.css` 双主题暖奶油/焙焦黑/陶土橘/森林绿设计令牌（全核心色对 WCAG AA ≥ 4.5:1）与 `THEME_COLORS`/`manifest.json`；引入 6 枚轻量黏土图标（`clay.ts` + `ClayIcon.tsx`，总计 13.4 KB）接入悬浮毛玻璃底栏、手机/桌面顶栏及各栏目；首页重塑为单张象牙白软阴影主输入卡（内置单行 4 列状态色块、黑/奶油双药丸 CTA、默认折叠「更多」工具区）+ 去框发丝线「接着上次」列表；统一复习、知识库、健身与全部弹窗的去框套框/软阴影/陶土橘与森林绿点缀；验收手修：健身步进器输入 44×44px 与长数值字号不裁切；309 单测；Worker gzip 1854.08 KiB |
