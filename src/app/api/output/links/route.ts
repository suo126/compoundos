import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type { ApiErrorResponse } from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import { getSupabaseClient, supabaseNotConfiguredResponse } from '@/lib/supabase';
import { logApiError } from '@/lib/v2/api-log';
import {
  CARD_LINKS_SETTING_KEY,
  MAX_CARD_ID_LENGTH,
  MAX_CARD_LINKS,
  MAX_CREATED_AT_LENGTH,
  hasSelfLoopLinkItems,
  isValidCardLinkCreatedAt,
  normalizeCardLinks,
  type CardLink,
} from '@/lib/v2/card-echo';

export const dynamic = 'force-dynamic';

const ID_CHECK_CHUNK_SIZE = 200;

const cardLinkItemSchema = z.object({
  a: z.string().trim().min(1).max(MAX_CARD_ID_LENGTH),
  b: z.string().trim().min(1).max(MAX_CARD_ID_LENGTH),
  createdAt: z
    .string()
    .trim()
    .min(1)
    .max(MAX_CREATED_AT_LENGTH)
    .refine(isValidCardLinkCreatedAt, { message: 'createdAt 必须是有效时间' }),
});

const putLinksSchema = z.object({
  links: z
    .array(cardLinkItemSchema)
    .max(MAX_CARD_LINKS)
    .refine((items) => !hasSelfLoopLinkItems(items), {
      message: '卡片不能与自身建立关联',
    }),
});

/**
 * GET /api/output/links — 读取知识卡片双向手动关联列表（零 DB 迁移，复用 app_settings.card_links_v1）
 */
export async function GET(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      {
        ok: true,
        links: [] as CardLink[],
        configured: false,
        warning: '还没连接 Supabase，卡片关联暂存在当前浏览器本地',
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('key, value')
      .eq('key', CARD_LINKS_SETTING_KEY)
      .maybeSingle<{ key: string; value: string }>();

    if (error) {
      throw new Error(`读取卡片关联失败：${error.message}`);
    }

    let links: CardLink[] = [];
    if (data?.value) {
      try {
        links = normalizeCardLinks(JSON.parse(data.value));
      } catch {
        links = [];
      }
    }

    return NextResponse.json(
      { ok: true, links, configured: true },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    logApiError({
      route: 'GET /api/output/links',
      status: 500,
      code: 'INTERNAL_ERROR',
      error: err,
    });
    const message = err instanceof Error ? err.message : '读取卡片关联失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

/**
 * PUT /api/output/links — 保存知识卡片双向关联（归一化 + daily_logs ID 归属校验 + upsert app_settings）
 */
export async function PUT(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('保存卡片关联');
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '参数有误：请求体必须是有效的 JSON', code: 'VALIDATION_ERROR' },
      { status: 400 },
    );
  }

  const parsed = putLinksSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '参数有误：卡片关联列表格式不合法或超出上限',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  const normalized = normalizeCardLinks(parsed.data.links);

  try {
    // 校验所有关联端点 ID 是否真实存在于 daily_logs，自动清理已删卡片的残边
    let filtered: CardLink[] = [];
    if (normalized.length > 0) {
      const uniqueIds = Array.from(
        new Set(normalized.flatMap((link) => [link.a, link.b])),
      );
      const existingIds = new Set<string>();

      for (let i = 0; i < uniqueIds.length; i += ID_CHECK_CHUNK_SIZE) {
        const chunk = uniqueIds.slice(i, i + ID_CHECK_CHUNK_SIZE);
        const { data: rows, error: checkError } = await supabase
          .from('daily_logs')
          .select('id')
          .in('id', chunk);

        if (checkError) {
          throw new Error(`校验卡片关联 ID 失败：${checkError.message}`);
        }
        for (const row of rows ?? []) {
          if (row && typeof row.id === 'string') {
            existingIds.add(row.id);
          }
        }
      }

      filtered = normalized.filter(
        (link) => existingIds.has(link.a) && existingIds.has(link.b),
      );
    }

    const { error: upsertError } = await supabase
      .from('app_settings')
      .upsert(
        { key: CARD_LINKS_SETTING_KEY, value: JSON.stringify(filtered) },
        { onConflict: 'key' },
      );

    if (upsertError) {
      throw new Error(`保存卡片关联失败：${upsertError.message}`);
    }

    return NextResponse.json(
      { ok: true, links: filtered },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    logApiError({
      route: 'PUT /api/output/links',
      status: 500,
      code: 'INTERNAL_ERROR',
      error: err,
    });
    const message = err instanceof Error ? err.message : '保存卡片关联失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

export const PATCH = PUT;
