-- ============================================================================
-- CompoundOS V2.0 — Supabase PostgreSQL 增量迁移脚本（严格幂等，不破坏 V1 数据）
-- 执行方式：在 Supabase SQL Editor 中运行一次（可安全重复执行）
-- 依赖前提：建议先执行 V1.0 supabase/schema.sql；本脚本亦自包含扩展与触发器函数声明
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 通用 updated_at 自动维护触发器函数（与 V1 保持一致，幂等声明）
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 1. vocab_cards — 英语多词库 SRS 记忆卡片表
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.vocab_cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  deck TEXT NOT NULL DEFAULT 'daily' CHECK (deck IN ('cet4', 'coding', 'tweet', 'daily')),
  word TEXT NOT NULL CHECK (char_length(trim(word)) > 0),
  phonetic TEXT,
  meaning TEXT,
  example TEXT,
  stage INTEGER NOT NULL DEFAULT 0 CHECK (stage >= 0),
  next_review_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 幂等补齐列（兼容早期手工建表场景）
ALTER TABLE public.vocab_cards ADD COLUMN IF NOT EXISTS deck TEXT NOT NULL DEFAULT 'daily';
ALTER TABLE public.vocab_cards ADD COLUMN IF NOT EXISTS word TEXT;
ALTER TABLE public.vocab_cards ADD COLUMN IF NOT EXISTS phonetic TEXT;
ALTER TABLE public.vocab_cards ADD COLUMN IF NOT EXISTS meaning TEXT;
ALTER TABLE public.vocab_cards ADD COLUMN IF NOT EXISTS example TEXT;
ALTER TABLE public.vocab_cards ADD COLUMN IF NOT EXISTS stage INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.vocab_cards ADD COLUMN IF NOT EXISTS next_review_date DATE NOT NULL DEFAULT CURRENT_DATE;
ALTER TABLE public.vocab_cards ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

COMMENT ON TABLE public.vocab_cards IS 'V2.0 英语多词库卡片表（cet4 / coding / tweet / daily），支持间隔重复复习与多词库联合出题';

CREATE INDEX IF NOT EXISTS idx_vocab_cards_deck_next_review
  ON public.vocab_cards (deck, next_review_date);

CREATE INDEX IF NOT EXISTS idx_vocab_cards_next_review_date
  ON public.vocab_cards (next_review_date ASC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_vocab_cards_deck_word_lower
  ON public.vocab_cards (deck, (lower(trim(word))));

-- ============================================================================
-- 2. coding_milestones — 编程实战进阶路线图表
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.coding_milestones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sort_order INTEGER NOT NULL DEFAULT 0,
  phase TEXT NOT NULL,
  title TEXT NOT NULL CHECK (char_length(trim(title)) > 0),
  description TEXT,
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done')),
  completed_at TIMESTAMPTZ,
  key_takeaway TEXT,
  notion_url TEXT
);

ALTER TABLE public.coding_milestones ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.coding_milestones ADD COLUMN IF NOT EXISTS phase TEXT;
ALTER TABLE public.coding_milestones ADD COLUMN IF NOT EXISTS title TEXT;
ALTER TABLE public.coding_milestones ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE public.coding_milestones ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'todo';
ALTER TABLE public.coding_milestones ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
ALTER TABLE public.coding_milestones ADD COLUMN IF NOT EXISTS key_takeaway TEXT;
ALTER TABLE public.coding_milestones ADD COLUMN IF NOT EXISTS notion_url TEXT;

COMMENT ON TABLE public.coding_milestones IS 'V2.0 编程进阶实战路线图里程碑表，支持勾选完成与沉淀关键复盘';

CREATE INDEX IF NOT EXISTS idx_coding_milestones_sort_order
  ON public.coding_milestones (sort_order ASC);

CREATE INDEX IF NOT EXISTS idx_coding_milestones_status_sort
  ON public.coding_milestones (status, sort_order ASC);

-- 默认预置 10 条可编辑的实战进阶里程碑种子数据（仅当表为空时插入）
INSERT INTO public.coding_milestones (sort_order, phase, title, description, status)
SELECT
  seed.sort_order,
  seed.phase,
  seed.title,
  seed.description,
  'todo'
