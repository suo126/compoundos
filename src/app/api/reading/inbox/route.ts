import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  READING_INBOX_SOURCE_TYPES,
  type ApiErrorResponse,
  type DeleteReadingInboxResponse,
  type PatchReadingInboxResponse,
  type ReadingInboxItem,
  type ReadingInboxSourceType,
} from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import {
  addXpToUserStats,
  getSupabaseClient,
  getTodayDateString,
  supabaseNotConfiguredResponse,
} from '@/lib/supabase';
import { logApiError } from '@/lib/v2/api-log';
import {
  INBOX_CAPTURE_XP,
  type CreateReadingInboxExtendedResponse,
  type GetReadingInboxExtendedResponse,
} from '@/lib/reading-domain';

const INBOX_SELECT_COLUMNS =
  'id, source_type, source_title, content, processed, created_at';

const sourceTypeEnum = z.enum(
  READING_INBOX_SOURCE_TYPES as [
    ReadingInboxSourceType,
    ...ReadingInboxSourceType[],
  ],
);

const createInboxSchema = z.object({
  source_type: sourceTypeEnum.optional().default('idea'),
  source_title: z.string().trim().max(160).nullable().optional(),
  content: z
    .string({ error: '请输入金句、推文或灵感内容' })
    .trim()
    .min(1, '闪记内容不能为空')
    .max(4000, '单条闪记最多 4000 字'),
});

const patchInboxSchema = z
  .object({
    ids: z.array(z.string().uuid('条目 ID 格式不正确')).min(1).max(100).optional(),
    id: z.string().uuid('条目 ID 格式不正确').optional(),
    processed: z.boolean({ error: '缺少 processed 状态布尔值' }),
  })
  .refine(
    (data) =>
      (Array.isArray(data.ids) && data.ids.length > 0) ||
      typeof data.id === 'string',
    { message: '请提供至少一条待更新的闪记 ID' },
  );

const uuidSchema = z.string().uuid('闪记条目 ID 格式不正确');

/**
 * GET /api/reading/inbox — 查询闪记箱条目（默认返回未处理条目）
 */
