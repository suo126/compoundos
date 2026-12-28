import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type {
  ApiErrorResponse,
  CreateVocabCardsResponse,
  DeleteVocabCardResponse,
  VocabCard,
  VocabDeckKey,
} from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import {
  getSupabaseClient,
  getTodayDateString,
  supabaseNotConfiguredResponse,
} from '@/lib/supabase';
import {
  isVocabDeckKey,
  parseVocabCardsRawText,
} from '@/lib/vocab-utils';
import { handleGetVocabDecks } from '@/lib/vocab-decks-service';

const deckEnumSchema = z.enum(['cet4', 'coding', 'tweet', 'daily'], {
  error: 'deck 必须是 cet4、coding、tweet 或 daily',
});

const singleCardInputSchema = z.object({
  word: z.string().trim().min(1, '单词不能为空').max(160, '单词长度不能超过 160 字符'),
  phonetic: z.string().trim().max(120).nullable().optional(),
  meaning: z.string().trim().max(500).nullable().optional(),
  example: z.string().trim().max(600).nullable().optional(),
  deck: deckEnumSchema.optional(),
});

const postVocabCardsSchema = z
  .object({
    deck: deckEnumSchema.optional().default('daily'),
    /** 单条添加便捷字段 */
    word: z.string().trim().min(1, '单词不能为空').max(160).optional(),
    phonetic: z.string().trim().max(120).nullable().optional(),
    meaning: z.string().trim().max(500).nullable().optional(),
    example: z.string().trim().max(600).nullable().optional(),
    /** 结构化批量添加 */
    cards: z.array(singleCardInputSchema).max(500, '单次最多导入 500 个词条').optional(),
    /** 文本批量粘贴导入（支持 word - meaning / CSV / Tab / 纯单词列表） */
    raw_text: z.string().max(100_000, '粘贴文本过长，请分批导入').optional(),
  })
  .refine(
    (data) =>
      (typeof data.word === 'string' && data.word.trim().length > 0) ||
      (Array.isArray(data.cards) && data.cards.length > 0) ||
      (typeof data.raw_text === 'string' && data.raw_text.trim().length > 0),
    { message: '请提供 word、cards 数组或 raw_text 批量文本中的至少一项' },
  );

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
 * GET /api/vocab/cards — 兼容契约别名，复用 /api/vocab/decks 查询逻辑
 */
export async function GET(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;
  return handleGetVocabDecks(request);
}

/**
 * POST /api/vocab/cards — 支持单条添加或批量粘贴导入，自动按 (deck, lower(word)) 去重入库
 */
