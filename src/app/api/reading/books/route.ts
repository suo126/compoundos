import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  BOOK_STATUSES,
  type ApiErrorResponse,
  type BookItem,
  type BookStatus,
  type CreateBookResponse,
  type DeleteBookResponse,
  type GetBooksResponse,
} from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import { getSupabaseClient, supabaseNotConfiguredResponse } from '@/lib/supabase';
import { recordCompoundActivity } from '@/lib/xp';
import { logApiError } from '@/lib/v2/api-log';
import {
  BOOK_FINISHED_BONUS_XP,
  BOOK_PROGRESS_XP,
  computeBookProgressPercent,
  sortBookshelf,
  type PatchBookExtendedResponse,
} from '@/lib/reading-domain';

const BOOK_SELECT_COLUMNS =
  'id, title, author, category, total_pages, current_page, status, updated_at, created_at';

const bookStatusEnum = z.enum(BOOK_STATUSES as [BookStatus, ...BookStatus[]]);

const createBookSchema = z.object({
  title: z.string({ error: '请填写书名' }).trim().min(1, '书名不能为空').max(200),
  author: z.string().trim().max(120).nullable().optional(),
  category: z.string().trim().max(60).nullable().optional(),
  total_pages: z
    .number()
    .int()
    .min(1, '总页数至少为 1')
    .max(20000)
    .nullish()
    .transform((v) => v ?? 100),
  current_page: z
    .number()
    .int()
    .min(0, '当前页数不能为负数')
    .max(20000)
    .nullish()
    .transform((v) => v ?? 0),
  status: bookStatusEnum.optional().default('reading'),
});

const patchBookSchema = z.object({
  id: z.string({ error: '缺少书籍 ID' }).uuid('书籍 ID 格式不正确'),
  title: z.string().trim().min(1, '书名不能为空').max(200).optional(),
  author: z.string().trim().max(120).nullable().optional(),
  category: z.string().trim().max(60).nullable().optional(),
  total_pages: z.number().int().min(1, '总页数至少为 1').max(20000).optional(),
  current_page: z.number().int().min(0, '当前页数不能为负数').max(20000).optional(),
  /** 可选便捷入参：按百分比更新进度 */
  progress_percent: z.number().min(0).max(100).optional(),
  status: bookStatusEnum.optional(),
  focus_minutes: z.number().int().min(0).max(600).optional(),
  /** 当已通过 /api/checkout 记录章节收获时，可跳过重复 micro-log 与重复 XP */
  skip_activity_log: z.boolean().optional(),
});

const uuidSchema = z.string().uuid('书籍 ID 格式不正确');

/**
 * GET /api/reading/books — 获取书架列表（在读置顶，按 updated_at 倒序）
 */
