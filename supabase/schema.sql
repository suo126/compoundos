-- ============================================================================
-- CompoundOS V1.0 MVP — Supabase PostgreSQL Schema
-- 执行方式：在 Supabase SQL Editor 中完整运行一次（幂等安全）
-- ============================================================================

-- 启用 UUID 生成扩展（Supabase 默认开启，此处显式声明确保幂等）
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 通用 updated_at 自动维护触发器函数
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
-- 1. focus_sessions — 番茄钟专注记录表
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.focus_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pillar TEXT NOT NULL CHECK (pillar IN ('english', 'coding', 'reading', 'thinking', 'fitness')),
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0 AND duration_minutes <= 600),
  xp_earned INTEGER NOT NULL DEFAULT 0 CHECK (xp_earned >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.focus_sessions IS '番茄钟与专注时长记录，驱动每日支柱进度与 90 天热力图';

CREATE INDEX IF NOT EXISTS idx_focus_sessions_created_at
  ON public.focus_sessions (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_focus_sessions_pillar_created_at
  ON public.focus_sessions (pillar, created_at DESC);

-- ============================================================================
-- 2. daily_logs — 每日战利品与结账流水表
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.daily_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  log_date DATE NOT NULL DEFAULT CURRENT_DATE,
  pillar TEXT NOT NULL CHECK (pillar IN ('english', 'coding', 'reading', 'thinking', 'fitness')),
  title TEXT NOT NULL CHECK (char_length(trim(title)) > 0),
  loot_summary TEXT NOT NULL CHECK (char_length(trim(loot_summary)) > 0),
  xp_earned INTEGER NOT NULL DEFAULT 0 CHECK (xp_earned >= 0),
  notion_url TEXT,
  doc_ref TEXT,
  raw_payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.daily_logs IS 'Gemini 结账与极速打卡生成的每日战利品小票及原始 JSON 归档';

CREATE INDEX IF NOT EXISTS idx_daily_logs_log_date_created_at
  ON public.daily_logs (log_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_daily_logs_pillar_log_date
  ON public.daily_logs (pillar, log_date DESC);

CREATE INDEX IF NOT EXISTS idx_daily_logs_created_at
  ON public.daily_logs (created_at DESC);

-- ============================================================================
-- 3. vocab_queue — 预留生词队列（支持注入英语纠偏提示词）
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.vocab_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  word TEXT NOT NULL CHECK (char_length(trim(word)) > 0),
  note TEXT,
  practiced BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.vocab_queue IS '待练英语生词与地道表达队列，供英语 1 小时提示词动态注入';

CREATE INDEX IF NOT EXISTS idx_vocab_queue_practiced_created_at
  ON public.vocab_queue (practiced, created_at ASC);

-- 按去空格小写词形去重，防止重复导入同一生词
CREATE UNIQUE INDEX IF NOT EXISTS uq_vocab_queue_word_normalized
  ON public.vocab_queue ((lower(trim(word))));

-- ============================================================================
-- 4. app_settings — 应用键值配置表
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.app_settings IS '系统键值配置（英语网站 URL、每日四大支柱目标时长 JSON 等）';

DROP TRIGGER IF EXISTS trg_app_settings_updated_at ON public.app_settings;
CREATE TRIGGER trg_app_settings_updated_at
  BEFORE UPDATE ON public.app_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 默认预置配置（幂等写入）
INSERT INTO public.app_settings (key, value)
VALUES
  ('english_site_url', 'https://www.economist.com'),
  ('daily_targets_json', '{"english":60,"coding":60,"reading":60,"fitness":60}')
ON CONFLICT (key) DO NOTHING;

-- ============================================================================
-- 5. user_stats — 单行用户激励状态表（XP / 连胜 / 护盾）
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.user_stats (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  total_xp INTEGER NOT NULL DEFAULT 0 CHECK (total_xp >= 0),
  current_streak INTEGER NOT NULL DEFAULT 0 CHECK (current_streak >= 0),
  best_streak INTEGER NOT NULL DEFAULT 0 CHECK (best_streak >= 0),
  shield_remaining INTEGER NOT NULL DEFAULT 1 CHECK (shield_remaining >= 0),
  last_perfect_date DATE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.user_stats IS '单行全局用户激励状态（id 恒为 1），记录总 XP、连胜天数与护盾余额';

DROP TRIGGER IF EXISTS trg_user_stats_updated_at ON public.user_stats;
CREATE TRIGGER trg_user_stats_updated_at
  BEFORE UPDATE ON public.user_stats
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 初始化唯一用户状态行（幂等写入）
INSERT INTO public.user_stats (
  id,
  total_xp,
  current_streak,
  best_streak,
  shield_remaining,
  last_perfect_date
)
VALUES (1, 0, 0, 0, 1, NULL)
ON CONFLICT (id) DO NOTHING;
