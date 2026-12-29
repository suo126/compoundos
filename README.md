# CompoundOS

个人学习闭环：输入之后用自己的话输出，AI 当场纠错，知识卡片自动排进复习。

## v2：输入 → 输出闭环

主导航只有 4 个：**输出**（首页）/ **复习** / **知识库** / **健身**，外加全局计时器（读书 / 单词 / 编程）。

- 输出：用自己的话写刚学的东西 → 服务端 AI 网关返回判断（对 / 漏洞）+ 一个追问 + 知识卡片 → 确认入库。AI 不可用时可直接存原话，之后在知识库里一键补 AI 整理。
- 复习：今日到期卡片（FSRS），先凭记忆作答，再对照卡片，AI 一句快评，按掌握程度打分进下一次排程。
- 知识库：搜索、按来源 / 标签筛选、卡片详情。
- 健身：记动作 + 组间休息计时。
- 旧版全部功能（英语 / 编程 / 阅读 / 周复盘等）在「设置 → 旧功能」（`/legacy`）。

数据：知识卡片复用 `daily_logs` 表（`raw_payload.source = 'v2_output'`，排程在 `raw_payload._srs`），**不需要新的数据库迁移**。新接口：`/api/output/analyze`、`/api/output/cards`、`/api/output/recall`；打分复用 `PATCH /api/reviews`。设计体系见 [`docs/DESIGN.md`](docs/DESIGN.md)。

本地演示（无 Supabase / AI 密钥，用假数据）：

```bash
NEXT_PUBLIC_COMPOUND_DEMO=1 npm run dev
# 可选 URL 参数：?demo_ai=fail 模拟 AI 不可用；?demo_empty=1 空知识库
```

> 演示开关是构建期变量，生产环境不要设置。

---

以下为 v1 说明（仍适用于 `/legacy` 与后端）。

## 技术栈

- **框架**：Next.js (App Router) + TypeScript + Tailwind CSS
- **图标**：`lucide-react`
- **数据与外部同步**：`@supabase/supabase-js`、`@notionhq/client`、`googleapis`、`zod`

## 目录结构

- `src/types/compound.ts` — 前后端共享契约（支柱枚举、`CheckoutPayload`、`SyncStatus`、全量 API 入参/出参及数据库模型）
- `src/lib/prompts.ts` — 5 套反「流畅性错觉」Gemini 中文提示词模板与统一结账协议
- `supabase/schema.sql` — Supabase PostgreSQL 建表语句、索引、触发器及默认种子数据
- `.env.example` — 环境变量配置模板

## 快速开始

```bash
cp .env.example .env.local
npm install
npm run typecheck
npm run dev
```
