import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type {
  ApiErrorResponse,
  PushScheduleResponse,
} from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import {
  getSupabaseClient,
  supabaseNotConfiguredResponse,
} from '@/lib/supabase';
import {
  callPushScheduler,
  getPushServerConfig,
  isMissingPushTableError,
  pushMigrationRequiredResponse,
  pushNotConfiguredResponse,
} from '@/lib/push-server';

const MAX_HORIZON_MS = 7 * 24 * 60 * 60 * 1000;
const PAST_TOLERANCE_MS = 60 * 1000;
const TAG_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

const scheduleBodySchema = z.object({
  tag: z.string().trim().regex(TAG_PATTERN, 'tag 仅允许字母、数字、下划线和短横线'),
  endAt: z.number().finite().int('endAt 必须是毫秒时间戳'),
  title: z.string().trim().min(1, 'title 不能为空').max(120, 'title 不能超过 120 字'),
  body: z.string().trim().min(1, 'body 不能为空').max(400, 'body 不能超过 400 字'),
  url: z
    .string()
    .trim()
    .max(512)
    .refine(
      (v) => v === '' || (v.startsWith('/') && !v.startsWith('//')),
      'url 必须是站内相对路径（以 / 开头）',
    )
    .optional(),
  ttl: z.number().int().min(0).max(86400).optional(),
  urgency: z.enum(['very-low', 'low', 'normal', 'high']).optional(),
  subscription_id: z.string().uuid().optional(),
  repeatIntervalMs: z.literal(24 * 60 * 60 * 1000).optional(),
});

interface SubscriptionRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

/**
 * POST /api/push/schedule — 向 companion Worker 注册一条精准到秒的定时推送
 */
export async function POST(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('注册定时推送');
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

  const parsed = scheduleBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '定时推送参数校验失败',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  const { tag, endAt, title, body, url, ttl, urgency, subscription_id, repeatIntervalMs } =
    parsed.data;

  const now = Date.now();
  if (endAt < now - PAST_TOLERANCE_MS) {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: 'endAt 已经过期（超过 60 秒）', code: 'INVALID_END_AT' },
      { status: 400 },
    );
  }
  if (endAt > now + MAX_HORIZON_MS) {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: 'endAt 不能超过未来 7 天', code: 'INVALID_END_AT' },
      { status: 400 },
    );
  }

  const cfg = getPushServerConfig();
  if (!cfg.vapidConfigured || !cfg.schedulerConfigured) {
    return pushNotConfiguredResponse();
  }

  try {
    let query = supabase
      .from('push_subscriptions')
      .select('id, endpoint, p256dh, auth');

    if (subscription_id) {
      query = query.eq('id', subscription_id);
    } else {
      query = query.order('updated_at', { ascending: false }).limit(1);
    }

    const { data, error } = await query.maybeSingle<SubscriptionRow>();

    if (error) {
      if (isMissingPushTableError(error)) return pushMigrationRequiredResponse();
      throw new Error(`读取 push_subscriptions 失败: ${error.message}`);
    }
    if (!data) {
      return NextResponse.json<ApiErrorResponse>(
        {
          ok: false,
          error: '当前没有已注册的推送设备，请先在「系统设置 → 专注与外链」开启 iPhone 后台推送提醒。',
          code: 'NO_SUBSCRIPTION',
        },
        { status: 400 },
      );
    }

    const fireAt = Math.max(now, endAt);
    const scopedTag = `${tag}__${data.id.slice(0, 8)}`;
    const result = await callPushScheduler<{
      ok: boolean;
      id?: string;
      fireAt?: number;
      pending?: number;
      error?: string;
    }>('/schedule', {
      method: 'POST',
      body: {
        tag: scopedTag,
        fireAt,
        ...(repeatIntervalMs ? { repeatIntervalMs } : {}),
        notification: {
          title,
          body,
          tag,
          url: url && url.length > 0 ? url : '/',
        },
        subscription: {
          endpoint: data.endpoint,
          keys: { p256dh: data.p256dh, auth: data.auth },
        },
        ttl: ttl ?? 3600,
        urgency: urgency ?? 'high',
      },
    });

    if (!result.ok) {
      if (result.status === 503) return pushNotConfiguredResponse(result.error);
      return NextResponse.json<ApiErrorResponse>(
        {
          ok: false,
          error: result.error,
          code: result.unreachable ? 'PUSH_SCHEDULER_UNREACHABLE' : 'PUSH_SCHEDULER_ERROR',
        },
        { status: result.status >= 400 && result.status < 600 ? result.status : 502 },
      );
    }

    return NextResponse.json<PushScheduleResponse>({
      ok: true,
      scheduled: true,
      tag,
      endAt,
      fireAt: result.data.fireAt ?? fireAt,
      pending: result.data.pending,
    });
  } catch (err) {
    console.error('[push/schedule:POST] internal error:', err);
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '注册定时推送失败，请稍后重试',
        code: 'INTERNAL_ERROR',
      },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/push/schedule?tag=pomodoro — 取消指定 tag 的定时推送
 */
export async function DELETE(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  let tag = request.nextUrl.searchParams.get('tag') ?? '';
  if (!tag) {
    try {
      const body = (await request.json()) as { tag?: unknown };
      if (typeof body?.tag === 'string') tag = body.tag;
    } catch {
      // body optional
    }
  }

  if (!TAG_PATTERN.test(tag)) {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '缺少有效的 tag 参数', code: 'VALIDATION_ERROR' },
      { status: 400 },
    );
  }

  const cfg = getPushServerConfig();
  if (!cfg.schedulerConfigured) {
    return pushNotConfiguredResponse();
  }

  const subscriptionId = request.nextUrl.searchParams.get('subscription_id')?.trim() || '';
  const cancelTag = subscriptionId ? `${tag}__${subscriptionId.slice(0, 8)}` : tag;

  const result = await callPushScheduler<{
    ok: boolean;
    cancelled?: number;
    pending?: number;
    error?: string;
  }>('/cancel', { method: 'DELETE', body: { tag: cancelTag, tagPrefix: !subscriptionId ? `${tag}__` : undefined } });

  if (!result.ok) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: result.error,
        code: result.unreachable
          ? 'PUSH_SCHEDULER_UNREACHABLE'
          : 'PUSH_SCHEDULER_ERROR',
      },
      { status: result.status >= 400 && result.status < 600 ? result.status : 502 },
    );
  }

  return NextResponse.json({
    ok: true,
    cancelled: result.data.cancelled ?? 0,
  });
}
