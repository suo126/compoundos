-- ============================================================================
-- CompoundOS V3 — iOS PWA Web Push 订阅表（严格幂等，不破坏现有 V1/V2 数据）
-- 执行方式：在 Supabase SQL Editor 中完整运行一次（可安全重复执行）
-- 说明：仅保存浏览器 PushSubscription（endpoint + p256dh + auth），
--       不保存任何通知正文；定时队列由 companion Worker 的 Durable Object 持有。
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 通用 updated_at 自动维护触发器函数（与 V1 / V2 保持一致，幂等声明）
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
-- 1. push_subscriptions — iOS / 桌面浏览器 Web Push 订阅
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint TEXT NOT NULL CHECK (char_length(endpoint) > 0),
  p256dh TEXT NOT NULL CHECK (char_length(p256dh) > 0),
  auth TEXT NOT NULL CHECK (char_length(auth) > 0),
  user_agent TEXT,
  device_label TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.push_subscriptions IS 'CompoundOS V3 iOS PWA Web Push 浏览器订阅（仅存 endpoint 与 p256dh/auth，不含通知正文）';

CREATE UNIQUE INDEX IF NOT EXISTS uq_push_subscriptions_endpoint
  ON public.push_subscriptions (endpoint);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_updated_at
  ON public.push_subscriptions (updated_at DESC);

DROP TRIGGER IF EXISTS trg_push_subscriptions_updated_at ON public.push_subscriptions;
CREATE TRIGGER trg_push_subscriptions_updated_at
  BEFORE UPDATE ON public.push_subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 收紧权限：仅服务端 service_role 可读写（与现有 API Route 的访问方式一致）
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.push_subscriptions FROM anon, authenticated;
GRANT ALL ON TABLE public.push_subscriptions TO service_role;

-- 刷新 PostgREST schema cache，让新表立即对 supabase-js 可见
NOTIFY pgrst, 'reload schema';
