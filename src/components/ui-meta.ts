import {
  type CheckoutPayload,
  type DailyCorePillar,
  type Pillar,
  type PromptTemplateId,
} from '@/types/compound';
import { parseCheckoutText } from '@/lib/parser';

// ============================================================================
// Pillar Visual & Copy Metadata
// ============================================================================

export interface PillarMeta {
  id: Pillar;
  label: string;
  shortLabel: string;
  englishName: string;
  targetSuffix: string;
  description: string;
  promptTemplateId: PromptTemplateId;
  promptActionLabel: string;
  accentText: string;
  accentBgSoft: string;
  accentBorder: string;
  barColor: string;
  dotColor: string;
  ringColor: string;
}

export const PILLAR_META: Record<Pillar, PillarMeta> = {
  english: {
    id: 'english',
    label: '英语实战',
    shortLabel: '英语',
    englishName: 'ENGLISH',
    targetSuffix: 'm',
    description: '主动造句纠偏 · 生词注入 · 反向精读',
    promptTemplateId: 'english',
    promptActionLabel: '复制英语提示词',
    accentText: 'text-sky-400',
    accentBgSoft: 'bg-sky-500/10',
    accentBorder: 'border-sky-500/25',
    barColor: 'bg-sky-400',
    dotColor: 'bg-sky-400',
    ringColor: 'ring-sky-400/40',
  },
  coding: {
    id: 'coding',
    label: '硬核编程',
    shortLabel: '编程',
    englishName: 'CODING',
    targetSuffix: 'm',
    description: '脏代码排雷 · 最小复现 · 口述根因',
    promptTemplateId: 'coding',
    promptActionLabel: '复制编程提示词',
    accentText: 'text-violet-400',
    accentBgSoft: 'bg-violet-500/10',
    accentBorder: 'border-violet-500/25',
    barColor: 'bg-violet-400',
    dotColor: 'bg-violet-400',
    ringColor: 'ring-violet-400/40',
  },
  reading: {
    id: 'reading',
    label: '深度阅读',
    shortLabel: '阅读',
    englishName: 'READING',
    targetSuffix: 'm',
    description: '因果机制提炼 · 反例边界 · 7 日迁移',
    promptTemplateId: 'reading',
    promptActionLabel: '复制阅读提示词',
    accentText: 'text-amber-400',
    accentBgSoft: 'bg-amber-500/10',
    accentBorder: 'border-amber-500/25',
    barColor: 'bg-amber-400',
    dotColor: 'bg-amber-400',
    ringColor: 'ring-amber-400/40',
  },
  fitness: {
    id: 'fitness',
    label: '体能健身',
    shortLabel: '健身',
    englishName: 'FITNESS',
    targetSuffix: 'm+',
    description: '力量与有氧 · 精力底座 · 10 秒快记',
    promptTemplateId: 'tweet',
    promptActionLabel: '复制灵感提纯词',
    accentText: 'text-emerald-400',
    accentBgSoft: 'bg-emerald-500/10',
    accentBorder: 'border-emerald-500/25',
    barColor: 'bg-emerald-400',
    dotColor: 'bg-emerald-400',
    ringColor: 'ring-emerald-400/40',
  },
  thinking: {
    id: 'thinking',
    label: '思维卡片',
    shortLabel: '思维',
    englishName: 'THINKING',
    targetSuffix: 'm',
    description: '推文降噪 · 第一性原理 · 碎片提纯',
    promptTemplateId: 'tweet',
    promptActionLabel: '复制推文提纯词',
    accentText: 'text-rose-400',
    accentBgSoft: 'bg-rose-500/10',
    accentBorder: 'border-rose-500/25',
    barColor: 'bg-rose-400',
    dotColor: 'bg-rose-400',
    ringColor: 'ring-rose-400/40',
  },
};

export const CORE_PILLAR_ORDER: readonly DailyCorePillar[] = [
  'english',
  'coding',
  'reading',
  'fitness',
] as const;

// ============================================================================
// Formatting Helpers
// ============================================================================

const WEEKDAY_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