export async function GET(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return NextResponse.json<GetBooksResponse & { configured: boolean; warning: string }>({
      ok: true,
      books: [],
      configured: false,
      warning: 'Supabase 环境变量尚未配置，书架当前返回空列表。',
    });
  }

  try {
    const { data, error } = await supabase
      .from('books')
      .select(BOOK_SELECT_COLUMNS)
      .order('updated_at', { ascending: false })
      .limit(100);

    if (error) {
      throw new Error(`读取书架失败: ${error.message}`);
    }

    return NextResponse.json<GetBooksResponse>({
      ok: true,
      books: sortBookshelf((data ?? []) as BookItem[]),
    });
  } catch (err) {
    logApiError({
      route: 'GET /api/reading/books',
      status: 500,
      code: 'INTERNAL_ERROR',
      error: err,
    });
    const message = err instanceof Error ? err.message : '获取书架失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

/**
 * POST /api/reading/books — 新增一本书到书架
 */
export async function POST(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('添加在读书籍');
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

  const parsed = createBookSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '添加书籍参数校验失败',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  const input = parsed.data;
  const totalPages = Math.max(1, input.total_pages);
  let currentPage = Math.max(0, Math.min(totalPages, input.current_page));
  let status: BookStatus = input.status;

  if (status === 'finished' && currentPage === 0) {
    currentPage = totalPages;
  } else if (currentPage >= totalPages && status !== 'wishlist') {
    status = 'finished';
  }

  try {
    const { data, error } = await supabase
      .from('books')
      .insert({
        title: input.title,
        author: input.author?.trim() || null,
        category: input.category?.trim() || null,
        total_pages: totalPages,
        current_page: currentPage,
        status,
      })
      .select(BOOK_SELECT_COLUMNS)
      .single<BookItem>();

    if (error || !data) {
      throw new Error(`创建书籍失败: ${error?.message ?? '未知错误'}`);
    }

    return NextResponse.json<CreateBookResponse>({
      ok: true,
      book: data,
    });
  } catch (err) {
    logApiError({
      route: 'POST /api/reading/books',
      status: 500,
      code: 'INTERNAL_ERROR',
      error: err,
    });
    const message = err instanceof Error ? err.message : '添加书籍失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

/**
 * PATCH /api/reading/books — 更新书籍信息或推进阅读进度
 * - 当 current_page 增量 > 0 时，自动调用 recordCompoundActivity 记录阅读战利品并发放 +20 XP
 * - 若推进至 100%（达到 total_pages），自动标记 status = 'finished' 并额外奖励 +50 XP（合计 +70 XP）
 */
export async function PATCH(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('更新阅读进度');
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

  const parsed = patchBookSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '更新书籍参数校验失败',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  const input = parsed.data;

  try {
    const { data: existing, error: fetchError } = await supabase
      .from('books')
      .select(BOOK_SELECT_COLUMNS)
      .eq('id', input.id)
      .maybeSingle<BookItem>();

    if (fetchError) {
      throw new Error(`查询书籍失败: ${fetchError.message}`);
    }
    if (!existing) {
      return NextResponse.json<ApiErrorResponse>(
        { ok: false, error: '未找到指定书籍，可能已被删除', code: 'NOT_FOUND' },
        { status: 404 },
      );
    }

    const nextTotalPages = Math.max(1, input.total_pages ?? existing.total_pages);
    let nextCurrentPage: number;

    if (input.current_page !== undefined) {
      nextCurrentPage = Math.max(0, Math.min(nextTotalPages, input.current_page));
    } else if (input.progress_percent !== undefined) {
      nextCurrentPage = Math.max(
        0,
        Math.min(nextTotalPages, Math.round((input.progress_percent / 100) * nextTotalPages)),
      );
    } else if (input.status === 'finished' && existing.status !== 'finished') {
      nextCurrentPage = nextTotalPages;
    } else {
      nextCurrentPage = Math.max(0, Math.min(nextTotalPages, existing.current_page));
    }

    const deltaPages = nextCurrentPage - existing.current_page;
    const progressPercent = computeBookProgressPercent(nextCurrentPage, nextTotalPages);
    const reached100 = nextCurrentPage >= nextTotalPages;
    const justFinished = deltaPages > 0 && reached100 && existing.status !== 'finished';

    let nextStatus: BookStatus = input.status ?? existing.status;
    if (reached100 && deltaPages > 0) {
      nextStatus = 'finished';
    } else if (deltaPages > 0 && existing.status === 'wishlist' && !input.status) {
      nextStatus = 'reading';
    }

    const updatePayload: Record<string, unknown> = {
      total_pages: nextTotalPages,
      current_page: nextCurrentPage,
      status: nextStatus,
      updated_at: new Date().toISOString(),
    };

    if (input.title !== undefined) {
      updatePayload.title = input.title;
    }
    if (input.author !== undefined) {
      updatePayload.author = input.author?.trim() || null;
    }
    if (input.category !== undefined) {
      updatePayload.category = input.category?.trim() || null;
    }

    const { data: updatedBook, error: updateError } = await supabase
      .from('books')
      .update(updatePayload)
      .eq('id', input.id)
      .select(BOOK_SELECT_COLUMNS)
      .single<BookItem>();

    if (updateError || !updatedBook) {
      throw new Error(`更新书籍失败: ${updateError?.message ?? '未知错误'}`);
    }

    let xpEarned: number | undefined;
    let totalXp: number | undefined;
    let level: number | undefined;
    let previousLevel: number | undefined;
    let levelUp: boolean | undefined;
    let grandSlamTriggered: boolean | undefined;
    let shieldConsumed: boolean | undefined;
    let shieldRemaining: number | undefined;

    if (deltaPages > 0 && !input.skip_activity_log) {
      const baseXp = BOOK_PROGRESS_XP + (justFinished ? BOOK_FINISHED_BONUS_XP : 0);
      const activityTitle = justFinished
        ? `完读《${updatedBook.title}》100% (+${deltaPages}页)`
        : `推进《${updatedBook.title}》至 ${progressPercent}% (+${deltaPages}页)`;
      const lootSummary = justFinished
        ? `完读《${updatedBook.title}》至 100% (+${deltaPages}页，共 ${nextTotalPages} 页，解锁完读奖励 +${BOOK_FINISHED_BONUS_XP} XP)`
        : `推进《${updatedBook.title}》至 ${progressPercent}% (+${deltaPages}页，当前第 ${nextCurrentPage}/${nextTotalPages} 页)`;

      const activity = await recordCompoundActivity({
        supabase,
        pillar: 'reading',
        title: activityTitle,
        lootSummary,
        xp: baseXp,
        focusMinutes: input.focus_minutes,
        rawPayload: {
          source: justFinished ? 'book_finished' : 'book_progress',
          book_id: updatedBook.id,
          book_title: updatedBook.title,
          previous_page: existing.current_page,
          current_page: nextCurrentPage,
          total_pages: nextTotalPages,
          delta_pages: deltaPages,
          progress_percent: progressPercent,
          just_finished: justFinished,
        },
      });

      xpEarned = activity.xpEarned;
      totalXp = activity.totalXp;
      level = activity.level;
      previousLevel = activity.previousLevel;
      levelUp = activity.levelUp;
      grandSlamTriggered = activity.grandSlamTriggered;
      shieldConsumed = activity.shieldConsumed;
      shieldRemaining = activity.shieldRemaining;
    }

    return NextResponse.json<PatchBookExtendedResponse>({
      ok: true,
      book: updatedBook,
      xp_earned: xpEarned,
      total_xp: totalXp,
      level,
      previous_level: previousLevel,
      level_up: levelUp,
      delta_pages: deltaPages,
      progress_percent: progressPercent,
      just_finished: justFinished,
      grand_slam_triggered: grandSlamTriggered,
      shield_consumed: shieldConsumed,
      shield_remaining: shieldRemaining,
    });
  } catch (err) {
    logApiError({
      route: 'PATCH /api/reading/books',
      status: 500,
      code: 'INTERNAL_ERROR',
      error: err,
    });
    const message = err instanceof Error ? err.message : '更新书籍进度失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/reading/books — 删除书架中的指定书籍（支持 ?id= 或 JSON body { id }）
 */
export async function DELETE(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('删除书籍');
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
      { ok: false, error: '请提供有效的书籍 ID', code: 'VALIDATION_ERROR' },
      { status: 400 },
    );
  }

  try {
    const { data, error } = await supabase
      .from('books')
      .delete()
      .eq('id', parsedId.data)
      .select('id')
      .maybeSingle<{ id: string }>();

    if (error) {
      throw new Error(`删除书籍失败: ${error.message}`);
    }
    if (!data) {
      return NextResponse.json<ApiErrorResponse>(
        { ok: false, error: '未找到指定书籍', code: 'NOT_FOUND' },
        { status: 404 },
      );
    }

    return NextResponse.json<DeleteBookResponse>({
      ok: true,
      id: data.id,
    });
  } catch (err) {
    logApiError({
      route: 'DELETE /api/reading/books',
      status: 500,
      code: 'INTERNAL_ERROR',
      error: err,
    });
    const message = err instanceof Error ? err.message : '删除书籍失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
