import {
  ALL_PILLARS,
  AI_PROVIDER_IDS,
  DAILY_CORE_PILLARS,
  DEFAULT_WORKBENCH_PREFERENCES,
  type AiProviderId,
  type AtomicCueMap,
  type FocusDefaultsByPillar,
  type WorkbenchPreferences,
} from '@/types/compound';

// ============================================================================
// Universal Preferences Sanitizer (Server Route Handlers & Client Store)
// ============================================================================

export function clampInt(
  val: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function sanitizeOptionalHttpUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (
    /^[a-zA-Z][a-zA-Z\d+\-.]*:(?!\d+(?:[/?#]|$))/.test(trimmed) &&
    !/^https?:\/\//i.test(trimmed)
  ) {
    return '';
  }
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      !parsed.username &&
      !parsed.password &&
      Boolean(parsed.hostname)
    ) {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

const AI_PROVIDER_SET = new Set<string>(AI_PROVIDER_IDS);

function sanitizeAiProvidersOrder(
  raw: unknown,
  fallback: readonly AiProviderId[],
): AiProviderId[] {
  const seen = new Set<AiProviderId>();
  const out: AiProviderId[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && AI_PROVIDER_SET.has(item)) {
        const id = item as AiProviderId;
        if (!seen.has(id)) {
          seen.add(id);
          out.push(id);
        }
      }
    }
  }
  for (const id of fallback) {
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  for (const id of AI_PROVIDER_IDS) {
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

function sanitizeAiProvidersEnabled(
  raw: unknown,
  fallback: readonly AiProviderId[],
): AiProviderId[] {
  if (!Array.isArray(raw)) {
    return fallback.length > 0 ? [...fallback] : [...AI_PROVIDER_IDS];
  }
  const seen = new Set<AiProviderId>();
  const out: AiProviderId[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && AI_PROVIDER_SET.has(item)) {
      const id = item as AiProviderId;
      if (!seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  if (out.length === 0) {
    return fallback.length > 0 ? [fallback[0]!] : ['gemini'];
  }
  return out;
}

function sanitizeAtomicCues(
  raw: unknown,
  fallback: AtomicCueMap,
): AtomicCueMap {
  const obj =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const result: AtomicCueMap = { ...fallback };
  for (const pillar of DAILY_CORE_PILLARS) {
    if (typeof obj[pillar] === 'string') {
      result[pillar] = obj[pillar].trim().slice(0, 160);
    }
  }
  return result;
}

export function sanitizeWorkbenchPreferences(
  raw?: unknown,
  base: WorkbenchPreferences = DEFAULT_WORKBENCH_PREFERENCES,
): WorkbenchPreferences {
  if (!raw || typeof raw !== 'object') {
    return {
      ...base,
      focus_defaults: { ...base.focus_defaults },
      ai_providers_order: [...base.ai_providers_order],
      ai_providers_enabled: [...base.ai_providers_enabled],
      atomic_cues: { ...base.atomic_cues },
    };
  }

  const obj = raw as Record<string, unknown>;
  const rawFocus =
    obj.focus_defaults && typeof obj.focus_defaults === 'object'
      ? (obj.focus_defaults as Record<string, unknown>)
      : {};

  const focusDefaults: FocusDefaultsByPillar = {
    ...base.focus_defaults,
  };

  for (const pillar of ALL_PILLARS) {
    if (rawFocus[pillar] !== undefined) {
      focusDefaults[pillar] = clampInt(
        rawFocus[pillar],
        5,
        240,
        base.focus_defaults[pillar],
      );
    }
  }

  const scheme =
    obj.fitness_default_scheme === 'ppl'
      ? 'ppl'
      : obj.fitness_default_scheme === 'bro4'
        ? 'bro4'
        : base.fitness_default_scheme;

  const drawRaw = Number(obj.english_draw_count);
  const drawCount: 4 | 6 | 8 =
    drawRaw === 4 || drawRaw === 6 || drawRaw === 8
      ? drawRaw
      : base.english_draw_count;

  return {
    focus_defaults: focusDefaults,
    timer_sound_enabled:
      typeof obj.timer_sound_enabled === 'boolean'
        ? obj.timer_sound_enabled
        : base.timer_sound_enabled,
    timer_vibration_enabled:
      typeof obj.timer_vibration_enabled === 'boolean'
        ? obj.timer_vibration_enabled
        : base.timer_vibration_enabled,
    fitness_default_scheme: scheme,
    fitness_default_rest_seconds:
      obj.fitness_default_rest_seconds !== undefined
        ? clampInt(
            obj.fitness_default_rest_seconds,
            15,
            600,
            base.fitness_default_rest_seconds,
          )
        : base.fitness_default_rest_seconds,
    fitness_auto_rest:
      typeof obj.fitness_auto_rest === 'boolean'
        ? obj.fitness_auto_rest
        : base.fitness_auto_rest,
    fitness_weekly_muscle_target_sets:
      obj.fitness_weekly_muscle_target_sets !== undefined
        ? clampInt(
            obj.fitness_weekly_muscle_target_sets,
            4,
            30,
            base.fitness_weekly_muscle_target_sets,
          )
        : base.fitness_weekly_muscle_target_sets,
    english_quick_words:
      obj.english_quick_words !== undefined
        ? clampInt(obj.english_quick_words, 5, 5000, base.english_quick_words)
        : base.english_quick_words,
    english_quick_minutes:
      obj.english_quick_minutes !== undefined
        ? clampInt(obj.english_quick_minutes, 5, 300, base.english_quick_minutes)
        : base.english_quick_minutes,
    english_draw_count: drawCount,
    coding_site_url:
      obj.coding_site_url !== undefined
        ? sanitizeOptionalHttpUrl(obj.coding_site_url)
        : base.coding_site_url,
    reading_site_url:
      obj.reading_site_url !== undefined
        ? sanitizeOptionalHttpUrl(obj.reading_site_url)
        : base.reading_site_url,
    ai_providers_order:
      obj.ai_providers_order !== undefined
        ? sanitizeAiProvidersOrder(
            obj.ai_providers_order,
            base.ai_providers_order,
          )
        : [...base.ai_providers_order],
    ai_providers_enabled:
      obj.ai_providers_enabled !== undefined
        ? sanitizeAiProvidersEnabled(
            obj.ai_providers_enabled,
            base.ai_providers_enabled,
          )
        : [...base.ai_providers_enabled],
    english_lab_url:
      obj.english_lab_url !== undefined
        ? sanitizeOptionalHttpUrl(obj.english_lab_url)
        : base.english_lab_url,
    english_lab_note:
      typeof obj.english_lab_note === 'string'
        ? obj.english_lab_note.trim().slice(0, 300)
        : base.english_lab_note,
    atomic_cues:
      obj.atomic_cues !== undefined
        ? sanitizeAtomicCues(obj.atomic_cues, base.atomic_cues)
        : { ...base.atomic_cues },
  };
}

export function parseWorkbenchPreferencesJson(
  rawJson?: string | null,
): WorkbenchPreferences {
  if (!rawJson) {
    return sanitizeWorkbenchPreferences(undefined);
  }
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    return sanitizeWorkbenchPreferences(parsed);
  } catch {
    return sanitizeWorkbenchPreferences(undefined);
  }
}
