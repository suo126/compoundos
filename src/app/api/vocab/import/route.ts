import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type {
  ApiErrorResponse,
  GetVocabResponse,
  VocabImportItem,
  VocabImportResponse,
  VocabQueueRecord,
} from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import { parseVocabRawText } from '@/lib/parser';
import { fetchAllRowsPaginated, getSupabaseClient, supabaseNotConfiguredResponse } from '@/lib/supabase';

const vocabItemSchema = z.object({
  word: z.string().trim().min(1, '生词不能为空').max(200),
  note: z.string().trim().max(500).nullable().optional(),
});

const vocabImportBodySchema = z
  .object({
    items: z.array(vocabItemSchema).max(500, '单次最多导入 500 条生词').optional(),
    raw_text: z.string().max(100_000, '导入文本超过 100KB 上限').optional(),
  })
  .refine(
    (data) =>
      (Array.isArray(data.items) && data.items.length > 0) ||
      (typeof data.raw_text === 'string' && data.raw_text.trim().length > 0),
    { message: '请提供 items 数组或 raw_text 生词文本' },
  );

/**
 * GET /api/vocab/import — 查询生词队列（默认返回未练习的前 10 个词，供前端注入英语提示词）
 */
export async function GET(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    const fallback: GetVocabResponse & { configured: boolean; warning: string } = {
      ok: true,
      items: [],
      pending_count: 0,
      total_count: 0,
      configured: false,
      warning: 'Supabase 环境变量未配置，生词队列当前返回空列表。',
    };
    return NextResponse.json(fallback);
  }

  const { searchParams } = new URL(request.url);
  const practicedParam = (searchParams.get('practiced') ?? 'false').toLowerCase();
  const limitParam = searchParams.get('limit')?.trim();
  const limitRaw = limitParam ? Number(limitParam) : 20;
  const limit = Number.isFinite(limitRaw)
    ? Math.max(1, Math.min(100, Math.floor(limitRaw)))
    : 20;

  try {
    let listQuery = supabase
      .from('vocab_queue')
      .select('id, word, note, practiced, created_at')
      .order('created_at', { ascending: true })
      .limit(limit);

    if (practicedParam === 'true') {
      listQuery = listQuery.eq('practiced', true);
    } else if (practicedParam !== 'all') {
      listQuery = listQuery.eq('practiced', false);
    }

    const [itemsRes, pendingCountRes, totalCountRes] = await Promise.all([
      listQuery,
      supabase
        .from('vocab_queue')
        .select('id', { count: 'exact', head: true })
        .eq('practiced', false),
      supabase.from('vocab_queue').select('id', { count: 'exact', head: true }),
    ]);

    if (itemsRes.error) {
      throw new Error(`查询生词队列失败: ${itemsRes.error.message}`);
    }

    return NextResponse.json<GetVocabResponse>({
      ok: true,
      items: (itemsRes.data ?? []) as VocabQueueRecord[],
      pending_count: pendingCountRes.count ?? 0,
      total_count: totalCountRes.count ?? 0,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '读取生词队列失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

/**
 * POST /api/vocab/import — 批量导入生词（支持结构化 items 或换行/逗号/CSV 文本，自动按小写去重）
 */
export async function POST(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('导入生词队列');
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

  const parsed = vocabImportBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '生词导入参数校验失败',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  // 合并 items 与 raw_text 解析结果，并在请求批次内按小写去重
  const combined: VocabImportItem[] = [];
  if (parsed.data.items) {
    combined.push(...parsed.data.items);
  }
  if (parsed.data.raw_text) {
    combined.push(...parseVocabRawText(parsed.data.raw_text));
  }

  const dedupedBatch: VocabImportItem[] = [];
  const batchSeen = new Set<string>();
  let skippedCount = 0;

  for (const item of combined) {
    const cleanWord = item.word.trim();
    if (!cleanWord) continue;
    const key = cleanWord.toLowerCase();
    if (batchSeen.has(key)) {
      skippedCount += 1;
      continue;
    }
    batchSeen.add(key);
    dedupedBatch.push({
      word: cleanWord,
      note: item.note?.trim() || null,
    });
  }

  if (dedupedBatch.length === 0) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '未解析到任何有效生词，请检查输入格式',
        code: 'VALIDATION_ERROR',
      },
      { status: 400 },
    );
  }

  try {
    // 分页预查库内已有生词（突破 PostgREST 1000 行隐式截断），避免触发 unique 表达式索引报错
    const existingRes = await fetchAllRowsPaginated<{ word: string }>(
      (from, to) => supabase.from('vocab_queue').select('word').range(from, to),
      { maxRows: 10_000 },
    );

    if (existingRes.error) {
      throw new Error(`检查已有生词失败: ${existingRes.error.message}`);
    }

    const existingSet = new Set(
      existingRes.rows
        .map((r) => (typeof r.word === 'string' ? r.word.trim().toLowerCase() : ''))
        .filter(Boolean),
    );

    const toInsert: Array<{ word: string; note: string | null; practiced: boolean }> = [];
    for (const item of dedupedBatch) {
      if (existingSet.has(item.word.toLowerCase())) {
        skippedCount += 1;
      } else {
        toInsert.push({
          word: item.word,
          note: item.note ?? null,
          practiced: false,
        });
      }
    }

    let insertedItems: VocabQueueRecord[] = [];
    if (toInsert.length > 0) {
      const { data: inserted, error: insertError } = await supabase
        .from('vocab_queue')
        .insert(toInsert)
        .select('id, word, note, practiced, created_at');

      if (insertError) {
        // 并发写入竞争兜底：逐条插入跳过唯一冲突
        if (insertError.code === '23505') {
          for (const row of toInsert) {
            const singleRes = await supabase
              .from('vocab_queue')
              .insert(row)
              .select('id, word, note, practiced, created_at')
              .single<VocabQueueRecord>();
            if (singleRes.data) {
              insertedItems.push(singleRes.data);
            } else {
              skippedCount += 1;
            }
          }
        } else {
          throw new Error(`写入生词队列失败: ${insertError.message}`);
        }
      } else {
        insertedItems = (inserted ?? []) as VocabQueueRecord[];
      }
    }

    return NextResponse.json<VocabImportResponse>({
      ok: true,
      inserted_count: insertedItems.length,
      skipped_count: skippedCount,
      items: insertedItems,
    });
  } catch (err) {
    console.error('[vocab/import:POST] internal error:', err);
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '导入生词失败，请稍后重试', code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
