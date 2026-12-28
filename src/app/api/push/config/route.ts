import { NextResponse, type NextRequest } from 'next/server';
import type { PushConfigResponse } from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import { getPushServerConfig } from '@/lib/push-server';

export const dynamic = 'force-dynamic';

/**
 * GET /api/push/config — 返回 Web Push 是否就绪以及客户端订阅所需的 VAPID 公钥
 */
export async function GET(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const cfg = getPushServerConfig();
  return NextResponse.json<PushConfigResponse>({
    ok: true,
    enabled: cfg.enabled,
    publicKey: cfg.vapidPublicKey,
    vapidConfigured: cfg.vapidConfigured,
    schedulerConfigured: cfg.schedulerConfigured,
  });
}
