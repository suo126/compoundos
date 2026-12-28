import {
  ALL_PILLARS,
  type CheckoutPayload,
  type Pillar,
} from '@/types/compound';
import type { InterrogationPillar } from '@/lib/prompts';

// ============================================================================
// Pure Checkout Draft, BYOK Chat Persistence, Dirty-Field Preservation &
// Recent Focus Session Dedup Helpers (P0-09 & P0-10)
// Zero React/DOM-required imports so core logic is 100% unit-testable in Node.
// ============================================================================

export const CHECKOUT_DRAFTS_STORAGE_KEY = 'compoundos_checkout_drafts_v1';
export const BYOK_CHAT_STORAGE_KEY = 'compoundos_byok_chat_v1';
export const RECENT_FOCUS_STORAGE_KEY = 'compoundos_recent_focus_by_pillar_v1';
export const RECENT_FOCUS_DEDUP_WINDOW_MS = 20 * 60 * 1000;

export type CheckoutDraftDirtyField =
  | 'pillar'
  | 'title'
  | 'loot_summary'
  | 'takeaways'
  | 'tags'
  | 'review_question'
  | 'action_scenario';

export interface CheckoutPillarDraft {
  quickSummary: string;
  quickTitle: string;
  quickNotes: string;
  quickDuration: string;
  quickTagsText: string;
  rawInput: string;
  geminiDuration: string;
  draftTagsText: string;
  draftPayload: CheckoutPayload | null;
  dirtyFields: CheckoutDraftDirtyField[];
  updatedAt: string;
}

export interface PersistedByokMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface PersistedByokChatState {
  messages: PersistedByokMessage[];
  draft: string;
  updatedAt: string;
}

const VALID_PILLARS = new Set<string>(ALL_PILLARS);
const VALID_DIRTY_FIELDS = new Set<string>([
  'pillar',
  'title',
  'loot_summary',
  'takeaways',
  'tags',
  'review_question',
  'action_scenario',
]);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/**
 * 在上方粘贴框内容变动重新解析时，保留用户在下方预览区已手工编辑过的 dirtyFields，绝不静默覆写心血。
 */
export function mergeParsedPayloadPreservingDirtyFields(
  previous: CheckoutPayload | null,
  parsed: CheckoutPayload,
  dirtyFields: ReadonlySet<CheckoutDraftDirtyField>,
): CheckoutPayload {
  if (!previous || dirtyFields.size === 0) {
    return parsed;
  }

  return {
    ...parsed,
    pillar: dirtyFields.has('pillar') ? previous.pillar : parsed.pillar,
    source_type: dirtyFields.has('pillar')
      ? previous.source_type
      : parsed.source_type,
    title: dirtyFields.has('title') ? previous.title : parsed.title,
    loot_summary: dirtyFields.has('loot_summary')
      ? previous.loot_summary
      : parsed.loot_summary,
    takeaways: dirtyFields.has('takeaways')
      ? [...previous.takeaways]
      : parsed.takeaways,
    tags: dirtyFields.has('tags') ? [...previous.tags] : parsed.tags,
    review_question: dirtyFields.has('review_question')
      ? previous.review_question
      : parsed.review_question,
    action_scenario: dirtyFields.has('action_scenario')
      ? previous.action_scenario
      : parsed.action_scenario,
  };
}

/**
 * 判断结账草稿是否非空（用于决定是否需要持久化与关闭前未保存拦截）。
 */
export function hasMeaningfulCheckoutDraft(draft: {
  quickSummary?: string;
  quickTitle?: string;
  quickNotes?: string;
  rawInput?: string;
  draftPayload?: CheckoutPayload | null;
}): boolean {
  return Boolean(
    draft.quickSummary?.trim() ||
      draft.quickTitle?.trim() ||
      draft.quickNotes?.trim() ||
      draft.rawInput?.trim() ||
      draft.draftPayload?.title?.trim(),
  );
}

/**
 * 判断 VaultCardModal 编辑态是否存在未保存修改。
 */
