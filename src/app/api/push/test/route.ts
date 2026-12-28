import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type { ApiErrorResponse, PushTestResponse } from '@/types/compound';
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

const testBodySchema = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    body: z.string().trim().min(1).max(400).optional(),
    subscription_id: z.string().uuid().optional(),
  })
  .default({});

interface SubscriptionRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

/**
 * POST /api/push/test — 通过 companion Worker 立即发送一条测试推送
 */
export async function POST(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('发送测试推送');
  }

  let rawBody: unknown = {};
  try {
    const text = await request.text();
    if (text.trim().length > 0) rawBody = JSON.parse(text);
  } catch {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '请求体必须是有效的 JSON 格式', code: 'INVALID_JSON' },
      { status: 400 },
    );
  }

  const parsed = testBodySchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '测试推送参数校验失败',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  const cfg = getPushServerConfig();
  if (!cfg.vapidConfigured || !cfg.schedulerConfigured) {
    return pushNotConfiguredResponse();
  }

  const { title, body, subscription_id } = parsed.data;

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
          error: '当前没有已注册的推送设备，请先点击「开启后台提醒」。',
          code: 'NO_SUBSCRIPTION',
        },
        { status: 400 },
      );
    }

    const result = await callPushScheduler<{
      ok: boolean;
      status?: number;
      expired?: boolean;
      error?: string | null;
    }>('/notify', {
      method: 'POST',
      body: {
        notification: {
          title: title ?? 'CompoundOS 测试推送',
          body: body ?? '后台推送已连接 · 到点会准时提醒你',
          tag: 'compoundos-test',
          url: '/',
        },
        subscription: {
          endpoint: data.endpoint,
          keys: { p256dh: data.p256dh, auth: data.auth },
        },
        ttl: 300,
        urgency: 'high',
      },
    });

    if (!result.ok) {
      if (result.status === 503) return pushNotConfiguredResponse(result.error);
      return NextResponse.json<ApiErrorResponse>(
        {
          ok: false,
          error: result.error,
          code: result.unreachable
            ? 'PUSH_SCHEDULER_UNREACHABLE'
            : 'PUSH_DELIVERY_FAILED',
        },
        { status: result.status >= 400 && result.status < 600 ? result.status : 502 },
      );
    }

    if (result.data.expired) {
      // 订阅已失效（卸载 PWA / 重装 / 撤销权限）：清理数据库记录，提示重新开启
      await supabase.from('push_subscriptions').delete().eq('id', data.id);
      return NextResponse.json<ApiErrorResponse>(
        {
          ok: false,
          error: '订阅已失效（可能已删除主屏幕应用或重装），请关闭后重新开启后台提醒。',
          code: 'SUBSCRIPTION_EXPIRED',
        },
        { status: 410 },
      );
    }

    if (!result.data.ok) {
      return NextResponse.json<ApiErrorResponse>(
        {
          ok: false,
          error: `推送服务返回失败：${result.data.error ?? '未知错误'}`,
          code: 'PUSH_DELIVERY_FAILED',
        },
        { status: 502 },
      );
    }

    return NextResponse.json<PushTestResponse>({
      ok: true,
      delivered: true,
      status: result.data.status ?? 200,
    });
  } catch (err) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: err instanceof Error ? err.message : '发送测试推送失败',
        code: 'INTERNAL_ERROR',
      },
      { status: 500 },
    );
  }
}
