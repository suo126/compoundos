import { NextResponse, type NextRequest } from 'next/server';
import type { ApiErrorResponse, VocabCard, VocabDeckKey } from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import {
  getSupabaseClient,
  getTodayDateString,
  supabaseNotConfiguredResponse,
} from '@/lib/supabase';
import { buildAnkiCsv, isVocabDeckKey } from '@/components/english/vocab-utils';

function normalizeVocabCard(row: Record<string, unknown>): VocabCard {
  const rawDeck = String(row.deck ?? 'daily');
  const deck: VocabDeckKey = isVocabDeckKey(rawDeck) ? rawDeck : 'daily';
  const stageNum = Number(row.stage);
  return {
    id: String(row.id),
    deck,
    word: String(row.word ?? '').trim(),
    phonetic: typeof row.phonetic === 'string' && row.phonetic.trim() ? row.phonetic.trim() : null,
    meaning: typeof row.meaning === 'string' && row.meaning.trim() ? row.meaning.trim() : null,
    example: typeof row.example === 'string' && row.example.trim() ? row.example.trim() : null,
    stage: Number.isFinite(stageNum) && stageNum >= 0 ? Math.floor(stageNum) : 0,
    next_review_date: String(row.next_review_date ?? '').slice(0, 10),
    created_at: String(row.created_at ?? ''),
  };
}

/**
 * GET /api/vocab/export?deck=cet4 | coding | tweet | daily | all
 * 生成带 UTF-8 BOM 的标准 Anki 可直接导入 CSV（列：Front,Back,Tags），
 * 设置 Content-Disposition: attachment 触发浏览器直接下载。
 */
export async function GET(request: NextRequest) {
  const authError = requireAuth(request);
  if (authError) return authError;

  const { searchParams } = new URL(request.url);
  const deckParam = (searchParams.get('deck') ?? 'all').trim().toLowerCase();

  if (deckParam !== 'all' && !isVocabDeckKey(deckParam)) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: `无效的导出词库参数 "${deckParam}"，仅支持 cet4、coding、tweet、daily 或 all`,
        code: 'VALIDATION_ERROR',
      },
      { status: 400 },
    );
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('导出 Anki 词库 CSV');
  }

  try {
    let query = supabase
      .from('vocab_cards')
      .select('id, deck, word, phonetic, meaning, example, stage, next_review_date, created_at')
      .order('deck', { ascending: true })
      .order('created_at', { ascending: true })
      .range(0, 9999);

    if (deckParam !== 'all') {
      query = query.eq('deck', deckParam);
    }

    const { data, error } = await query;

    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205') {
        return NextResponse.json<ApiErrorResponse>(
          {
            ok: false,
            error:
              '数据库尚未初始化 vocab_cards 表，请先在 Supabase SQL Editor 执行 supabase/migration_v2.sql。',
            code: 'MIGRATION_REQUIRED',
          },
          { status: 503 },
        );
      }
      throw new Error(`查询导出词库失败: ${error.message}`);
    }

    const cards = (data ?? []).map((row) =>
      normalizeVocabCard(row as Record<string, unknown>),
    );
    const csvContent = buildAnkiCsv(cards);
    const today = getTodayDateString();
    const filename = `compoundos-anki-${deckParam}-${today}.csv`;

    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
        'X-Vocab-Export-Count': String(cards.length),
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '导出 Anki CSV 失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
