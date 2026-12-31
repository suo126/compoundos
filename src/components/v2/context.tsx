'use client';

import { createContext, useContext } from 'react';
import type { DashboardResponse, Pillar } from '@/types/compound';
import type { usePomodoroTimer } from '@/lib/pomodoro-store';
import type { CardsResponse, OutputSource } from '@/lib/v2/output';

export type V2Tab = 'output' | 'review' | 'library' | 'fitness';

export const V2_TABS: ReadonlyArray<{ id: V2Tab; label: string }> = [
  { id: 'output', label: '输出' },
  { id: 'review', label: '复习' },
  { id: 'library', label: '知识库' },
  { id: 'fitness', label: '健身' },
];

export interface TimerSession {
  pillar: Pillar;
  minutes: number;
  endedAt: number;
}

export type ToastTone = 'neutral' | 'success' | 'error';

export interface OutputPreset {
  text: string;
  source?: OutputSource;
  ref?: string;
}

export interface V2ContextValue {
  tab: V2Tab;
  navigate: (tab: V2Tab, opts?: { cardId?: string; section?: string }) => void;
  data: CardsResponse | null;
  loading: boolean;
  loadError: string | null;
  refresh: () => Promise<void>;
  dashboard: DashboardResponse | null;
  dashboardLoading: boolean;
  refreshDashboard: () => Promise<void>;
  toast: (message: string, tone?: ToastTone) => void;
  pomodoro: ReturnType<typeof usePomodoroTimer>;
  openTimer: () => void;
  openAiQuick: () => void;
  aiBusy: boolean;
  setAiBusy: (busy: boolean) => void;
  syncing: boolean;
  lastSession: TimerSession | null;
  clearLastSession: () => void;
  /** 知识库里要打开的卡片（从首页「最近」或相关旧卡点进来） */
  focusCardId: string | null;
  setFocusCardId: (id: string | null) => void;
  /** 知识库 / 健身页当前目标子分区 */
  targetSection: string | null;
  clearTargetSection: () => void;
  /** 跨页带入输出页的预填内容（如书架「问问 AI」、编程「让 AI 拆解」） */
  outputPreset: OutputPreset | null;
  setOutputPreset: (preset: OutputPreset | null) => void;
  sharePreset: string | null;
  clearSharePreset: () => void;
}

export const V2Context = createContext<V2ContextValue | null>(null);

export function useV2(): V2ContextValue {
  const ctx = useContext(V2Context);
  if (!ctx) throw new Error('useV2 必须在 V2App 内使用');
  return ctx;
}

const LAST_SESSION_KEY = 'compoundos_v2_last_session';
const SESSION_TTL_MS = 6 * 60 * 60 * 1000;

export function readLastSession(now = Date.now()): TimerSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LAST_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TimerSession>;
    if (
      typeof parsed.pillar !== 'string' ||
      typeof parsed.minutes !== 'number' ||
      typeof parsed.endedAt !== 'number' ||
      parsed.minutes < 1 ||
      now - parsed.endedAt > SESSION_TTL_MS
    ) {
      return null;
    }
    return parsed as TimerSession;
  } catch {
    return null;
  }
}

export function writeLastSession(session: TimerSession | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (session) window.localStorage.setItem(LAST_SESSION_KEY, JSON.stringify(session));
    else window.localStorage.removeItem(LAST_SESSION_KEY);
  } catch {
    // ignore quota
  }
}
