import { NextResponse, type NextRequest } from 'next/server';
import type { ApiErrorResponse, VocabCard, VocabDeckKey } from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import {
  fetchAllRowsPaginated,
  getSupabaseClient,
  getTodayDateString,
} from '@/lib/supabase';
import {
  MASTERED_STAGE_THRESHOLD,
  VOCAB_DECK_META,
  VOCAB_DECK_ORDER,
  isVocabDeckKey,
  type GetVocabDecksResponse,
  type VocabDeckSummary,
} from '@/lib/vocab-utils';

export function normalizeVocabCard(row: Record<string, unknown>): VocabCard {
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

function buildEmptyResponse(today: string, warning?: string): GetVocabDecksResponse {
  const deck_stats = {} as GetVocabDecksResponse['deck_stats'];
  const decks: VocabDeckSummary[] = VOCAB_DECK_ORDER.map((key) => {
    const meta = VOCAB_DECK_META[key];
    deck_stats[key] = { total: 0, due: 0, mastered: 0, learning: 0 };
    return {
      key,
      name: meta.name,
      full_name: meta.fullName,
      badge: meta.badge,
      description: meta.description,
      total: 0,
      due: 0,
      mastered: 0,
      learning: 0,
      mastery_percent: 0,
    };
  });

  return {
    ok: true,
    today,
    decks,
    deck_stats,
    cards: [],
    due_count: 0,
    total_count: 0,
    mastered_count: 0,
    filtered_count: 0,
    ...(warning ? { configured: false, warning } : {}),
  };
}

function isMissingVocabCardsTableError(error: { code?: string; message?: string }): boolean {
  const code = error.code ?? '';
  const msg = error.message ?? '';
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    /relation .*vocab_cards.* does not exist/i.test(msg) ||
    /could not find the table .*vocab_cards/i.test(msg)
  );
}

/**
 * 共享查询逻辑（供 /api/vocab/decks 与 /api/vocab/cards GET 复用，分页突破 PostgREST 1000 行截断）。
 */
export async function handleGetVocabDecks(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const { searchParams } = new URL(request.url);
  const deckParam = searchParams.get('deck')?.trim().toLowerCase() || 'all';
  if (deckParam !== 'all' && !isVocabDeckKey(deckParam)) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: `无效的词库标识 "${deckParam}"，仅支持 cet4、coding、tweet、daily 或 all`,
        code: 'VALIDATION_ERROR',
      },
      { status: 400 },
    );
  }

  const dueOnlyParam = (searchParams.get('dueOnly') ?? '').trim().toLowerCase();
  const dueOnly = dueOnlyParam === 'true' || dueOnlyParam === '1';

  const queryText = (searchParams.get('q') ?? searchParams.get('search') ?? '')
    .trim()
    .toLowerCase();

  const limitParam = searchParams.get('limit')?.trim();
  const limitRaw = limitParam ? Number(limitParam) : 500;
  const limit = Number.isFinite(limitRaw)
    ? Math.max(1, Math.min(2000, Math.floor(limitRaw)))
    : 500;

  const today = getTodayDateString();
  const supabase = getSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      buildEmptyResponse(
        today,
        'Supabase 环境变量尚未配置，英语分池词库当前返回空数据。',
      ),
    );
  }

  try {
    const pagedRes = await fetchAllRowsPaginated<Record<string, unknown>>(
      (from, to) =>
        supabase
          .from('vocab_cards')
          .select('id, deck, word, phonetic, meaning, example, stage, next_review_date, created_at')
          .order('next_review_date', { ascending: true })
          .order('stage', { ascending: true })
          .order('created_at', { ascending: false })
          .range(from, to),
      { maxRows: 10_000 },
    );

    if (pagedRes.error) {
      if (isMissingVocabCardsTableError(pagedRes.error)) {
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
      throw new Error(`查询 vocab_cards 失败: ${pagedRes.error.message}`);
    }

    const allCards: VocabCard[] = pagedRes.rows.map((row) => normalizeVocabCard(row));

    const counters: Record<
      VocabDeckKey,
      { total: number; due: number; mastered: number; learning: number }
    > = {
      cet4: { total: 0, due: 0, mastered: 0, learning: 0 },
      coding: { total: 0, due: 0, mastered: 0, learning: 0 },
      tweet: { total: 0, due: 0, mastered: 0, learning: 0 },
      daily: { total: 0, due: 0, mastered: 0, learning: 0 },
    };

    let globalDue = 0;
    let globalMastered = 0;

    for (const card of allCards) {
      const stat = counters[card.deck];
      stat.total += 1;

      const isDue = !card.next_review_date || card.next_review_date <= today;
      if (isDue) {
        stat.due += 1;
        globalDue += 1;
      }

      if (card.stage >= MASTERED_STAGE_THRESHOLD) {
        stat.mastered += 1;
        globalMastered += 1;
      } else if (card.stage > 0) {
        stat.learning += 1;
      }
    }

    const decks: VocabDeckSummary[] = VOCAB_DECK_ORDER.map((key) => {
      const meta = VOCAB_DECK_META[key];
      const c = counters[key];
      const masteryPercent =
        c.total > 0 ? Math.round((c.mastered / c.total) * 100) : 0;
      return {
        key,
        name: meta.name,
        full_name: meta.fullName,
        badge: meta.badge,
        description: meta.description,
        total: c.total,
        due: c.due,
        mastered: c.mastered,
        learning: c.learning,
        mastery_percent: masteryPercent,
      };
    });

    const filteredCards = allCards.filter((card) => {
      if (deckParam !== 'all' && card.deck !== deckParam) {
        return false;
      }
      if (dueOnly && card.next_review_date && card.next_review_date > today) {
        return false;
      }
      if (queryText) {
        const haystack = [
          card.word,
          card.phonetic ?? '',
          card.meaning ?? '',
          card.example ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(queryText)) {
          return false;
        }
      }
      return true;
    });

    const response: GetVocabDecksResponse = {
      ok: true,
      today,
      decks,
      deck_stats: counters,
      cards: filteredCards.slice(0, limit),
      due_count: globalDue,
      total_count: allCards.length,
      mastered_count: globalMastered,
      filtered_count: filteredCards.length,
    };

    return NextResponse.json(response);
  } catch (err) {
    console.error('[vocab/decks:GET] internal error:', err);
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '加载英语分池词库失败，请稍后重试', code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