export async function POST(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('添加词汇卡片');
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

  const parsed = postVocabCardsSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '词汇卡片参数校验失败',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  const defaultDeck: VocabDeckKey = parsed.data.deck;
  const candidateItems: Array<{
    deck: VocabDeckKey;
    word: string;
    phonetic: string | null;
    meaning: string | null;
    example: string | null;
  }> = [];

  if (parsed.data.word) {
    candidateItems.push({
      deck: defaultDeck,
      word: parsed.data.word.trim(),
      phonetic: parsed.data.phonetic?.trim() || null,
      meaning: parsed.data.meaning?.trim() || null,
      example: parsed.data.example?.trim() || null,
    });
  }

  if (parsed.data.cards && parsed.data.cards.length > 0) {
    for (const item of parsed.data.cards) {
      candidateItems.push({
        deck: item.deck ?? defaultDeck,
        word: item.word.trim(),
        phonetic: item.phonetic?.trim() || null,
        meaning: item.meaning?.trim() || null,
        example: item.example?.trim() || null,
      });
    }
  }

  if (parsed.data.raw_text && parsed.data.raw_text.trim().length > 0) {
    const parsedFromText = parseVocabCardsRawText(parsed.data.raw_text);
    for (const item of parsedFromText) {
      candidateItems.push({
        deck: defaultDeck,
        word: item.word,
        phonetic: item.phonetic,
        meaning: item.meaning,
        example: item.example,
      });
    }
  }

  // Batch-level case-insensitive dedupe per deck
  const batchSeen = new Set<string>();
  const dedupedBatch: typeof candidateItems = [];
  let skippedCount = 0;

  for (const item of candidateItems) {
    const cleanWord = item.word.trim();
    if (!cleanWord) continue;
    const key = `${item.deck}::${cleanWord.toLowerCase()}`;
    if (batchSeen.has(key)) {
      skippedCount += 1;
      continue;
    }
    batchSeen.add(key);
    dedupedBatch.push({
      ...item,
      word: cleanWord,
    });
  }

  if (dedupedBatch.length === 0) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '未解析到任何有效词条，请检查粘贴格式（例如 word - 释义 或 每行一个单词）',
        code: 'VALIDATION_ERROR',
      },
      { status: 400 },
    );
  }

  const targetDecks = Array.from(new Set(dedupedBatch.map((item) => item.deck)));
  const today = getTodayDateString();

  try {
    // Pre-fetch existing words in affected deck(s) for clean deduplication
    const { data: existingRows, error: existingError } = await supabase
      .from('vocab_cards')
      .select('deck, word')
      .in('deck', targetDecks)
      .range(0, 9999);

    if (existingError) {
      if (existingError.code === '42P01' || existingError.code === 'PGRST205') {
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
      throw new Error(`检查已有词汇失败: ${existingError.message}`);
    }

    const existingSet = new Set<string>();
    for (const row of existingRows ?? []) {
      const deckVal = typeof row.deck === 'string' ? row.deck.trim() : '';
      const wordVal = typeof row.word === 'string' ? row.word.trim().toLowerCase() : '';
      if (deckVal && wordVal) {
        existingSet.add(`${deckVal}::${wordVal}`);
      }
    }

    const toInsert: Array<{
      deck: VocabDeckKey;
      word: string;
      phonetic: string | null;
      meaning: string | null;
      example: string | null;
      stage: number;
      next_review_date: string;
    }> = [];

    for (const item of dedupedBatch) {
      const key = `${item.deck}::${item.word.toLowerCase()}`;
      if (existingSet.has(key)) {
        skippedCount += 1;
      } else {
        toInsert.push({
          deck: item.deck,
          word: item.word,
          phonetic: item.phonetic,
          meaning: item.meaning,
          example: item.example,
          stage: 0,
          next_review_date: today,
        });
      }
    }

    let insertedCards: VocabCard[] = [];
    if (toInsert.length > 0) {
      const { data: inserted, error: insertError } = await supabase
        .from('vocab_cards')
        .insert(toInsert)
        .select('id, deck, word, phonetic, meaning, example, stage, next_review_date, created_at');

      if (insertError) {
        throw new Error(`写入 vocab_cards 失败: ${insertError.message}`);
      }

      insertedCards = (inserted ?? []).map((row) =>
        normalizeVocabCard(row as Record<string, unknown>),
      );
    }

    return NextResponse.json<CreateVocabCardsResponse>({
      ok: true,
      inserted_count: insertedCards.length,
      skipped_count: skippedCount,
      cards: insertedCards,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '导入词汇卡片失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/vocab/cards — 删除误录词条（支持 ?id=<uuid> 或 JSON body { id }）
 */
export async function DELETE(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('删除词汇卡片');
  }

  const { searchParams } = new URL(request.url);
  let id = searchParams.get('id')?.trim() ?? '';

  if (!id) {
    try {
      const body = (await request.json()) as { id?: unknown } | null;
      if (body && typeof body.id === 'string') {
        id = body.id.trim();
      }
    } catch {
      // No JSON body provided; handled by validation below
    }
  }

  if (!id || !UUID_REGEX.test(id)) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '请提供有效的词汇卡片 id（UUID 格式）',
        code: 'VALIDATION_ERROR',
      },
      { status: 400 },
    );
  }

  try {
    const { data, error } = await supabase
      .from('vocab_cards')
      .delete()
      .eq('id', id)
      .select('id')
      .maybeSingle<{ id: string }>();

    if (error) {
      throw new Error(`删除词汇卡片失败: ${error.message}`);
    }

    if (!data) {
      return NextResponse.json<ApiErrorResponse>(
        {
          ok: false,
          error: '未找到指定词汇卡片或已被删除',
          code: 'NOT_FOUND',
        },
        { status: 404 },
      );
    }

    return NextResponse.json<DeleteVocabCardResponse>({
      ok: true,
      id: data.id,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '删除词汇卡片失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
