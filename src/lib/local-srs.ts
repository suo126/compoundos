import {
  ALL_PILLARS,
  type DailyLogRecord,
  type Pillar,
  type ReviewCard,
  type VaultItem,
  type VaultTagCount,
} from '@/types/compound';
import { computeFsrsSchedule, type FsrsState } from '@/lib/fsrs';

function addDaysToDateString(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

// ============================================================================
// 1. Constants & Micro-Log Classification (Zero Schema Migration)
// ============================================================================

/** 间隔重复复习阶梯（天）：与 lib/notion.ts 保持严格一致 */
const LOCAL_REVIEW_INTERVAL_DAYS = [1, 3, 7, 14, 30] as const;

export const MICRO_LOG_SOURCES = new Set<string>([
  'v2_fitness_log',
  'book_progress',
  'vocab_card_review',
  'vocab_flashcard_session',
]);

const PILLAR_SET = new Set<string>(ALL_PILLARS);

const LEGACY_BOOK_PROGRESS_RE = /^(?:推进|完读)《.+》.*\+\d+\s*页/;

interface RawSrsEnvelope {
  stage?: unknown;
  next_review_date?: unknown;
  last_reviewed_at?: unknown;
  review_count?: unknown;
  force_enrolled?: unknown;
  suspended?: unknown;
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return val !== null && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function isValidIsoDate(val: unknown): val is string {
  if (typeof val !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(val)) {
    return false;
  }
  const dt = new Date(`${val}T00:00:00Z`);
  return !Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === val;
}

function cleanStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of val) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

export function isWorkoutLinkedLog(rawPayload: unknown): boolean {
  const raw = asRecord(rawPayload);
  if (!raw) return false;
  if (raw.source === 'v2_fitness_log') return true;
  return (
    typeof raw.workout_log_id === 'string' &&
    raw.workout_log_id.trim().length > 0
  );
}

export function isMicroLogRecord(
  row: Pick<DailyLogRecord, 'title' | 'raw_payload'>,
): boolean {
  if (isWorkoutLinkedLog(row.raw_payload)) return true;

  const raw = asRecord(row.raw_payload);
  if (raw && typeof raw.source === 'string') {
    if (MICRO_LOG_SOURCES.has(raw.source)) return true;
    // Completed-book milestones are real achievements, never hidden by legacy progress regex
    if (raw.source === 'book_finished') return false;
  }

  const title = (row.title ?? '').trim();
  const hasMultipleTakeaways =
    raw !== null && Array.isArray(raw.takeaways) && raw.takeaways.length >= 2;
  if (!hasMultipleTakeaways && LEGACY_BOOK_PROGRESS_RE.test(title)) {
    return true;
  }

  return false;
}

// ============================================================================
// 2. Local SRS Schedule Computation (Pure Helper — Safe in Workers & Tests)
// ============================================================================

export function computeLocalReviewSchedule(
  action: 'remembered' | 'forgot',
  currentStage: number,
  today: string,
): { newStage: number; nextReviewDate: string } {
  if (action === 'forgot') {
    return {
      newStage: 0,
      nextReviewDate: addDaysToDateString(today, LOCAL_REVIEW_INTERVAL_DAYS[0]),
    };
  }

  const safeCurrent = Number.isFinite(currentStage)
    ? Math.max(0, Math.floor(currentStage))
    : 0;
  const newStage = safeCurrent + 1;
  const ladderIndex = Math.min(newStage, LOCAL_REVIEW_INTERVAL_DAYS.length - 1);
  const days = LOCAL_REVIEW_INTERVAL_DAYS[ladderIndex] ?? 30;
  return {
    newStage,
    nextReviewDate: addDaysToDateString(today, days),
  };
}

// ============================================================================
// 3. VaultItem Extraction & Normalization
// ============================================================================

export function extractVaultItem(row: DailyLogRecord, today: string): VaultItem {
  const raw = asRecord(row.raw_payload) ?? {};
  const logDate = String(row.log_date ?? today).slice(0, 10);
  const validLogDate = isValidIsoDate(logDate) ? logDate : today;
  const title = (row.title ?? '').trim() || '未命名复利卡片';
  const lootSummary = (row.loot_summary ?? '').trim() || title;
  const pillar: Pillar = PILLAR_SET.has(row.pillar)
    ? (row.pillar as Pillar)
    : 'thinking';

  const takeaways = cleanStringArray(raw.takeaways);
  const actionScenario =
    typeof raw.action_scenario === 'string' ? raw.action_scenario.trim() : '';
  const reviewQuestionRaw =
    typeof raw.review_question === 'string' ? raw.review_question.trim() : '';
  const reviewQuestion =
    reviewQuestionRaw ||
    `请不看笔记，用自己的话复述「${title}」的核心要点与迁移场景？`;
  const tags = cleanStringArray(raw.tags);
  const fullNotes =
    typeof raw.full_notes === 'string' ? raw.full_notes.trim() : '';
  const sourceType =
    typeof raw.source_type === 'string' && raw.source_type.trim()
      ? raw.source_type.trim()
      : typeof raw.source === 'string' && raw.source.trim()
        ? raw.source.trim()
        : pillar;
  const sourceName =
    typeof raw.source_name === 'string' && raw.source_name.trim()
      ? raw.source_name.trim()
      : null;
  const chapter =
    typeof raw.chapter === 'string' && raw.chapter.trim()
      ? raw.chapter.trim()
      : null;

  const isWorkoutLinked = isWorkoutLinkedLog(raw);
  const isMicroLog = isMicroLogRecord({ title, raw_payload: raw });

  const srsRaw = (asRecord(raw._srs) ?? {}) as RawSrsEnvelope;
  const rawStage = Number(srsRaw.stage);
  const stage = Number.isFinite(rawStage) && rawStage >= 0 ? Math.floor(rawStage) : 0;
  const rawReviewCount = Number(srsRaw.review_count);
  const reviewCount =
    Number.isFinite(rawReviewCount) && rawReviewCount >= 0
      ? Math.floor(rawReviewCount)
      : 0;
  const lastReviewedAt =
    typeof srsRaw.last_reviewed_at === 'string' && srsRaw.last_reviewed_at.trim()
      ? srsRaw.last_reviewed_at.trim()
      : null;
  const nextReviewDate = isValidIsoDate(srsRaw.next_review_date)
    ? srsRaw.next_review_date
    : addDaysToDateString(validLogDate, 1);
  const forceEnrolled = srsRaw.force_enrolled === true;
  const suspended = srsRaw.suspended === true;

  const eligible =
    !suspended && (!isMicroLog || forceEnrolled) && title.trim().length > 0;
  const isDue = eligible && nextReviewDate <= today;

  return {
    id: row.id,
    log_date: validLogDate,
    pillar,
    title,
    loot_summary: lootSummary,
    xp_earned: Number(row.xp_earned) || 0,
    notion_url: row.notion_url ?? null,
    doc_ref: row.doc_ref ?? null,
    created_at: row.created_at,
    takeaways: takeaways.length > 0 ? takeaways : lootSummary !== title ? [lootSummary] : [],
    action_scenario: actionScenario,
    review_question: reviewQuestion,
    tags,
    full_notes: fullNotes,
    source_type: sourceType,
    source_name: sourceName,
    chapter,
    srs: {
      stage,
      next_review_date: nextReviewDate,
      last_reviewed_at: lastReviewedAt,
      review_count: reviewCount,
      is_due: isDue,
      eligible,
    },
    is_micro_log: isMicroLog,
    is_workout_linked: isWorkoutLinked,
  };
}

// ============================================================================
// 4. Blind-Box Adapter, Merge & Deduplication
// ============================================================================

export function buildLocalReviewCard(item: VaultItem): ReviewCard {
  return {
    id: item.id,
    source: 'local',
    title: item.title,
    pillar: item.pillar,
    review_question: item.review_question,
    takeaways: item.takeaways.length > 0 ? item.takeaways : [item.loot_summary || item.title],
    action_scenario: item.action_scenario,
    loot_summary: item.loot_summary,
    tags: item.tags,
    review_stage: item.srs.stage,
    next_review_date: item.srs.next_review_date,
    last_reviewed_at: item.srs.last_reviewed_at,
    notion_url: item.notion_url,
    created_at: item.created_at,
  };
}

function normalizeUrlForDedup(url: string | null | undefined): string {
  if (!url) return '';
  return url.trim().toLowerCase().replace(/\/+$/, '');
}

function normalizeTitleForDedup(title: string | null | undefined): string {
  if (!title) return '';
  return title.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * 合并 Notion 与本地 SRS 到期卡片：
 * - 若同一张卡同时存在于 Notion 与本地（URL 或标题相同），优先保留 Notion 版本避免重复抽检；
 * - 按 next_review_date 升序（最逾期优先），相同日期按 created_at 降序；
 * - 截断至 limit 条。
 */
export function mergeAndDedupReviewCards(
  notionCards: readonly ReviewCard[],
  localCards: readonly ReviewCard[],
  limit: number,
): ReviewCard[] {
  const safeLimit = Math.max(1, Math.min(500, Math.floor(limit) || 5));
  const seenUrls = new Set<string>();
  const seenTitles = new Set<string>();
  const merged: ReviewCard[] = [];

  for (const card of notionCards) {
    const urlKey = normalizeUrlForDedup(card.notion_url);
    const titleKey = `${card.pillar}::${normalizeTitleForDedup(card.title)}`;
    if (urlKey) seenUrls.add(urlKey);
    if (titleKey) seenTitles.add(titleKey);
    merged.push(card);
  }

  for (const card of localCards) {
    const urlKey = normalizeUrlForDedup(card.notion_url);
    const titleKey = `${card.pillar}::${normalizeTitleForDedup(card.title)}`;
    if ((urlKey && seenUrls.has(urlKey)) || (titleKey && seenTitles.has(titleKey))) {
      continue;
    }
    if (urlKey) seenUrls.add(urlKey);
    if (titleKey) seenTitles.add(titleKey);
    merged.push(card);
  }

  merged.sort((a, b) => {
    const dateA = a.next_review_date ?? '9999-99-99';
    const dateB = b.next_review_date ?? '9999-99-99';
    if (dateA !== dateB) return dateA.localeCompare(dateB);
    return (b.created_at ?? '').localeCompare(a.created_at ?? '');
  });

  return merged.slice(0, safeLimit);
}

// ============================================================================
// 5. Immutable SRS Payload Updater
// ============================================================================

export function computeUpdatedSrsPayload(
  existingRawPayload: unknown,
  action: 'remembered' | 'hard' | 'forgot' | 'enqueue_today',
  today: string,
  fallbackStage?: number,
): {
  nextRawPayload: Record<string, unknown>;
  newStage: number;
  nextReviewDate: string;
} {
  const base = asRecord(existingRawPayload) ? { ...(existingRawPayload as Record<string, unknown>) } : {};
  const prevSrs = asRecord(base._srs) ?? {};

  const storedStageRaw = Number(prevSrs.stage);
  const currentStage =
    Number.isFinite(storedStageRaw) && storedStageRaw >= 0
      ? Math.floor(storedStageRaw)
      : Number.isFinite(fallbackStage) && (fallbackStage ?? 0) >= 0
        ? Math.floor(fallbackStage ?? 0)
        : 0;

  const storedCountRaw = Number(prevSrs.review_count);
  const reviewCount =
    Number.isFinite(storedCountRaw) && storedCountRaw >= 0
      ? Math.floor(storedCountRaw)
      : 0;

  if (action === 'enqueue_today') {
    const nextRawPayload: Record<string, unknown> = {
      ...base,
      _srs: {
        ...prevSrs,
        stage: currentStage,
        next_review_date: today,
        review_count: reviewCount,
        last_reviewed_at:
          typeof prevSrs.last_reviewed_at === 'string'
            ? prevSrs.last_reviewed_at
            : null,
        force_enrolled: true,
        suspended: false,
      },
    };
    return {
      nextRawPayload,
      newStage: currentStage,
      nextReviewDate: today,
    };
  }

  const prevFsrsRaw = asRecord(prevSrs.fsrs);
  const prevFsrs: Partial<FsrsState> | null = prevFsrsRaw
    ? {
        stability_days:
          typeof prevFsrsRaw.stability_days === 'number'
            ? prevFsrsRaw.stability_days
            : undefined,
        difficulty:
          typeof prevFsrsRaw.difficulty === 'number' ? prevFsrsRaw.difficulty : undefined,
        reps: typeof prevFsrsRaw.reps === 'number' ? prevFsrsRaw.reps : undefined,
        lapses: typeof prevFsrsRaw.lapses === 'number' ? prevFsrsRaw.lapses : undefined,
        last_reviewed_date:
          typeof prevFsrsRaw.last_reviewed_date === 'string'
            ? prevFsrsRaw.last_reviewed_date
            : typeof prevSrs.last_reviewed_at === 'string'
              ? prevSrs.last_reviewed_at.slice(0, 10)
              : null,
      }
    : null;

  const schedule = computeFsrsSchedule({
    rating: action,
    currentStage,
    today,
    prevState: prevFsrs,
  });
  const nextRawPayload: Record<string, unknown> = {
    ...base,
    _srs: {
      ...prevSrs,
      stage: schedule.newStage,
      next_review_date: schedule.nextReviewDate,
      last_reviewed_at: new Date().toISOString(),
      review_count: reviewCount + 1,
      suspended: false,
      algorithm: 'fsrs',
      fsrs: schedule.state,
    },
  };

  return {
    nextRawPayload,
    newStage: schedule.newStage,
    nextReviewDate: schedule.nextReviewDate,
  };
}

// ============================================================================
// 6. Search, Tag Aggregation & Markdown Export Helpers
// ============================================================================

export function matchesVaultQuery(item: VaultItem, query: string): boolean {
  const cleaned = query.trim().toLowerCase();
  if (!cleaned) return true;
  const terms = cleaned.split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;

  const haystack = [
    item.title,
    item.loot_summary,
    item.pillar,
    item.tags.join(' '),
    item.takeaways.join(' '),
    item.action_scenario,
    item.review_question,
    item.full_notes,
    item.source_name ?? '',
    item.chapter ?? '',
  ]
    .join('\n')
    .toLowerCase();

  return terms.every((term) => haystack.includes(term));
}

/**
 * 筛选到期复利卡片并按逾期优先（next_review_date 升序、created_at 降序）排序
 */
export function filterAndSortDueVaultItems(
  items: readonly VaultItem[],
): VaultItem[] {
  return items
    .filter((item) => item.srs.is_due)
    .sort((a, b) => {
      const dateA = a.srs.next_review_date || '9999-99-99';
      const dateB = b.srs.next_review_date || '9999-99-99';
      if (dateA !== dateB) return dateA.localeCompare(dateB);
      return (b.created_at ?? '').localeCompare(a.created_at ?? '');
    });
}

export function aggregateVaultTags(
  items: readonly VaultItem[],
  maxCount = 16,
): VaultTagCount[] {
  const map = new Map<string, { display: string; count: number }>();
  for (const item of items) {
    const perCardSeen = new Set<string>();
    for (const tag of item.tags) {
      const trimmed = tag.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (perCardSeen.has(key)) continue;
      perCardSeen.add(key);
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, { display: trimmed, count: 1 });
      }
    }
  }

  return Array.from(map.values())
    .sort((a, b) => b.count - a.count || a.display.localeCompare(b.display))
    .slice(0, maxCount)
    .map((entry) => ({ tag: entry.display, count: entry.count }));
}