FROM (
  VALUES
    (1, 'Phase 1 · 工程地基', 'TypeScript 严格类型与 Zod 边界校验', '消除 any 隐式穿透，用泛型、判别联合与运行时 Schema 守住 API 输入输出边界。'),
    (2, 'Phase 1 · 工程地基', 'Git 工作流与原子化提交规范', '掌握交互式变基、冲突排查与清晰 Commit 粒度，让每次迭代可回滚、可审阅。'),
    (3, 'Phase 2 · 全栈核心', 'Next.js App Router 服务端与客户端边界', '分清 Server Component、Client Component 与 Route Handler 职责，避免水合错误与过度渲染。'),
    (4, 'Phase 2 · 全栈核心', 'PostgreSQL 关系建模、索引与幂等迁移', '掌握联合索引、外键约束、事务隔离与零停机增量 Migration 编写。'),
    (5, 'Phase 2 · 全栈核心', '高可用 API 鉴权、限流与错误处理设计', '实现安全 Cookie/Token 校验、统一错误码契约与优雅降级策略。'),
    (6, 'Phase 3 · 并发与可靠性', '异步并发编排与多写容错（Promise.allSettled）', '在多外部系统双写场景下隔离单点故障，结合超时控制与幂等重试保障主流程。'),
    (7, 'Phase 3 · 并发与可靠性', '性能 Profiling 与 N+1 查询排查实战', '定位慢 SQL、瀑布流请求与前端重渲染瓶颈，用数据驱动而非盲猜优化。'),
    (8, 'Phase 3 · 并发与可靠性', '自动化测试金字塔与核心链路回归保护', '针对解析器、状态结算与关键 API 编写高价值单测与集成测试。'),
    (9, 'Phase 4 · AI 工程与架构', 'LLM 结构化输出、Prompt 契约与容错解析', '设计强约束 JSON 输出协议、流式交互与异常恢复，让 AI 输出稳定接入业务系统。'),
    (10, 'Phase 4 · AI 工程与架构', '独立交付生产级个人产品与可观测性闭环', '完成线上部署、日志告警、备份恢复与持续迭代，形成完整的系统设计肌肉记忆。')
) AS seed(sort_order, phase, title, description)
WHERE NOT EXISTS (SELECT 1 FROM public.coding_milestones LIMIT 1);