export function formatDateHeader(dateStr: string): {
  fullDate: string;
  weekday: string;
  monthDay: string;
} {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    const now = new Date();
    return {
      fullDate: now.toISOString().slice(0, 10),
      weekday: WEEKDAY_CN[now.getDay()],
      monthDay: `${now.getMonth() + 1}月${now.getDate()}日`,
    };
  }
  const [y, m, d] = parts;
  const dt = new Date(y, m - 1, d);
  return {
    fullDate: dateStr,
    weekday: WEEKDAY_CN[dt.getDay()],
    monthDay: `${m}月${d}日`,
  };
}

export function formatShortWeekday(dateStr: string): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dateStr.slice(5);
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  return WEEKDAY_CN[dt.getDay()].replace('周', '');
}

export function formatClockMs(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatTimeHHMM(isoStr: string): string {
  const dt = new Date(isoStr);
  if (Number.isNaN(dt.getTime())) return '--:--';
  return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
}

export function getReviewStageLabel(stage: number): string {
  const map: Record<number, string> = {
    0: 'D+1 首轮回忆',
    1: 'D+3 强化提取',
    2: 'D+7 周期巩固',
    3: 'D+14 长期沉淀',
    4: 'D+30+ 肌肉记忆',
  };
  return map[stage] ?? `阶段 ${stage + 1}`;
}

// ============================================================================
// Clipboard Utility
// ============================================================================

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

// ============================================================================
// Web Audio Gentle Chime (Zero external audio files)
// ============================================================================

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

/**
 * Call inside a user gesture (e.g., Start Pomodoro click) so mobile browsers
 * unlock Web Audio for later completion chimes.
 */
export function primeAudioContext(): void {
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume();
    }
  } catch {
    // Ignore audio context restriction errors
  }
}

/**
 * Plays a warm, restrained harmonic bell chord (C5 -> E5 -> G5 -> C6).
 */
export function playGentleChime(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const now = ctx.currentTime;
    const notes = [
      { freq: 523.25, delay: 0.0, duration: 1.1, gain: 0.09 },
      { freq: 659.25, delay: 0.14, duration: 1.15, gain: 0.08 },
      { freq: 783.99, delay: 0.28, duration: 1.25, gain: 0.075 },
      { freq: 1046.5, delay: 0.44, duration: 1.6, gain: 0.07 },
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const harmonic = ctx.createOscillator();
      const gainNode = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.delay);

      harmonic.type = 'triangle';
      harmonic.frequency.setValueAtTime(note.freq * 2, now + note.delay);

      const harmonicGain = ctx.createGain();
      harmonicGain.gain.setValueAtTime(0.18, now + note.delay);

      gainNode.gain.setValueAtTime(0.0001, now + note.delay);
      gainNode.gain.exponentialRampToValueAtTime(
        note.gain,
        now + note.delay + 0.035,
      );
      gainNode.gain.exponentialRampToValueAtTime(
        0.0001,
        now + note.delay + note.duration,
      );

      osc.connect(gainNode);
      harmonic.connect(harmonicGain);
      harmonicGain.connect(gainNode);
      gainNode.connect(ctx.destination);

      osc.start(now + note.delay);
      harmonic.start(now + note.delay);
      osc.stop(now + note.delay + note.duration + 0.05);
      harmonic.stop(now + note.delay + note.duration + 0.05);
    }
  } catch {
    // Gracefully skip audio on unsupported environments
  }
}

// ============================================================================
// Client-side Gemini Checkout JSON Parser
// ============================================================================

export interface ParsedCheckoutResult {
  ok: true;
  payload: CheckoutPayload;
}

export interface ParsedCheckoutError {
  ok: false;
  error: string;
}

export function parseGeminiCheckoutJson(
  rawInput: string,
  fallbackPillar: Pillar = 'thinking',
): ParsedCheckoutResult | ParsedCheckoutError {
  const parsed = parseCheckoutText(rawInput, { defaultPillar: fallbackPillar });
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }
  return { ok: true, payload: parsed.data };
}

export function isValidHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
