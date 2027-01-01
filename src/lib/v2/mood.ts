// ============================================================================
// CompoundOS v2.12 — 零内疚微记录：今日状态 / 精力色块（纯 TS，零 React 依赖）
// 仅存本地 localStorage（{ "YYYY-MM-DD": MoodId }），写入时自动清理 60 天前旧记录。
// 绝不改写产出数、卡片、XP 或 streak。
// ============================================================================

export const MOOD_STORAGE_KEY = 'compoundos_v2_mood_v1';
export const MOOD_CHANGE_EVENT = 'compoundos:mood-change';

const MOOD_RETENTION_DAYS = 60;
const MS_PER_DAY = 86_400_000;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export type MoodId = 'clear' | 'steady' | 'tired' | 'spark';

export interface MoodOption {
  id: MoodId;
  label: string;
  aria: string;
  dotClass: string;
}

export const MOOD_OPTIONS: readonly MoodOption[] = [
  {
    id: 'clear',
    label: '通透',
    aria: '今天状态：通透',
    dotClass: 'bg-v2-mood-clear',
  },
  {
    id: 'steady',
    label: '平稳',
    aria: '今天状态：平稳',
    dotClass: 'bg-v2-mood-steady',
  },
  {
    id: 'tired',
    label: '累',
    aria: '今天状态：累',
    dotClass: 'bg-v2-mood-tired',
  },
  {
    id: 'spark',
    label: '灵感',
    aria: '今天状态：灵感',
    dotClass: 'bg-v2-mood-spark',
  },
] as const;

const MOOD_LABEL_MAP: Record<MoodId, string> = {
  clear: '通透',
  steady: '平稳',
  tired: '累',
  spark: '灵感',
};

export function isMoodId(value: unknown): value is MoodId {
  return value === 'clear' || value === 'steady' || value === 'tired' || value === 'spark';
}

export function getMoodLabel(id: MoodId | null | undefined): string | null {
  if (!isMoodId(id)) return null;
  return MOOD_LABEL_MAP[id];
}

function parseIsoDateUtcMs(date: string): number | null {
  if (typeof date !== 'string') return null;
  const match = ISO_DATE_RE.exec(date);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcMs = Date.UTC(year, month - 1, day);
  const dt = new Date(utcMs);
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return utcMs;
}

function todayLocalIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getBrowserStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

function readMoodMap(storage: Pick<Storage, 'getItem'> | null): Record<string, MoodId> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(MOOD_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const clean: Record<string, MoodId> = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (parseIsoDateUtcMs(key) !== null && isMoodId(val)) {
        clean[key] = val;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function dispatchMoodChange(date: string, mood: MoodId | null): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') {
    return;
  }
  try {
    window.dispatchEvent(
      new CustomEvent(MOOD_CHANGE_EVENT, {
        detail: { date, mood },
      }),
    );
  } catch {
    // 静默忽略不支持 CustomEvent 的极少数宿主环境
  }
}

export function pruneMoodMap(
  map: Record<string, MoodId>,
  referenceDate?: string,
  maxDays = MOOD_RETENTION_DAYS,
): Record<string, MoodId> {
  if (!map || typeof map !== 'object') return {};
  const safeMaxDays = Number.isFinite(maxDays) ? Math.floor(maxDays) : MOOD_RETENTION_DAYS;
  if (safeMaxDays <= 0) return {};

  const refMs =
    (referenceDate ? parseIsoDateUtcMs(referenceDate) : null) ??
    parseIsoDateUtcMs(todayLocalIso());
  if (refMs === null) return {};

  const pruned: Record<string, MoodId> = {};
  for (const [key, val] of Object.entries(map)) {
    const entryMs = parseIsoDateUtcMs(key);
    if (entryMs === null || !isMoodId(val)) continue;
    const ageDays = Math.round((refMs - entryMs) / MS_PER_DAY);
    if (ageDays <= safeMaxDays) {
      pruned[key] = val;
    }
  }
  return pruned;
}

export function getMood(
  date: string,
  storage?: Pick<Storage, 'getItem'>,
): MoodId | null {
  if (parseIsoDateUtcMs(date) === null) return null;
  const target = storage ?? getBrowserStorage();
  const map = readMoodMap(target);
  return map[date] ?? null;
}

export function setMood(
  date: string,
  mood: MoodId,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): void {
  if (parseIsoDateUtcMs(date) === null || !isMoodId(mood)) return;
  const browserStorage = getBrowserStorage();
  const target = storage ?? browserStorage;
  if (!target) return;

  const next = readMoodMap(target);
  next[date] = mood;
  const pruned = pruneMoodMap(next, date);

  try {
    target.setItem(MOOD_STORAGE_KEY, JSON.stringify(pruned));
  } catch {
    return;
  }

  if (browserStorage && target === browserStorage) {
    dispatchMoodChange(date, mood);
  }
}

export function clearMood(
  date: string,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): void {
  if (parseIsoDateUtcMs(date) === null) return;
  const browserStorage = getBrowserStorage();
  const target = storage ?? browserStorage;
  if (!target) return;

  const next = readMoodMap(target);
  delete next[date];
  const pruned = pruneMoodMap(next, date);

  try {
    target.setItem(MOOD_STORAGE_KEY, JSON.stringify(pruned));
  } catch {
    return;
  }

  if (browserStorage && target === browserStorage) {
    dispatchMoodChange(date, null);
  }
}

export function toggleMood(
  date: string,
  mood: MoodId,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): MoodId | null {
  if (parseIsoDateUtcMs(date) === null || !isMoodId(mood)) return null;
  const current = getMood(date, storage);
  if (current === mood) {
    clearMood(date, storage);
    return null;
  }
  setMood(date, mood, storage);
  return mood;
}
