import { z } from 'zod';

/**
 * Pure per-table Zod schemas & deduplication helpers for /api/settings/backup.
 * Enforces column allowlists, HTTP(S) URL safety, and vocab_queue normalized dedup.
 */

function sanitizeBackupHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      !parsed.username &&
      !parsed.password &&
      Boolean(parsed.hostname)
    ) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export const MAX_BACKUP_BYTES = 15 * 1024 * 1024;

const FORBIDDEN_SETTINGS_KEY_PREFIXES = ['auth_pin_rl:'];
const FORBIDDEN_SETTINGS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const uuidSchema = z.string().uuid();
const dateStrSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const isoTsSchema = z.string().min(8).max(64);
const pillarSchema = z.enum(['english', 'coding', 'reading', 'thinking', 'fitness']);

const safeOptionalHttpUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .nullable()
  .optional()
  .refine(
    (v) => v === null || v === undefined || v === '' || sanitizeBackupHttpUrl(v) !== null,
    { message: '仅允许 http:// 或 https:// 链接' },
  )
  .transform((v) => {
    if (v === null || v === undefined || v === '') return null;
    return sanitizeBackupHttpUrl(v);
  });

const appSettingRowSchema = z
  .object({
    key: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .refine(
        (k) =>
          !FORBIDDEN_SETTINGS_KEYS.has(k) &&
          !FORBIDDEN_SETTINGS_KEY_PREFIXES.some((p) => k.startsWith(p)),
        { message: '非法的 app_settings 键名' },
      ),
    value: z.string().max(500_000),
    updated_at: isoTsSchema.optional(),
  })
  .strip();

const userStatsRowSchema = z
  .object({
    id: z.literal(1),
    total_xp: z.number().int().min(0).max(100_000_000),
    current_streak: z.number().int().min(0).max(50_000),
    best_streak: z.number().int().min(0).max(50_000),
    shield_remaining: z.number().int().min(0).max(10),
    last_perfect_date: dateStrSchema.nullable().optional(),
    updated_at: isoTsSchema.optional(),
  })
  .strip();

const dailyLogRowSchema = z
  .object({
    id: uuidSchema,
    log_date: dateStrSchema,
    pillar: pillarSchema,
    title: z.string().max(300),
    loot_summary: z.string().max(2000),
    xp_earned: z.number().int().min(0).max(10_000),
    notion_url: safeOptionalHttpUrlSchema,
    doc_ref: safeOptionalHttpUrlSchema,
    raw_payload: z.record(z.string(), z.unknown()).optional(),
    idempotency_key: z.string().max(128).nullable().optional(),
    created_at: isoTsSchema.optional(),
  })
  .strip();

const focusSessionRowSchema = z
  .object({
    id: uuidSchema,
    pillar: pillarSchema,
    duration_minutes: z.number().int().min(1).max(600),
    xp_earned: z.number().int().min(0).max(10_000),
    idempotency_key: z.string().max(128).nullable().optional(),
    created_at: isoTsSchema.optional(),
  })
  .strip();

const vocabQueueRowSchema = z
  .object({
    id: uuidSchema,
    word: z.string().trim().min(1).max(200),
    note: z.string().max(1000).nullable().optional(),
    practiced: z.boolean().default(false),
    created_at: isoTsSchema.optional(),
  })
  .strip();

const vocabCardRowSchema = z
  .object({
    id: uuidSchema,
    deck: z.string().trim().min(1).max(100),
    word: z.string().trim().min(1).max(200),
    phonetic: z.string().max(200).nullable().optional(),
    meaning: z.string().max(2000),
    example: z.string().max(2000).nullable().optional(),
    note: z.string().max(2000).nullable().optional(),
    stage: z.number().int().min(0).max(20).optional(),
    next_review_date: dateStrSchema.nullable().optional(),
    review_count: z.number().int().min(0).max(100_000).optional(),
    lapse_count: z.number().int().min(0).max(100_000).optional(),
    fsrs_stability: z.number().min(0).max(100_000).nullable().optional(),
    fsrs_difficulty: z.number().min(0).max(20).nullable().optional(),
    last_reviewed_at: isoTsSchema.nullable().optional(),
    created_at: isoTsSchema.optional(),
    updated_at: isoTsSchema.optional(),
  })
  .strip();

const codingMilestoneRowSchema = z
  .object({
    id: uuidSchema,
    phase: z.string().trim().min(1).max(120),
    title: z.string().trim().min(1).max(300),
    description: z.string().max(4000).nullable().optional(),
    status: z.enum(['todo', 'in_progress', 'done']),
    sort_order: z.number().int().min(0).max(100_000),
    source_url: safeOptionalHttpUrlSchema,
    completed_at: isoTsSchema.nullable().optional(),
    created_at: isoTsSchema.optional(),
    updated_at: isoTsSchema.optional(),
  })
  .strip();

const bookRowSchema = z
  .object({
    id: uuidSchema,
    title: z.string().trim().min(1).max(300),
    author: z.string().max(200).nullable().optional(),
    status: z.enum(['reading', 'finished', 'wishlist', 'paused']),
    total_pages: z.number().int().min(0).max(50_000).nullable().optional(),
    current_page: z.number().int().min(0).max(50_000).nullable().optional(),
    rating: z.number().int().min(1).max(5).nullable().optional(),
    category: z.string().max(100).nullable().optional(),
    notes: z.string().max(20_000).nullable().optional(),
    finished_at: isoTsSchema.nullable().optional(),
    created_at: isoTsSchema.optional(),
    updated_at: isoTsSchema.optional(),
  })
  .strip();