-- ============================================================================
-- 3. books — 阅读书架与进度追踪表
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.books (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL CHECK (char_length(trim(title)) > 0),
  author TEXT,
  category TEXT,
  total_pages INTEGER NOT NULL DEFAULT 100 CHECK (total_pages > 0),
  current_page INTEGER NOT NULL DEFAULT 0 CHECK (current_page >= 0),
  status TEXT NOT NULL DEFAULT 'reading' CHECK (status IN ('reading', 'finished', 'wishlist')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.books ADD COLUMN IF NOT EXISTS title TEXT;
ALTER TABLE public.books ADD COLUMN IF NOT EXISTS author TEXT;
ALTER TABLE public.books ADD COLUMN IF NOT EXISTS category TEXT;
ALTER TABLE public.books ADD COLUMN IF NOT EXISTS total_pages INTEGER NOT NULL DEFAULT 100;
ALTER TABLE public.books ADD COLUMN IF NOT EXISTS current_page INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.books ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'reading';
ALTER TABLE public.books ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE public.books ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

COMMENT ON TABLE public.books IS 'V2.0 个人阅读书架，追踪在读/已读/想读书籍与页码进度';

CREATE INDEX IF NOT EXISTS idx_books_status_updated_at
  ON public.books (status, updated_at DESC);

DROP TRIGGER IF EXISTS trg_books_updated_at ON public.books;
CREATE TRIGGER trg_books_updated_at
  BEFORE UPDATE ON public.books
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 4. reading_inbox — 阅读/推文/灵感闪记箱表
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.reading_inbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type TEXT NOT NULL DEFAULT 'idea' CHECK (source_type IN ('book', 'tweet', 'idea')),
  source_title TEXT,
  content TEXT NOT NULL CHECK (char_length(trim(content)) > 0),
  processed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.reading_inbox ADD COLUMN IF NOT EXISTS source_type TEXT NOT NULL DEFAULT 'idea';
ALTER TABLE public.reading_inbox ADD COLUMN IF NOT EXISTS source_title TEXT;
ALTER TABLE public.reading_inbox ADD COLUMN IF NOT EXISTS content TEXT;
ALTER TABLE public.reading_inbox ADD COLUMN IF NOT EXISTS processed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.reading_inbox ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

COMMENT ON TABLE public.reading_inbox IS 'V2.0 阅读金句、推文摘录与碎片灵感闪记箱，支持批量打包送入 Gemini 深度拷问';

CREATE INDEX IF NOT EXISTS idx_reading_inbox_processed_created_at
  ON public.reading_inbox (processed, created_at DESC);

-- ============================================================================
-- 5. workout_logs — 健身训练与 PR 突破记录表
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.workout_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  log_date DATE NOT NULL DEFAULT CURRENT_DATE,
  split_type TEXT NOT NULL DEFAULT 'full' CHECK (split_type IN ('chest', 'back', 'legs', 'shoulders_arms', 'push', 'pull', 'full')),
  exercise_name TEXT NOT NULL CHECK (char_length(trim(exercise_name)) > 0),
  weight_kg NUMERIC NOT NULL DEFAULT 0 CHECK (weight_kg >= 0),
  reps INTEGER NOT NULL DEFAULT 0 CHECK (reps >= 0),
  sets INTEGER NOT NULL DEFAULT 1 CHECK (sets >= 1),
  is_pr BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.workout_logs ADD COLUMN IF NOT EXISTS log_date DATE NOT NULL DEFAULT CURRENT_DATE;
ALTER TABLE public.workout_logs ADD COLUMN IF NOT EXISTS split_type TEXT NOT NULL DEFAULT 'full';
ALTER TABLE public.workout_logs ADD COLUMN IF NOT EXISTS exercise_name TEXT;
ALTER TABLE public.workout_logs ADD COLUMN IF NOT EXISTS weight_kg NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE public.workout_logs ADD COLUMN IF NOT EXISTS reps INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.workout_logs ADD COLUMN IF NOT EXISTS sets INTEGER NOT NULL DEFAULT 1;
ALTER TABLE public.workout_logs ADD COLUMN IF NOT EXISTS is_pr BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.workout_logs ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE public.workout_logs ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

COMMENT ON TABLE public.workout_logs IS 'V2.0 力量训练分化动作、重量组次与个人 PR 突破记录表';

CREATE INDEX IF NOT EXISTS idx_workout_logs_log_date_created_at
  ON public.workout_logs (log_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_workout_logs_exercise_weight
  ON public.workout_logs ((lower(trim(exercise_name))), weight_kg DESC, reps DESC);

-- ============================================================================
-- 6. fitness_daily — 每日体重与补剂（蛋白粉/肌酸）状态表
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.fitness_daily (
  log_date DATE PRIMARY KEY,
  bodyweight_kg NUMERIC,
  protein_taken BOOLEAN NOT NULL DEFAULT FALSE,
  creatine_taken BOOLEAN NOT NULL DEFAULT FALSE,
  split_type TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.fitness_daily ADD COLUMN IF NOT EXISTS bodyweight_kg NUMERIC;
ALTER TABLE public.fitness_daily ADD COLUMN IF NOT EXISTS protein_taken BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.fitness_daily ADD COLUMN IF NOT EXISTS creatine_taken BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.fitness_daily ADD COLUMN IF NOT EXISTS split_type TEXT;
ALTER TABLE public.fitness_daily ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

COMMENT ON TABLE public.fitness_daily IS 'V2.0 每日体重、蛋白粉/肌酸补剂打卡与当日训练分化状态表';

DROP TRIGGER IF EXISTS trg_fitness_daily_updated_at ON public.fitness_daily;
CREATE TRIGGER trg_fitness_daily_updated_at
  BEFORE UPDATE ON public.fitness_daily
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();