export async function GET(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return NextResponse.json<
      GetReadingInboxExtendedResponse & { configured: boolean; warning: string }
    >({
      ok: true,
      items: [],
      unprocessed_count: 0,
      processed_count: 0,
      configured: false,
      warning: 'Supabase 环境变量尚未配置，闪记箱当前返回空列表。',
    });
  }

  const { searchParams } = new URL(request.url);
  const processedParam = (searchParams.get('processed') ?? 'false').toLowerCase();
  const limitParam = searchParams.get('limit')?.trim();
  const limitRaw = limitParam ? Number(limitParam) : 100;
  const limit = Number.isFinite(limitRaw)
    ? Math.max(1, Math.min(200, Math.floor(limitRaw)))
    : 100;

  try {
    let listQuery = supabase
      .from('reading_inbox')
      .select(INBOX_SELECT_COLUMNS)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (processedParam === 'true') {
      listQuery = listQuery.eq('processed', true);
    } else if (processedParam !== 'all') {
      listQuery = listQuery.eq('processed', false);
    }

    const [itemsRes, unprocessedCountRes, processedCountRes] = await Promise.all([
      listQuery,
      supabase
        .from('reading_inbox')
        .select('id', { count: 'exact', head: true })
        .eq('processed', false),
      supabase
        .from('reading_inbox')
        .select('id', { count: 'exact', head: true })
        .eq('processed', true),
    ]);

    if (itemsRes.error) {
      throw new Error(`读取闪记箱失败: ${itemsRes.error.message}`);
    }

    return NextResponse.json<GetReadingInboxExtendedResponse>({
      ok: true,
      items: (itemsRes.data ?? []) as ReadingInboxItem[],
      unprocessed_count: unprocessedCountRes.count ?? 0,
      processed_count: processedCountRes.count ?? 0,
    });
  } catch (err) {
    logApiError({
      route: 'GET /api/reading/inbox',
      status: 500,
      code: 'INTERNAL_ERROR',
      error: err,
    });
    const message = err instanceof Error ? err.message : '读取闪记箱失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

/**
 * POST /api/reading/inbox — 10 秒极速存入一条书籍金句/推文摘录/碎片想法，入箱即奖 +5 XP
 */
export async function POST(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('存入闪记箱');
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

  const parsed = createInboxSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '闪记内容校验失败',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  const input = parsed.data;

  try {
    const { data: inserted, error: insertError } = await supabase
      .from('reading_inbox')
      .insert({
        source_type: input.source_type,
        source_title: input.source_title?.trim() || null,
        content: input.content,
        processed: false,
      })
      .select(INBOX_SELECT_COLUMNS)
      .single<ReadingInboxItem>();

    if (insertError || !inserted) {
      throw new Error(`存入闪记箱失败: ${insertError?.message ?? '未知错误'}`);
    }

    // 入箱即奖 +5 XP 鼓励随手捕获
    let totalXp: number | undefined;
    try {
      const updatedStats = await addXpToUserStats(
        supabase,
        INBOX_CAPTURE_XP,
        getTodayDateString(),
      );
      totalXp = updatedStats.total_xp;
    } catch {
      // 主写入已成功，XP 统计偶发失败时不阻塞闪记捕获
    }

    return NextResponse.json<CreateReadingInboxExtendedResponse>({
      ok: true,
      item: inserted,
      xp_earned: INBOX_CAPTURE_XP,
      total_xp: totalXp,
    });
  } catch (err) {
    logApiError({
      route: 'POST /api/reading/inbox',
      status: 500,
      code: 'INTERNAL_ERROR',
      error: err,
    });
    const message = err instanceof Error ? err.message : '存入闪记箱失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

/**
 * PATCH /api/reading/inbox — 批量标记选中条目为已处理归档（processed = true）或恢复未处理
 */
export async function PATCH(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('归档闪记条目');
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

  const parsed = patchInboxSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '更新闪记状态参数校验失败',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  const targetIds = [
    ...new Set([
      ...(parsed.data.ids ?? []),
      ...(parsed.data.id ? [parsed.data.id] : []),
    ]),
  ];

  try {
    const { data, error } = await supabase
      .from('reading_inbox')
      .update({ processed: parsed.data.processed })
      .in('id', targetIds)
      .select('id');

    if (error) {
      throw new Error(`更新闪记状态失败: ${error.message}`);
    }

    return NextResponse.json<PatchReadingInboxResponse>({
      ok: true,
      updated_count: (data ?? []).length,
    });
  } catch (err) {
    logApiError({
      route: 'PATCH /api/reading/inbox',
      status: 500,
      code: 'INTERNAL_ERROR',
      error: err,
    });
    const message = err instanceof Error ? err.message : '更新闪记状态失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/reading/inbox — 删除指定闪记条目（支持 ?id= 或 JSON body { id }）
 */
export async function DELETE(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('删除闪记条目');
  }

  const { searchParams } = new URL(request.url);
  let rawId = searchParams.get('id')?.trim() ?? '';

  if (!rawId) {
    try {
      const body = (await request.json()) as { id?: unknown };
      if (typeof body?.id === 'string') {
        rawId = body.id.trim();
      }
    } catch {
      // ignore empty/non-JSON body
    }
  }

  const parsedId = uuidSchema.safeParse(rawId);
  if (!parsedId.success) {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '请提供有效的闪记条目 ID', code: 'VALIDATION_ERROR' },
      { status: 400 },
    );
  }

  try {
    const { data, error } = await supabase
      .from('reading_inbox')
      .delete()
      .eq('id', parsedId.data)
      .select('id')
      .maybeSingle<{ id: string }>();

    if (error) {
      throw new Error(`删除闪记条目失败: ${error.message}`);
    }
    if (!data) {
      return NextResponse.json<ApiErrorResponse>(
        { ok: false, error: '未找到指定闪记条目', code: 'NOT_FOUND' },
        { status: 404 },
      );
    }

    return NextResponse.json<DeleteReadingInboxResponse>({
      ok: true,
      id: data.id,
    });
  } catch (err) {
    logApiError({
      route: 'DELETE /api/reading/inbox',
      status: 500,
      code: 'INTERNAL_ERROR',
      error: err,
    });
    const message = err instanceof Error ? err.message : '删除闪记条目失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
