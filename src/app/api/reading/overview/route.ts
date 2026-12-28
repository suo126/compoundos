import { NextResponse, type NextRequest } from 'next/server';
import type {
  ApiErrorResponse,
  BookItem,
  DailyLogRecord,
  ReadingInboxItem,
} from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import { getSupabaseClient } from '@/lib/supabase';
import {
  extractBookChaptersFromLogs,
  extractMentalModelFromLog,
  isInternalReadingMicroLog,
  sortBookshelf,
  type ReadingOverviewResponse,
} from '@/lib/reading-domain';

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    (error.message?.includes('does not exist') ?? false) ||
    (error.message?.includes('Could not find the table') ?? false)
  );
}

/**
 * GET /api/reading/overview — 一次性返回阅读与思维栏目三块数据：
 * 1. books：书架列表（在读置顶，按 updated_at 倒序）
 * 2. inbox：未处理的 reading_inbox 闪记列表（及已处理数量）
 * 3. models：从 daily_logs 筛选 pillar IN ('reading', 'thinking') 的历史思维模型与书籍推文卡片
 */
export async function GET(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return NextResponse.json<ReadingOverviewResponse>({
      ok: true,
      books: [],
      inbox: [],
      unprocessed_inbox_count: 0,
      processed_inbox_count: 0,
      models: [],
      book_chapters: {},
      configured: false,
      warning:
        'Supabase 环境变量尚未配置，当前展示空状态预览。请在 .env.local 填写 SUPABASE_URL 与 SUPABASE_SERVICE_ROLE_KEY。',
    });
  }

  try {
    const [booksRes, inboxRes, processedCountRes, logsRes] = await Promise.all([
      supabase
        .from('books')
        .select(
          'id, title, author, category, total_pages, current_page, status, updated_at, created_at',
        )
        .order('updated_at', { ascending: false })
        .limit(100),
      supabase
        .from('reading_inbox')
        .select('id, source_type, source_title, content, processed, created_at')
        .eq('processed', false)
        .order('created_at', { ascending: false })
        .limit(200),
      supabase
        .from('reading_inbox')
        .select('id', { count: 'exact', head: true })
        .eq('processed', true),
      supabase
        .from('daily_logs')
        .select(
          'id, log_date, pillar, title, loot_summary, xp_earned, notion_url, doc_ref, raw_payload, created_at',
        )
        .in('pillar', ['reading', 'thinking'])
        .order('created_at', { ascending: false })
        .limit(120),
    ]);

    const warnings: string[] = [];

    let books: BookItem[] = [];
    if (booksRes.error) {
      if (isMissingTableError(booksRes.error)) {
        warnings.push('books 表尚未创建，请先在 Supabase 执行 supabase/migration_v2.sql');
      } else {
        throw new Error(`读取书架失败: ${booksRes.error.message}`);
      }
    } else {
      books = sortBookshelf((booksRes.data ?? []) as BookItem[]);
    }

    let inbox: ReadingInboxItem[] = [];
    let processedInboxCount = 0;
    if (inboxRes.error) {
      if (isMissingTableError(inboxRes.error)) {
        warnings.push(
          'reading_inbox 表尚未创建，请先在 Supabase 执行 supabase/migration_v2.sql',
        );
      } else {
        throw new Error(`读取闪记箱失败: ${inboxRes.error.message}`);
      }
    } else {
      inbox = (inboxRes.data ?? []) as ReadingInboxItem[];
      processedInboxCount = processedCountRes.count ?? 0;
    }

    if (logsRes.error) {
      throw new Error(`读取历史思维模型失败: ${logsRes.error.message}`);
    }

    const rawLogs = (logsRes.data ?? []) as DailyLogRecord[];
    const bookChapters = extractBookChaptersFromLogs(rawLogs, books);
    const models = rawLogs
      .filter((row) => !isInternalReadingMicroLog(row))
      .map((row) => extractMentalModelFromLog(row));

    return NextResponse.json<ReadingOverviewResponse>({
      ok: true,
      books,
      inbox,
      unprocessed_inbox_count: inbox.length,
      processed_inbox_count: processedInboxCount,
      models,
      book_chapters: bookChapters,
      configured: true,
      warning: warnings.length > 0 ? warnings.join('；') : null,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '加载阅读与思维数据失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
