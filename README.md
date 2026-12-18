# CompoundOS (V1.0 MVP)

个人主力学习与复利知识平台（英语 / 编程 / 阅读 / 健身 / 思维卡片）。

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
