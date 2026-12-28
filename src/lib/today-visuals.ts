import type {
  DailyCorePillar,
  HeatmapDay,
  PillarDailyProgress,
} from '@/types/compound';

// ============================================================================
// V11 Sage Warm Illustration & Semantic Visual Asset Registry
// ============================================================================

export const V11_HERO_IMAGE = '/images/v11/hero-study.webp' as const;

export interface V11PillarAssetSpec {
  pillar: DailyCorePillar;
  imageSrc: string;
  /** Soft pastel card surface hex (Light mode) */
  cardBgHex: string;
  /** Exact sampled edge pixel color of the webp asset (zero-seam container bg) */
  artBgHex: string;
  /** Primary semantic accent color (rings, dots, progress bars) */
  accentHex: string;
  /** Ring SVG stroke color */
  ringStrokeHex: string;
  /** Ring SVG light-mode track hex */
  ringTrackLightHex: string;
  /** Ring SVG dark-mode track color */
  ringTrackDarkCss: string;
  /** Pastel card classes (Light pastel -> Dark midnight slate) */
  cardClass: string;
  /** Seamless art container bg style class */
  artContainerClass: string;
}

export const V11_PILLAR_ASSETS: Readonly<
  Record<DailyCorePillar, V11PillarAssetSpec>
> = {
  english: {
    pillar: 'english',
    imageSrc: '/images/v11/pillar-english.webp',
    cardBgHex: '#EEF4F9',
    artBgHex: '#EAF0F4',
    accentHex: '#5E8BB5',
    ringStrokeHex: '#5E8BB5',
    ringTrackLightHex: '#D7E5F2',
    ringTrackDarkCss: 'rgba(94, 139, 181, 0.24)',
    cardClass:
      'bg-[#EAF0F4] border-black/[0.045] dark:bg-[#1d202e] dark:border-[#4da6ff]/20',
    artContainerClass: 'bg-[#EAF0F4]',
  },
  coding: {
    pillar: 'coding',
    imageSrc: '/images/v11/pillar-coding.webp',
    cardBgHex: '#EDF4F0',
    artBgHex: '#DAE3DC',
    accentHex: '#4B8B73',
    ringStrokeHex: '#4B8B73',
    ringTrackLightHex: '#D3E6DC',
    ringTrackDarkCss: 'rgba(75, 139, 115, 0.28)',
    cardClass:
      'bg-[#DCE4DE] border-black/[0.045] dark:bg-[#1d202e] dark:border-[#a78bfa]/20',
    artContainerClass: 'bg-[#DAE3DC]',
  },
  reading: {
    pillar: 'reading',
    imageSrc: '/images/v11/pillar-reading.webp',
    cardBgHex: '#FAF4E8',
    artBgHex: '#F9F1E5',
    accentHex: '#C98E2E',
    ringStrokeHex: '#E6A94D',
    ringTrackLightHex: '#EFE3C8',
    ringTrackDarkCss: 'rgba(230, 169, 77, 0.24)',
    cardClass:
      'bg-[#F9F1E5] border-black/[0.045] dark:bg-[#1d202e] dark:border-[#ffb627]/20',
    artContainerClass: 'bg-[#F9F1E5]',
  },
  fitness: {
    pillar: 'fitness',
    imageSrc: '/images/v11/pillar-fitness.webp',
    cardBgHex: '#F9EFEA',
    artBgHex: '#F3E4DE',
    accentHex: '#C96045',
    ringStrokeHex: '#E07A5F',
    ringTrackLightHex: '#EED8CF',
    ringTrackDarkCss: 'rgba(224, 122, 95, 0.24)',
    cardClass:
      'bg-[#F4E6E0] border-black/[0.045] dark:bg-[#1d202e] dark:border-[#E07A5F]/22',
    artContainerClass: 'bg-[#F3E4DE]',
  },
};

// ============================================================================
// Current Week 7-Day Check-In Dots (Mon -> Sun, Asia/Singapore ISO Dates)
// ============================================================================

export type WeekDotStatus = 'done' | 'partial' | 'empty' | 'future';

export interface WeekCheckinDot {
  date: string;
  weekdayLabel: '一' | '二' | '三' | '四' | '五' | '六' | '日';
  status: WeekDotStatus;
  isToday: boolean;
  xpEarned: number;
  level: HeatmapDay['level'];
}

const WEEKDAY_LABELS_MON_FIRST: readonly WeekCheckinDot['weekdayLabel'][] = [
  '一',
  '二',
  '三',
  '四',
  '五',
  '六',
  '日',
] as const;

function parseIsoDateUtc(iso: string): Date | null {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== mo - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return dt;
}

function formatUtcIso(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Computes the 7 Mon–Sun dots for the week containing `todayIso`.
 * Uses UTC arithmetic on YYYY-MM-DD strings to guarantee zero local timezone drift.
 */
export function computeCurrentWeekDots(
  heatmap90d: readonly HeatmapDay[],
  todayIso: string,
  todayOverrideXp?: number,
): WeekCheckinDot[] {
  const todayUtc = parseIsoDateUtc(todayIso) ?? new Date();
  const normalizedTodayIso = formatUtcIso(todayUtc);
  // JS getUTCDay(): Sun=0, Mon=1 ... Sat=6 -> convert to Mon=0 ... Sun=6
  const mondayOffset = (todayUtc.getUTCDay() + 6) % 7;
  const mondayMs = todayUtc.getTime() - mondayOffset * 86_400_000;

  const byDate = new Map<string, HeatmapDay>();
  for (const entry of heatmap90d) {
    byDate.set(entry.date, entry);
  }

  return WEEKDAY_LABELS_MON_FIRST.map((weekdayLabel, idx) => {
    const dt = new Date(mondayMs + idx * 86_400_000);
    const date = formatUtcIso(dt);
    const isToday = date === normalizedTodayIso;
    const isFuture = date > normalizedTodayIso;
    const heat = byDate.get(date);
    const baseXp = heat ? Number(heat.xp_earned) || 0 : 0;
    const xpEarned =
      isToday && typeof todayOverrideXp === 'number'
        ? Math.max(baseXp, todayOverrideXp)
        : baseXp;
    const level: HeatmapDay['level'] = heat?.level ?? 0;

    let status: WeekDotStatus;
    if (isFuture) {
      status = 'future';
    } else if (level >= 3 || (isToday && xpEarned >= 80)) {
      status = 'done';
    } else if (level >= 1 || xpEarned > 0) {
      status = 'partial';
    } else {
      status = 'empty';
    }

    return {
      date,
      weekdayLabel,
      status,
      isToday,
      xpEarned,
      level,
    };
  });
}

export function computePillarRingPercent(
  progress: PillarDailyProgress | undefined,
): number {
  if (!progress) return 0;
  if (progress.time_goal_completed === true) return 100;
  const focused = Math.max(0, Number(progress.focused_minutes) || 0);
  const target = Math.max(1, Number(progress.target_minutes) || 60);
  const raw = Number(progress.completion_percent);
  if (Number.isFinite(raw)) {
    if (focused === 0 && raw === 100) return 0;
    return Math.max(0, Math.min(100, Math.round(raw)));
  }
  return Math.max(0, Math.min(100, Math.round((focused / target) * 100)));
}
