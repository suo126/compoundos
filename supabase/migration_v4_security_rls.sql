-- ============================================================================
-- CompoundOS V4 — 全表 RLS 安全加固与查询索引升级（严格幂等，不破坏现有数据）
-- 执行方式：在 Supabase SQL Editor 中完整运行一次（可安全重复执行）
-- 说明：
--   1. 为全部 11 张业务核心表启用 Row Level Security (RLS)，撤销 anon/authenticated
--      角色对 public 表的直接读写权限，仅允许服务端 service_role 访问。
--   2. 补充 daily_logs 支柱时间联合索引、raw_payload GIN 索引与本地 SRS 到期日表达式索引，
--      消除全表扫描与 PostgREST 1000 行截断隐患。
-- ============================================================================

-- ============================================================================
-- 1. 全量核心表启用 RLS 并收紧 PostgREST 权限
-- ============================================================================
DO $$
DECLARE
  tbl TEXT;
  core_tables TEXT[] := ARRAY[
    'focus_sessions',
    'daily_logs',
    'vocab_queue',
    'app_settings',
    'user_stats',
    'vocab_cards',
    'coding_milestones',
    'books',
    'reading_inbox',
    'workout_logs',
    'fitness_daily',
    'push_subscriptions'
  ];
BEGIN
  FOREACH tbl IN ARRAY core_tables LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', tbl);
      EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', tbl);
    END IF;
  END LOOP;
END $$;

-- ============================================================================
-- 2. 复利档案库与本地 SRS 高频查询索引
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_daily_logs_pillar_created_at
  ON public.daily_logs (pillar, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_daily_logs_raw_payload_gin
  ON public.daily_logs USING GIN (raw_payload jsonb_path_ops);

CREATE INDEX IF NOT EXISTS idx_daily_logs_srs_next_review
  ON public.daily_logs (((raw_payload -> '_srs' ->> 'next_review_date')))
  WHERE raw_payload ? '_srs';

CREATE INDEX IF NOT EXISTS idx_daily_logs_notion_url
  ON public.daily_logs (notion_url)
  WHERE notion_url IS NOT NULL;

-- ============================================================================
-- 3. 刷新 PostgREST Schema Cache
-- ============================================================================
NOTIFY pgrst, 'reload schema';
