import { MASTERED_STAGE_THRESHOLD } from '@/lib/vocab-utils';
import type { VocabDeckKey } from '@/types/compound';

export type EnglishMiningPanel = 'decks' | 'builder' | 'table';
export type SrsStageBucketId = 0 | 1 | 2 | 3 | 4;

export interface SrsStageBucketMeta {
  id: SrsStageBucketId;
  shortCode: string;
  intervalLabel: string;
  label: string;
  mobileLabel: string;
  segmentClass: string;
  verticalBarClass: string;
  dotClass: string;
  textClass: string;
  chipClass: string;
  activeColumnClass: string;
}

export interface SrsTelemetry {
  counts: Record<SrsStageBucketId, number>;
  dueCounts: Record<SrsStageBucketId, number>;
  maxStageCount: number;
  masteryPercent: number;
  retentionIndexPercent: number;
  activeConsolidatingCount: number;
}

export const SRS_STAGE_BUCKETS: readonly SrsStageBucketMeta[] = [
  {
    id: 0,
    shortCode: 'S0',
    intervalLabel: 'D+1',
    label: '新录入 S0',
    mobileLabel: '新词',
    segmentClass: 'bg-sky-accent',
    verticalBarClass: 'bg-gradient-to-t from-[var(--sky-deep)] to-sky-accent',
    dotClass: 'bg-sky-accent',
    textClass: 'text-sky-ink',
    chipClass: 'border-sky-accent/40 bg-sky-accent/15 text-sky-ink',
    activeColumnClass:
      'border-sky-accent/60 bg-tint-sky dark:shadow-[inset_0_1px_0_rgba(140,205,255,0.22)]',
  },
  {
    id: 1,
    shortCode: 'S1',
    intervalLabel: 'D+3',
    label: '初识 S1',
    mobileLabel: '初识',
    segmentClass: 'bg-violet-accent',
    verticalBarClass: 'bg-gradient-to-t from-[var(--violet-deep)] to-violet-accent',
    dotClass: 'bg-violet-accent',
    textClass: 'text-violet-ink',
    chipClass: 'border-violet-accent/40 bg-violet-accent/15 text-violet-ink',
    activeColumnClass:
      'border-violet-accent/60 bg-tint-violet dark:shadow-[inset_0_1px_0_rgba(200,182,255,0.22)]',
  },
  {
    id: 2,
    shortCode: 'S2',
    intervalLabel: 'D+7',
    label: '巩固 S2',
    mobileLabel: '巩固',
    segmentClass: 'bg-amber-accent',
    verticalBarClass: 'bg-gradient-to-t from-[var(--mango-deep)] to-[var(--tone-amber-bright)]',
    dotClass: 'bg-amber-accent',
    textClass: 'text-amber-ink',
    chipClass: 'border-amber-accent/40 bg-amber-accent/15 text-amber-ink',
    activeColumnClass:
      'border-amber-accent/60 bg-tint-amber dark:shadow-[inset_0_1px_0_rgba(255,220,145,0.22)]',
  },
  {
    id: 3,
    shortCode: 'S3',
    intervalLabel: 'D+14',
    label: '沉淀 S3',
    mobileLabel: '沉淀',
    segmentClass: 'bg-coral-accent',
    verticalBarClass: 'bg-gradient-to-t from-coral-accent to-[var(--brand-coral)]',
    dotClass: 'bg-coral-accent',
    textClass: 'text-coral-ink',
    chipClass: 'border-coral-accent/40 bg-coral-accent/15 text-coral-ink',
    activeColumnClass:
      'border-coral-accent/60 bg-tint-coral dark:shadow-[inset_0_1px_0_rgba(255,186,160,0.22)]',
  },
  {
    id: 4,
    shortCode: 'S4+',
    intervalLabel: 'D+30+',
    label: '已掌握 S4+',
    mobileLabel: '掌握',
    segmentClass: 'bg-mint-accent',
    verticalBarClass: 'bg-gradient-to-t from-[var(--mint-deep)] to-mint-accent',
    dotClass: 'bg-mint-accent',
    textClass: 'text-mint-ink',
    chipClass: 'border-mint-accent/40 bg-mint-accent/15 text-mint-ink',
    activeColumnClass:
      'border-mint-accent/60 bg-tint-mint dark:shadow-[inset_0_1px_0_rgba(140,245,215,0.22)]',
  },
] as const;

export function getCardStageBucket(stage: number): SrsStageBucketId {
  if (stage >= MASTERED_STAGE_THRESHOLD) return 4;
  if (stage === 3) return 3;
  if (stage === 2) return 2;
  if (stage === 1) return 1;
  return 0;
}

export function extractHostname(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

export function stepNumericField(
  currentRaw: string,
  delta: number,
  min: number,
  max: number,
  fallback: number,
): string {
  const parsed = Number(currentRaw);
  const base =
    Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : fallback;
  const next = Math.max(min, Math.min(max, base + delta));
  return String(next);
}

export const DECK_SELECTED_BORDER: Record<VocabDeckKey, string> = {
  cet4: 'border-amber-accent/55',
  coding: 'border-sky-accent/55',
  tweet: 'border-coral-accent/55',
  daily: 'border-mint-accent/55',
};

export interface StarterVocabPackMeta {
  deck: VocabDeckKey;
  label: string;
  shortLabel: string;
  preview: string;
  btnClass: string;
  accentDot: string;
}

export const STARTER_VOCAB_PACK_META: Record<VocabDeckKey, StarterVocabPackMeta> = {
  cet4: {
    deck: 'cet4',
    label: '四级高频 12 词',
    shortLabel: '四级高频',
    preview: 'ubiquitous · inevitable · incentive',
    btnClass: 'btn-mango',
    accentDot: 'bg-amber-accent',
  },
  coding: {
    deck: 'coding',
    label: '程序员技术 12 词',
    shortLabel: '程序员技术',
    preview: 'idempotent · latency · hydration',
    btnClass: 'btn-sky',
    accentDot: 'bg-sky-accent',
  },
  tweet: {
    deck: 'tweet',
    label: '地道表达 12 词',
    shortLabel: '地道表达',
    preview: 'ship fast · skin in the game · rule of thumb',
    btnClass: 'btn-primary',
    accentDot: 'bg-coral-accent',
  },
  daily: {
    deck: 'daily',
    label: '日常高频 12 词',
    shortLabel: '日常高频',
    preview: 'resilient · momentum · straightforward',
    btnClass: 'btn-mint',
    accentDot: 'bg-mint-accent',
  },
};

export const FEATURED_STARTER_DECKS: readonly VocabDeckKey[] = [
  'cet4',
  'coding',
  'tweet',
] as const;
