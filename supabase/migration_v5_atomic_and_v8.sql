-- ============================================================================
-- CompoundOS V5 — 原子激励 RPC、同步死信队列、周承诺表与词库唯一约束（严格幂等）
-- 执行方式：在 Supabase SQL Editor 中完整运行一次（可安全重复执行）
-- 依赖前提：需先执行 schema.sql、migration_v2.sql、migration_v4_security_rls.sql
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================================
-- 1. 原子 XP 累加/回退 RPC（消除 Read-Modify-Write 并发丢分竞态）
-- ============================================================================
CREATE OR REPLACE FUNCTION public.add_xp_atomic(p_delta INTEGER)
RETURNS public.user_stats
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.user_stats;
BEGIN
  INSERT INTO public.user_stats (id, total_xp, current_streak, best_streak, shield_remaining, last_perfect_date)
  VALUES (1, 0, 0, 0, 1, NULL)
  ON CONFLICT (id) DO NOTHING;

  UPDATE public.user_stats
  SET total_xp = GREATEST(0, total_xp + COALESCE(p_delta, 0)),
      updated_at = NOW()
  WHERE id = 1
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- ============================================================================
-- 2. 原子 XP + 全满贯 + 连胜/护盾结算 RPC（SELECT ... FOR UPDATE 行锁）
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

-- ============================================================================
-- 3. 编程路线图原子批量重排 RPC（替代并发逐行 UPDATE）
-- ============================================================================
CREATE OR REPLACE FUNCTION public.reorder_coding_milestones_atomic(p_items JSONB)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated INTEGER := 0;
BEGIN
  UPDATE public.coding_milestones AS m
  SET sort_order = (elem->>'sort_order')::INTEGER
  FROM jsonb_array_elements(COALESCE(p_items, '[]'::JSONB)) AS elem
  WHERE m.id = (elem->>'id')::UUID;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

-- 收紧 RPC 执行权限：仅 service_role 可调用
REVOKE ALL ON FUNCTION public.add_xp_atomic(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_xp_atomic(INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.apply_xp_and_grand_slam_atomic(DATE, INTEGER, BOOLEAN, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_xp_and_grand_slam_atomic(DATE, INTEGER, BOOLEAN, INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.reorder_coding_milestones_atomic(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reorder_coding_milestones_atomic(JSONB) TO service_role;

-- ============================================================================
-- 4. sync_outbox — 外部同步（Notion / Google Sheets / Docs）死信重放队列
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.sync_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel TEXT NOT NULL CHECK (channel IN ('notion', 'sheets', 'docs')),
  daily_log_id UUID REFERENCES public.daily_logs(id) ON DELETE CASCADE,
  payload JSONB NOT NULL,
  last_error TEXT,
  attempts INTEGER NOT NULL DEFAULT 1 CHECK (attempts >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved', 'abandoned')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sync_outbox_status_created
  ON public.sync_outbox (status, created_at DESC);

DROP TRIGGER IF EXISTS trg_sync_outbox_updated_at ON public.sync_outbox;
CREATE TRIGGER trg_sync_outbox_updated_at
  BEFORE UPDATE ON public.sync_outbox
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.sync_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sync_outbox FROM anon, authenticated;
GRANT ALL ON TABLE public.sync_outbox TO service_role;

-- ============================================================================
-- 5. weekly_commitments — 周复盘 If-Then 行为承诺钉选表（Track 3 复利闭环）
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.weekly_commitments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  week_key TEXT NOT NULL CHECK (char_length(trim(week_key)) > 0),
  pillar TEXT CHECK (pillar IN ('english', 'coding', 'reading', 'thinking', 'fitness')),
  trigger_if TEXT NOT NULL CHECK (char_length(trim(trigger_if)) > 0),
  action_then TEXT NOT NULL CHECK (char_length(trim(action_then)) > 0),
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_weekly_commitments_week_completed
  ON public.weekly_commitments (week_key DESC, completed, created_at ASC);

DROP TRIGGER IF EXISTS trg_weekly_commitments_updated_at ON public.weekly_commitments;
CREATE TRIGGER trg_weekly_commitments_updated_at
  BEFORE UPDATE ON public.weekly_commitments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.weekly_commitments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.weekly_commitments FROM anon, authenticated;
GRANT ALL ON TABLE public.weekly_commitments TO service_role;

NOTIFY pgrst, 'reload schema';
