-- ============================================================================
-- CompoundOS V6 — 安全限流持久化、原子幂等结账/番茄钟 RPC、备份自毁修复与索引加固
-- 执行方式：在 Supabase SQL Editor 中完整运行一次（严格幂等，可安全重复执行）
-- 依赖前提：需先执行 schema.sql、migration_v2.sql、migration_v4_security_rls.sql、migration_v5_atomic_and_v8.sql
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================================
-- 1. 修复 set_updated_at() 缺少固定 search_path 的安全隐患
-- ============================================================================
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 2. 跨 Workers isolate 持久化 PIN 限流表（仅 service_role 可读写）
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.auth_rate_limits (
  ip_hash TEXT PRIMARY KEY,
  attempts JSONB NOT NULL DEFAULT '[]'::JSONB,
  blocked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_auth_rate_limits_updated_at ON public.auth_rate_limits;
CREATE TRIGGER trg_auth_rate_limits_updated_at
  BEFORE UPDATE ON public.auth_rate_limits
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.auth_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.auth_rate_limits FROM anon, authenticated;
GRANT ALL ON TABLE public.auth_rate_limits TO service_role;

-- ============================================================================
-- 3. 打卡与番茄钟数据库级幂等唯一约束（彻底消除 SELECT-then-INSERT 竞态）
-- ============================================================================
ALTER TABLE public.daily_logs
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_daily_logs_idempotency_key
  ON public.daily_logs (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_daily_logs_notion_url
  ON public.daily_logs (notion_url)
  WHERE notion_url IS NOT NULL;

ALTER TABLE public.focus_sessions
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_focus_sessions_idempotency_key
  ON public.focus_sessions (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- ============================================================================
-- 4. 健身双补剂奖励字段迁入 fitness_daily（停止每天往 app_settings 涨一行导致 200 天备份自毁）
-- ============================================================================
ALTER TABLE public.fitness_daily
  ADD COLUMN IF NOT EXISTS supplement_bonus_awarded BOOLEAN NOT NULL DEFAULT FALSE;

-- 将历史 app_settings 中的 fitness_dual_supp_bonus:YYYY-MM-DD 回填至 fitness_daily
UPDATE public.fitness_daily AS f
SET supplement_bonus_awarded = TRUE
FROM public.app_settings AS s
WHERE s.key = ('fitness_dual_supp_bonus:' || to_char(f.log_date, 'YYYY-MM-DD'))
  AND f.supplement_bonus_awarded = FALSE;

-- ============================================================================
-- 5. 补齐遗漏索引：vocab_cards(deck, lower(trim(word))) 唯一索引 & sync_outbox 外键索引
-- ============================================================================
-- 先清理潜在历史重复词卡（保留最新一条），确保建唯一索引不报错
DELETE FROM public.vocab_cards a
USING public.vocab_cards b
WHERE a.id <> b.id
  AND a.deck = b.deck
  AND lower(trim(a.word)) = lower(trim(b.word))
  AND (
    a.created_at < b.created_at
    OR (a.created_at = b.created_at AND a.ctid < b.ctid)
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_vocab_cards_deck_word_normalized
  ON public.vocab_cards (deck, lower(trim(word)));

CREATE INDEX IF NOT EXISTS idx_sync_outbox_daily_log_id
  ON public.sync_outbox (daily_log_id);

-- ============================================================================
-- 6. 加固现有 RPC：未来日期拦截 & 数组校验
-- ============================================================================
CREATE OR REPLACE FUNCTION public.apply_xp_and_grand_slam_atomic(
  p_target_date DATE,
  p_base_xp INTEGER,
  p_all_completed BOOLEAN,
  p_grand_slam_bonus INTEGER DEFAULT 50
)
RETURNS TABLE (
  id INTEGER,
  total_xp INTEGER,
  current_streak INTEGER,
  best_streak INTEGER,
  shield_remaining INTEGER,
  last_perfect_date DATE,
  updated_at TIMESTAMPTZ,
  grand_slam_triggered BOOLEAN,
  shield_consumed BOOLEAN,
  total_xp_awarded INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.user_stats;
  v_awarded INTEGER := GREATEST(0, COALESCE(p_base_xp, 0));
  v_grand_slam BOOLEAN := FALSE;
  v_shield_consumed BOOLEAN := FALSE;
  v_next_streak INTEGER;
  v_next_best INTEGER;
  v_next_shield INTEGER;
  v_next_perfect DATE;
  v_gap INTEGER;
BEGIN
  IF p_target_date IS NULL OR p_target_date > (CURRENT_DATE + 1) THEN
    RAISE EXCEPTION 'p_target_date cannot be in the future: %', p_target_date;
  END IF;

  INSERT INTO public.user_stats (id, total_xp, current_streak, best_streak, shield_remaining, last_perfect_date)
  VALUES (1, 0, 0, 0, 1, NULL)
  ON CONFLICT (id) DO NOTHING;

  SELECT * INTO v_row
  FROM public.user_stats
  WHERE public.user_stats.id = 1
  FOR UPDATE;

  v_next_streak := v_row.current_streak;
  v_next_best := v_row.best_streak;
  v_next_shield := v_row.shield_remaining;
  v_next_perfect := v_row.last_perfect_date;

  IF p_all_completed AND (v_row.last_perfect_date IS NULL OR p_target_date > v_row.last_perfect_date) THEN
    v_grand_slam := TRUE;
    v_awarded := v_awarded + GREATEST(0, COALESCE(p_grand_slam_bonus, 50));

    IF v_row.last_perfect_date IS NULL THEN
      v_next_streak := 1;
    ELSE
      v_gap := (p_target_date - v_row.last_perfect_date);
      IF v_gap = 1 THEN
        v_next_streak := v_row.current_streak + 1;
      ELSIF v_gap = 2 AND v_row.shield_remaining >= 1 THEN
        v_shield_consumed := TRUE;
        v_next_shield := v_row.shield_remaining - 1;
        v_next_streak := v_row.current_streak + 1;
      ELSE
        v_next_streak := 1;
      END IF;
    END IF;

    v_next_best := GREATEST(v_row.best_streak, v_next_streak);
    v_next_perfect := p_target_date;
  END IF;

  UPDATE public.user_stats AS u
  SET total_xp = u.total_xp + v_awarded,
      current_streak = v_next_streak,
      best_streak = v_next_best,
      shield_remaining = v_next_shield,
      last_perfect_date = v_next_perfect,
      updated_at = NOW()
  WHERE u.id = 1
  RETURNING * INTO v_row;

  RETURN QUERY SELECT
    v_row.id,
    v_row.total_xp,
    v_row.current_streak,
    v_row.best_streak,
    v_row.shield_remaining,
    v_row.last_perfect_date,
    v_row.updated_at,
    v_grand_slam,
    v_shield_consumed,
    v_awarded;
END;
$$;

CREATE OR REPLACE FUNCTION public.reorder_coding_milestones_atomic(p_items JSONB)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated INTEGER := 0;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'p_items must be a JSON array';
  END IF;

  WITH deduped AS (
    SELECT DISTINCT ON ((elem->>'id')::UUID)
      (elem->>'id')::UUID AS id,
      (elem->>'sort_order')::INTEGER AS sort_order
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
    WHERE elem ? 'id'
      AND elem ? 'sort_order'
      AND NULLIF(elem->>'id', '') IS NOT NULL
      AND NULLIF(elem->>'sort_order', '') IS NOT NULL
    ORDER BY (elem->>'id')::UUID, ord DESC
  )
  UPDATE public.coding_milestones AS m
  SET sort_order = d.sort_order
  FROM deduped AS d
  WHERE m.id = d.id;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

-- ============================================================================
-- 7. 单事务原子结账 RPC（daily_logs + 可选 focus_sessions + user_stats XP/全满贯）
--    消除并发双写与半失败孤儿行毒化
-- ============================================================================
CREATE OR REPLACE FUNCTION public.checkout_log_and_xp_atomic(
  p_idempotency_key TEXT,
  p_log_date DATE,
  p_pillar TEXT,
  p_title TEXT,
  p_loot_summary TEXT,
  p_base_xp INTEGER,
  p_raw_payload JSONB,
  p_created_at TIMESTAMPTZ,
  p_duration_minutes INTEGER DEFAULT NULL,
  p_session_created_at TIMESTAMPTZ DEFAULT NULL,
  p_all_completed BOOLEAN DEFAULT FALSE,
  p_grand_slam_bonus INTEGER DEFAULT 50
)
RETURNS TABLE (
  is_duplicate BOOLEAN,
  log_id UUID,
  log_date DATE,
  pillar TEXT,
  title TEXT,
  loot_summary TEXT,
  xp_earned INTEGER,
  notion_url TEXT,
  doc_ref TEXT,
  raw_payload JSONB,
  created_at TIMESTAMPTZ,
  total_xp INTEGER,
  current_streak INTEGER,
  best_streak INTEGER,
  shield_remaining INTEGER,
  last_perfect_date DATE,
  stats_updated_at TIMESTAMPTZ,
  grand_slam_triggered BOOLEAN,
  total_xp_awarded INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_log public.daily_logs;
  v_stats RECORD;
  v_clean_key TEXT := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  v_base_xp INTEGER := GREATEST(0, COALESCE(p_base_xp, 0));
BEGIN
  IF p_log_date IS NULL OR p_log_date > (CURRENT_DATE + 1) THEN
    RAISE EXCEPTION 'p_log_date cannot be in the future: %', p_log_date;
  END IF;

  INSERT INTO public.daily_logs (
    log_date, pillar, title, loot_summary, xp_earned,
    notion_url, doc_ref, raw_payload, created_at, idempotency_key
  )
  VALUES (
    p_log_date, p_pillar, p_title, p_loot_summary, v_base_xp,
    NULL, NULL, p_raw_payload, COALESCE(p_created_at, NOW()), v_clean_key
  )
  ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
  RETURNING * INTO v_log;

  IF v_log.id IS NULL AND v_clean_key IS NOT NULL THEN
    -- 幂等命中：直接返回已有记录与当前用户状态，不重复加分
    SELECT * INTO v_log
    FROM public.daily_logs
    WHERE public.daily_logs.idempotency_key = v_clean_key
    LIMIT 1;

    INSERT INTO public.user_stats (id, total_xp, current_streak, best_streak, shield_remaining, last_perfect_date)
    VALUES (1, 0, 0, 0, 1, NULL)
    ON CONFLICT (id) DO NOTHING;

    SELECT * INTO v_stats FROM public.user_stats WHERE public.user_stats.id = 1;

    RETURN QUERY SELECT
      TRUE,
      v_log.id,
      v_log.log_date,
      v_log.pillar,
      v_log.title,
      v_log.loot_summary,
      v_log.xp_earned,
      v_log.notion_url,
      v_log.doc_ref,
      v_log.raw_payload,
      v_log.created_at,
      v_stats.total_xp,
      v_stats.current_streak,
      v_stats.best_streak,
      v_stats.shield_remaining,
      v_stats.last_perfect_date,
      v_stats.updated_at,
      FALSE,
      0;
    RETURN;
  END IF;

  IF p_duration_minutes IS NOT NULL AND p_duration_minutes > 0 THEN
    INSERT INTO public.focus_sessions (pillar, duration_minutes, xp_earned, created_at)
    VALUES (p_pillar, p_duration_minutes, 0, COALESCE(p_session_created_at, p_created_at, NOW()));
  END IF;

  SELECT * INTO v_stats
  FROM public.apply_xp_and_grand_slam_atomic(
    p_log_date,
    v_base_xp,
    COALESCE(p_all_completed, FALSE),
    COALESCE(p_grand_slam_bonus, 50)
  );

  IF v_stats.total_xp_awarded <> v_log.xp_earned THEN
    UPDATE public.daily_logs
    SET xp_earned = v_stats.total_xp_awarded
    WHERE public.daily_logs.id = v_log.id
    RETURNING * INTO v_log;
  END IF;

  RETURN QUERY SELECT
    FALSE,
    v_log.id,
    v_log.log_date,
    v_log.pillar,
    v_log.title,
    v_log.loot_summary,
    v_log.xp_earned,
    v_log.notion_url,
    v_log.doc_ref,
    v_log.raw_payload,
    v_log.created_at,
    v_stats.total_xp,
    v_stats.current_streak,
    v_stats.best_streak,
    v_stats.shield_remaining,
    v_stats.last_perfect_date,
    v_stats.updated_at,
    v_stats.grand_slam_triggered,
    v_stats.total_xp_awarded;
END;
$$;

-- ============================================================================
-- 8. 单事务原子番茄钟结算 RPC（focus_sessions + user_stats XP/全满贯）
-- ============================================================================
CREATE OR REPLACE FUNCTION public.pomodoro_session_and_xp_atomic(
  p_idempotency_key TEXT,
  p_session_date DATE,
  p_pillar TEXT,
  p_duration_minutes INTEGER,
  p_base_xp INTEGER,
  p_created_at TIMESTAMPTZ,
  p_all_completed BOOLEAN DEFAULT FALSE,
  p_grand_slam_bonus INTEGER DEFAULT 50
)
RETURNS TABLE (
  is_duplicate BOOLEAN,
  session_id UUID,
  pillar TEXT,
  duration_minutes INTEGER,
  xp_earned INTEGER,
  created_at TIMESTAMPTZ,
  total_xp INTEGER,
  current_streak INTEGER,
  best_streak INTEGER,
  shield_remaining INTEGER,
  last_perfect_date DATE,
  stats_updated_at TIMESTAMPTZ,
  grand_slam_triggered BOOLEAN,
  total_xp_awarded INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session public.focus_sessions;
  v_stats RECORD;
  v_clean_key TEXT := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  v_base_xp INTEGER := GREATEST(0, COALESCE(p_base_xp, 0));
BEGIN
  IF p_session_date IS NULL OR p_session_date > (CURRENT_DATE + 1) THEN
    RAISE EXCEPTION 'p_session_date cannot be in the future: %', p_session_date;
  END IF;

  INSERT INTO public.focus_sessions (pillar, duration_minutes, xp_earned, created_at, idempotency_key)
  VALUES (p_pillar, p_duration_minutes, v_base_xp, COALESCE(p_created_at, NOW()), v_clean_key)
  ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
  RETURNING * INTO v_session;

  IF v_session.id IS NULL AND v_clean_key IS NOT NULL THEN
    SELECT * INTO v_session
    FROM public.focus_sessions
    WHERE public.focus_sessions.idempotency_key = v_clean_key
    LIMIT 1;

    INSERT INTO public.user_stats (id, total_xp, current_streak, best_streak, shield_remaining, last_perfect_date)
    VALUES (1, 0, 0, 0, 1, NULL)
    ON CONFLICT (id) DO NOTHING;

    SELECT * INTO v_stats FROM public.user_stats WHERE public.user_stats.id = 1;

    RETURN QUERY SELECT
      TRUE,
      v_session.id,
      v_session.pillar,
      v_session.duration_minutes,
      v_session.xp_earned,
      v_session.created_at,
      v_stats.total_xp,
      v_stats.current_streak,
      v_stats.best_streak,
      v_stats.shield_remaining,
      v_stats.last_perfect_date,
      v_stats.updated_at,
      FALSE,
      0;
    RETURN;
  END IF;

  SELECT * INTO v_stats
  FROM public.apply_xp_and_grand_slam_atomic(
    p_session_date,
    v_base_xp,
    COALESCE(p_all_completed, FALSE),
    COALESCE(p_grand_slam_bonus, 50)
  );

  IF v_stats.total_xp_awarded <> v_session.xp_earned THEN
    UPDATE public.focus_sessions
    SET xp_earned = v_stats.total_xp_awarded
    WHERE public.focus_sessions.id = v_session.id
    RETURNING * INTO v_session;
  END IF;

  RETURN QUERY SELECT
    FALSE,
    v_session.id,
    v_session.pillar,
    v_session.duration_minutes,
    v_session.xp_earned,
    v_session.created_at,
    v_stats.total_xp,
    v_stats.current_streak,
    v_stats.best_streak,
    v_stats.shield_remaining,
    v_stats.last_perfect_date,
    v_stats.updated_at,
    v_stats.grand_slam_triggered,
    v_stats.total_xp_awarded;
END;
$$;

-- 收紧所有新增与更新 RPC 的执行权限
REVOKE ALL ON FUNCTION public.apply_xp_and_grand_slam_atomic(DATE, INTEGER, BOOLEAN, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_xp_and_grand_slam_atomic(DATE, INTEGER, BOOLEAN, INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.reorder_coding_milestones_atomic(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reorder_coding_milestones_atomic(JSONB) TO service_role;

REVOKE ALL ON FUNCTION public.checkout_log_and_xp_atomic(TEXT, DATE, TEXT, TEXT, TEXT, INTEGER, JSONB, TIMESTAMPTZ, INTEGER, TIMESTAMPTZ, BOOLEAN, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.checkout_log_and_xp_atomic(TEXT, DATE, TEXT, TEXT, TEXT, INTEGER, JSONB, TIMESTAMPTZ, INTEGER, TIMESTAMPTZ, BOOLEAN, INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.pomodoro_session_and_xp_atomic(TEXT, DATE, TEXT, INTEGER, INTEGER, TIMESTAMPTZ, BOOLEAN, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pomodoro_session_and_xp_atomic(TEXT, DATE, TEXT, INTEGER, INTEGER, TIMESTAMPTZ, BOOLEAN, INTEGER) TO service_role;

-- ============================================================================
-- 9. 扩展 sync_outbox 状态约束以支持 processing 原子重放行锁（幂等）
-- ============================================================================
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'sync_outbox'
  ) THEN
    ALTER TABLE public.sync_outbox DROP CONSTRAINT IF EXISTS sync_outbox_status_check;
    ALTER TABLE public.sync_outbox
      ADD CONSTRAINT sync_outbox_status_check
      CHECK (status IN ('pending', 'processing', 'resolved', 'abandoned'));
  END IF;
END
$$;

NOTIFY pgrst, 'reload schema';
