import type { NextRequest } from 'next/server';
import { handleGetVocabDecks } from '@/lib/vocab-decks-service';

/**
 * GET /api/vocab/decks
 * 返回 4 个固定词库（cet4 / coding / tweet / daily）的统计摘要及筛选后的词卡列表。
 */
export async function GET(request: NextRequest) {
  return handleGetVocabDecks(request);
}
