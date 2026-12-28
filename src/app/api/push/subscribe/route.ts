import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type {
  ApiErrorResponse,
  PushSubscribeResponse,
} from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import {
  getSupabaseClient,
  supabaseNotConfiguredResponse,
} from '@/lib/supabase';
import {
  callPushScheduler,
  isAllowedPushEndpoint,
  isMissingPushTableError,
  pushMigrationRequiredResponse,
} from '@/lib/push-server';

const subscriptionSchema = z.object({
  endpoint: z
    .string()
    .trim()
    .min(16, 'endpoint 无效')
    .max(2048, 'endpoint 过长')
    .refine(isAllowedPushEndpoint, 'endpoint 必须是官方浏览器 Web Push 服务商的 https 地址'),
  keys: z.object({
    p256dh: z.string().trim().min(20, 'p256dh 无效').max(256),
    auth: z.string().trim().min(8, 'auth 无效').max(256),
  }),
});

const subscribeBodySchema = z.object({
  subscription: subscriptionSchema,
  user_agent: z.string().trim().max(512).optional(),
  device_label: z.string().trim().max(80).optional(),
});

const endpointSchema = z
  .string()
  .trim()
  .min(16)
  .max(2048)
  .refine((v) => v.startsWith('https://'), 'endpoint 必须是 https 地址');

/**
 * POST /api/push/subscribe — 注册或刷新当前设备的 Web Push 订阅
 */
export async function POST(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('保存推送订阅');
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '请求体必须是有效的 JSON 格式', code: 'INVALID_JSON' },
      { status: 400 },
    );
  }

  const parsed = subscribeBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '推送订阅参数校验失败',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  const { subscription, user_agent, device_label } = parsed.data;
  const nowIso = new Date().toISOString();

  try {
    const { data, error } = await supabase
      .from('push_subscriptions')
      .upsert(
        {
          endpoint: subscription.endpoint,
          p256dh: subscription.keys.p256dh,
          auth: subscription.keys.auth,
          user_agent: (user_agent ?? request.headers.get('user-agent') ?? '').slice(0, 512) || null,
          device_label: device_label ?? null,
          updated_at: nowIso,
          last_seen_at: nowIso,
        },
        { onConflict: 'endpoint' },
      )
      .select('id')
      .single<{ id: string }>();

    if (error || !data) {
      if (isMissingPushTableError(error)) return pushMigrationRequiredResponse();
      throw new Error(`保存 push_subscriptions 失败: ${error?.message ?? '未知错误'}`);
    }

    const { count } = await supabase
      .from('push_subscriptions')
      .select('id', { count: 'exact', head: true });

    return NextResponse.json<PushSubscribeResponse>({
      ok: true,
      id: data.id,
      count: typeof count === 'number' ? count : 1,
    });
  } catch (err) {
    console.error('[push/subscribe:POST] internal error:', err);
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '保存推送订阅失败，请稍后重试',
        code: 'INTERNAL_ERROR',
      },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/push/subscribe?endpoint=... — 取消当前设备订阅并清掉其待发定时推送
 */
export async function DELETE(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('删除推送订阅');
  }

  let endpoint = request.nextUrl.searchParams.get('endpoint') ?? '';
  if (!endpoint) {
    try {
      const body = (await request.json()) as { endpoint?: unknown };
      if (typeof body?.endpoint === 'string') endpoint = body.endpoint;
    } catch {
      // body optional
    }
  }
  const parsedEndpoint = endpointSchema.safeParse(endpoint);
  if (!parsedEndpoint.success) {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '缺少有效的 endpoint 参数', code: 'VALIDATION_ERROR' },
      { status: 400 },
    );
  }

  try {
    const { data, error } = await supabase
      .from('push_subscriptions')
      .delete()
      .eq('endpoint', parsedEndpoint.data)
      .select('id');

    if (error) {
      if (isMissingPushTableError(error)) return pushMigrationRequiredResponse();
      throw new Error(`删除 push_subscriptions 失败: ${error.message}`);
    }

    let schedulesCancelled = 0;
    if (data && data.length > 0) {
      const cancelRes = await callPushScheduler<{ ok: boolean; cancelled: number }>(
        '/cancel',
        { method: 'DELETE', body: { endpoint: parsedEndpoint.data } },
      );
      if (cancelRes.ok) schedulesCancelled = cancelRes.data.cancelled ?? 0;
    }

    return NextResponse.json({
      ok: true,
      removed: data?.length ?? 0,
      schedules_cancelled: schedulesCancelled,
    });
  } catch (err) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: err instanceof Error ? err.message : '删除推送订阅失败',
        code: 'INTERNAL_ERROR',
      },
      { status: 500 },
    );
  }
}