export function isVaultEditDirty(
  original: {
    title: string;
    pillar: Pillar;
    loot_summary: string;
    tags: readonly string[];
    takeaways: readonly string[];
    action_scenario: string;
    review_question: string;
    full_notes: string;
  },
  current: {
    title: string;
    pillar: Pillar;
    lootSummary: string;
    tagsText: string;
    takeawaysText: string;
    actionScenario: string;
    reviewQuestion: string;
    fullNotes: string;
  },
): boolean {
  return (
    current.title !== original.title ||
    current.pillar !== original.pillar ||
    current.lootSummary !== original.loot_summary ||
    current.tagsText !== original.tags.join(' ') ||
    current.takeawaysText !== original.takeaways.join('\n') ||
    current.actionScenario !== original.action_scenario ||
    current.reviewQuestion !== original.review_question ||
    current.fullNotes !== original.full_notes
  );
}

/**
 * P0-10 防双倍记时：
 * 当结账来自番茄钟（fromPomodoro=true）或同支柱在 20 分钟内已有番茄钟/时长结算时，
 * 抑制自动提取文本时长与二次写入 focus_sessions，并给出清晰原因说明。
 */
export function shouldSuppressAutoDuration(params: {
  fromPomodoro?: boolean;
  targetPillar: Pillar;
  recentFocusByPillar?: Partial<Record<Pillar, number>> | null;
  nowMs?: number;
  windowMs?: number;
}): {
  suppress: boolean;
  reason: 'from_pomodoro' | 'recent_pillar_session' | null;
  minutesAgo: number | null;
} {
  if (params.fromPomodoro) {
    return { suppress: true, reason: 'from_pomodoro', minutesAgo: 0 };
  }
  const nowMs = params.nowMs ?? Date.now();
  const windowMs = params.windowMs ?? RECENT_FOCUS_DEDUP_WINDOW_MS;
  const recentTs = params.recentFocusByPillar?.[params.targetPillar];
  if (typeof recentTs === 'number' && Number.isFinite(recentTs) && recentTs > 0) {
    const deltaMs = nowMs - recentTs;
    if (deltaMs >= 0 && deltaMs <= windowMs) {
      return {
        suppress: true,
        reason: 'recent_pillar_session',
        minutesAgo: Math.max(0, Math.round(deltaMs / 60_000)),
      };
    }
  }
  return { suppress: false, reason: null, minutesAgo: null };
}

// ============================================================================
// Browser Storage Helpers (Safe no-op in SSR / Node)
// ============================================================================

function readDraftStore(): Partial<Record<Pillar, CheckoutPillarDraft>> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(CHECKOUT_DRAFTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!isPlainObject(parsed)) return {};
    const out: Partial<Record<Pillar, CheckoutPillarDraft>> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (!VALID_PILLARS.has(k) || !isPlainObject(v)) continue;
      const dirtyRaw = Array.isArray(v.dirtyFields) ? v.dirtyFields : [];
      const dirtyFields = dirtyRaw.filter(
        (f): f is CheckoutDraftDirtyField =>
          typeof f === 'string' && VALID_DIRTY_FIELDS.has(f),
      );
      out[k as Pillar] = {
        quickSummary: typeof v.quickSummary === 'string' ? v.quickSummary : '',
        quickTitle: typeof v.quickTitle === 'string' ? v.quickTitle : '',
        quickNotes: typeof v.quickNotes === 'string' ? v.quickNotes : '',
        quickDuration: typeof v.quickDuration === 'string' ? v.quickDuration : '',
        quickTagsText: typeof v.quickTagsText === 'string' ? v.quickTagsText : '',
        rawInput: typeof v.rawInput === 'string' ? v.rawInput : '',
        geminiDuration: typeof v.geminiDuration === 'string' ? v.geminiDuration : '',
        draftTagsText: typeof v.draftTagsText === 'string' ? v.draftTagsText : '',
        draftPayload: isPlainObject(v.draftPayload)
          ? (v.draftPayload as unknown as CheckoutPayload)
          : null,
        dirtyFields,
        updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt : '',
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function loadCheckoutDraft(pillar: Pillar): CheckoutPillarDraft | null {
  const store = readDraftStore();
  return store[pillar] ?? null;
}

export function saveCheckoutDraft(
  pillar: Pillar,
  draft: CheckoutPillarDraft,
): void {
  if (typeof window === 'undefined') return;
  try {
    const store = readDraftStore();
    if (!hasMeaningfulCheckoutDraft(draft)) {
      delete store[pillar];
    } else {
      store[pillar] = draft;
    }
    if (Object.keys(store).length === 0) {
      window.localStorage.removeItem(CHECKOUT_DRAFTS_STORAGE_KEY);
    } else {
      window.localStorage.setItem(
        CHECKOUT_DRAFTS_STORAGE_KEY,
        JSON.stringify(store),
      );
    }
  } catch {
    // ignore quota errors
  }
}

export function clearCheckoutDraft(pillar: Pillar): void {
  if (typeof window === 'undefined') return;
  try {
    const store = readDraftStore();
    if (pillar in store) {
      delete store[pillar];
      if (Object.keys(store).length === 0) {
        window.localStorage.removeItem(CHECKOUT_DRAFTS_STORAGE_KEY);
      } else {
        window.localStorage.setItem(
          CHECKOUT_DRAFTS_STORAGE_KEY,
          JSON.stringify(store),
        );
      }
    }
  } catch {
    // ignore storage errors
  }
}

export function clearAllCheckoutDrafts(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(CHECKOUT_DRAFTS_STORAGE_KEY);
  } catch {
    // ignore
  }
}