const readingInboxRowSchema = z
  .object({
    id: uuidSchema,
    source_type: z.string().trim().min(1).max(60),
    source_title: z.string().max(300).nullable().optional(),
    book_id: uuidSchema.nullable().optional(),
    chapter: z.string().max(200).nullable().optional(),
    quote: z.string().max(10_000),
    thought: z.string().max(10_000).nullable().optional(),
    tags: z.array(z.string().max(64)).max(30).optional(),
    status: z.string().max(40).optional(),
    source_url: safeOptionalHttpUrlSchema,
    created_at: isoTsSchema.optional(),
    updated_at: isoTsSchema.optional(),
  })
  .strip();

const workoutLogRowSchema = z
  .object({
    id: uuidSchema,
    log_date: dateStrSchema,
    exercise_name: z.string().trim().min(1).max(120),
    split_type: z.string().max(60).nullable().optional(),
    weight_kg: z.number().min(0).max(1000),
    reps: z.number().int().min(1).max(1000),
    sets: z.number().int().min(1).max(100).optional(),
    rpe: z.number().min(1).max(10).nullable().optional(),
    estimated_1rm: z.number().min(0).max(2000).nullable().optional(),
    is_pr: z.boolean().optional(),
    notes: z.string().max(2000).nullable().optional(),
    created_at: isoTsSchema.optional(),
  })
  .strip();

const fitnessDailyRowSchema = z
  .object({
    log_date: dateStrSchema,
    bodyweight_kg: z.number().min(20).max(300).nullable().optional(),
    protein_taken: z.boolean().optional(),
    creatine_taken: z.boolean().optional(),
    split_type: z.string().max(60).nullable().optional(),
    supplement_bonus_awarded: z.boolean().optional(),
    updated_at: isoTsSchema.optional(),
  })
  .strip();

const weeklyCommitmentRowSchema = z
  .object({
    id: uuidSchema,
    week_key: z.string().trim().min(1).max(40),
    pillar: pillarSchema.nullable().optional(),
    trigger_if: z.string().trim().min(1).max(500),
    action_then: z.string().trim().min(1).max(500),
    completed: z.boolean().optional(),
    completed_at: isoTsSchema.nullable().optional(),
    created_at: isoTsSchema.optional(),
    updated_at: isoTsSchema.optional(),
  })
  .strip();

export const restoreRequestSchema = z.object({
  dry_run: z.boolean().optional().default(true),
  data: z.object({
    app_settings: z.array(appSettingRowSchema).max(2500).optional(),
    user_stats: z.array(userStatsRowSchema).max(1).optional(),
    daily_logs: z.array(dailyLogRowSchema).max(10_000).optional(),
    focus_sessions: z.array(focusSessionRowSchema).max(10_000).optional(),
    vocab_queue: z.array(vocabQueueRowSchema).max(10_000).optional(),
    vocab_cards: z.array(vocabCardRowSchema).max(10_000).optional(),
    coding_milestones: z.array(codingMilestoneRowSchema).max(1000).optional(),
    books: z.array(bookRowSchema).max(2000).optional(),
    reading_inbox: z.array(readingInboxRowSchema).max(5000).optional(),
    workout_logs: z.array(workoutLogRowSchema).max(10_000).optional(),
    fitness_daily: z.array(fitnessDailyRowSchema).max(4000).optional(),
    weekly_commitments: z.array(weeklyCommitmentRowSchema).max(2000).optional(),
  }),
});

export type VocabQueueRestoreRow = z.infer<typeof vocabQueueRowSchema>;

/**
 * 在恢复 vocab_queue 前按 lower(trim(word)) 去重，并将已存在单词映射到库内原 UUID，
 * 避免 onConflict: 'id' 触发 uq_vocab_queue_word_normalized (23505) 中断整批恢复。
 */
export function deduplicateVocabQueueForRestore(
  incomingRows: VocabQueueRestoreRow[],
  existingRows: Array<{ id: string; word: string }>,
): VocabQueueRestoreRow[] {
  const existingIdByNormWord = new Map<string, string>();
  for (const row of existingRows) {
    const norm = row.word.trim().toLowerCase();
    if (norm && !existingIdByNormWord.has(norm)) {
      existingIdByNormWord.set(norm, row.id);
    }
  }

  const seenNorm = new Map<string, VocabQueueRestoreRow>();
  for (const row of incomingRows) {
    const norm = row.word.trim().toLowerCase();
    if (!norm) continue;
    const existingId = existingIdByNormWord.get(norm);
    const resolvedRow: VocabQueueRestoreRow = {
      ...row,
      word: row.word.trim(),
      ...(existingId ? { id: existingId } : {}),
    };
    seenNorm.set(norm, resolvedRow);
  }

  return Array.from(seenNorm.values());
}

export type VocabCardRestoreRow = z.infer<typeof vocabCardRowSchema>;

/**
 * 在恢复 vocab_cards 前按 (deck, lower(trim(word))) 去重并映射到已有 ID，避免触发唯一索引 23505。
 */
export function deduplicateVocabCardsForRestore(
  incomingRows: VocabCardRestoreRow[],
  existingRows: Array<{ id: string; deck: string; word: string }>,
): VocabCardRestoreRow[] {
  const existingIdByKey = new Map<string, string>();
  for (const row of existingRows) {
    const key = `${row.deck}::${row.word.trim().toLowerCase()}`;
    if (!existingIdByKey.has(key)) {
      existingIdByKey.set(key, row.id);
    }
  }

  const seen = new Map<string, VocabCardRestoreRow>();
  for (const row of incomingRows) {
    const key = `${row.deck}::${row.word.trim().toLowerCase()}`;
    const existingId = existingIdByKey.get(key);
    seen.set(key, {
      ...row,
      word: row.word.trim(),
      ...(existingId ? { id: existingId } : {}),
    });
  }
  return Array.from(seen.values());
}