export function formatVaultCardMarkdown(item: VaultItem): string {
  const lines: string[] = [];
  lines.push(`# ${item.title}`);
  lines.push('');
  lines.push(`- **日期**：${item.log_date}`);
  lines.push(`- **支柱**：${item.pillar}`);
  if (item.source_name) {
    lines.push(
      `- **来源**：${item.source_name}${item.chapter ? ` · ${item.chapter}` : ''}`,
    );
  }
  if (item.tags.length > 0) {
    lines.push(`- **标签**：${item.tags.map((t) => `#${t}`).join(' ')}`);
  }
  lines.push(
    `- **SRS 状态**：阶段 ${item.srs.stage} · 下次复习 ${item.srs.next_review_date}`,
  );
  lines.push('');
  lines.push(`## 一句话摘要`);
  lines.push(item.loot_summary);
  if (item.takeaways.length > 0) {
    lines.push('');
    lines.push('## 核心结论');
    item.takeaways.forEach((t, idx) => {
      lines.push(`${idx + 1}. ${t}`);
    });
  }
  if (item.action_scenario) {
    lines.push('');
    lines.push('## 迁移场景');
    lines.push(item.action_scenario);
  }
  if (item.review_question) {
    lines.push('');
    lines.push('## 主动回忆题');
    lines.push(item.review_question);
  }
  if (item.full_notes) {
    lines.push('');
    lines.push('## 完整复盘笔记');
    lines.push(item.full_notes);
  }
  return lines.join('\n');
}