function readByokChatStore(): Partial<
  Record<InterrogationPillar, PersistedByokChatState>
> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(BYOK_CHAT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!isPlainObject(parsed)) return {};
    const out: Partial<Record<InterrogationPillar, PersistedByokChatState>> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (!isPlainObject(v)) continue;
      if (k !== 'reading' && k !== 'coding' && k !== 'english' && k !== 'thinking') {
        continue;
      }
      const rawMsgs = Array.isArray(v.messages) ? v.messages : [];
      const messages: PersistedByokMessage[] = [];
      for (const m of rawMsgs) {
        if (
          isPlainObject(m) &&
          (m.role === 'user' || m.role === 'assistant') &&
          typeof m.content === 'string' &&
          m.content.trim()
        ) {
          messages.push({ role: m.role, content: m.content });
        }
      }
      out[k] = {
        messages: messages.slice(-40),
        draft: typeof v.draft === 'string' ? v.draft : '',
        updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt : '',
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function loadByokChatState(
  pillar: InterrogationPillar,
): PersistedByokChatState {
  const store = readByokChatStore();
  return (
    store[pillar] ?? {
      messages: [],
      draft: '',
      updatedAt: '',
    }
  );
}

export function saveByokChatState(
  pillar: InterrogationPillar,
  state: { messages: PersistedByokMessage[]; draft: string },
): void {
  if (typeof window === 'undefined') return;
  try {
    const store = readByokChatStore();
    if (state.messages.length === 0 && !state.draft.trim()) {
      delete store[pillar];
    } else {
      store[pillar] = {
        messages: state.messages.slice(-40),
        draft: state.draft,
        updatedAt: new Date().toISOString(),
      };
    }
    if (Object.keys(store).length === 0) {
      window.sessionStorage.removeItem(BYOK_CHAT_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(BYOK_CHAT_STORAGE_KEY, JSON.stringify(store));
    }
  } catch {
    // ignore quota errors
  }
}

export function clearByokChatState(pillar: InterrogationPillar): void {
  saveByokChatState(pillar, { messages: [], draft: '' });
}

export function readRecentFocusByPillar(): Partial<Record<Pillar, number>> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(RECENT_FOCUS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!isPlainObject(parsed)) return {};
    const out: Partial<Record<Pillar, number>> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (VALID_PILLARS.has(k) && typeof v === 'number' && Number.isFinite(v) && v > 0) {
        out[k as Pillar] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function recordRecentPillarFocus(
  pillar: Pillar,
  timestampMs = Date.now(),
): void {
  if (typeof window === 'undefined') return;
  try {
    const current = readRecentFocusByPillar();
    current[pillar] = timestampMs;
    window.localStorage.setItem(RECENT_FOCUS_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // ignore storage errors
  }
}
