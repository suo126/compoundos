'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Search,
  Settings2,
  Sparkles,
} from 'lucide-react';
import type { DashboardResponse } from '@/types/compound';
import {
  getElapsedWholeMinutes,
  getLiveElapsedMs,
  usePomodoroTimer,
} from '@/lib/pomodoro-store';
import { useGlobalRestTimer } from '@/lib/rest-timer-store';
import { applyThemeToDocument, readStoredTheme } from '@/lib/theme-core';
import { flushOfflineOutbox } from '@/lib/offline-outbox';
import { CompoundBrandGlyph } from '@/components/TactileIcons';
import { ParticleBurstLayer } from '@/components/motion/MotionPrimitives';
import {
  DEMO_MODE,
  UNAUTHORIZED_EVENT,
  checkAuth,
  fetchCards,
  fetchDashboard,
  submitPin,
} from '@/lib/v2/client';
import {
  DRAFT_KEY_SHARE_PENDING,
  captureShareIntent,
  clearDraft,
  normalizeShareIntentDraft,
  readDraft,
  writeDraft,
} from '@/lib/v2/draft-store';
import { timerLabelForPillar, type CardsResponse } from '@/lib/v2/output';
import { resolveNavigationFocusCardId } from '@/lib/v2/card-nav';
import { isQuickJumpShortcut } from '@/lib/v2/quick-jump';
import { writeTimerBridge } from '@/lib/v2/timer-bridge';
import { resolveDynamicPill } from '@/lib/v2/v24';
import type { ClayAssetKey } from '@/lib/v2/clay';
import {
  V2Context,
  V2_TABS,
  readLastSession,
  writeLastSession,
  type OutputPreset,
  type TimerSession,
  type ToastTone,
  type V2ContextValue,
  type V2Tab,
} from './context';
import { Button, IconButton, cx } from './ui';
import { OutputView } from './OutputView';
import { ReviewView } from './ReviewView';
import { LibraryView } from './LibraryView';
import { FitnessView } from './FitnessView';
import { TimerPill, TimerSheet } from './TimerSheet';
import { RestMiniBar } from './RestMiniBar';
import { SettingsSheet } from './SettingsSheet';
import { AiQuickSheet } from './AiQuickSheet';
import { QuickJumpSheet } from './QuickJumpSheet';
import { BlindBoxSheet } from './BlindBoxSheet';
import { NightlySummarySheet } from './NightlySummaryCard';
import { DynamicPill } from './DynamicPill';
import { ClayIcon } from './ClayIcon';

const TAB_CLAY: Record<V2Tab, ClayAssetKey> = {
  output: 'sunPencil',
  review: 'book',
  library: 'stack',
  fitness: 'dumbbell',
};

const PAGE_TITLES: Record<V2Tab, string> = {
  output: '输出',
  review: '复习',
  library: '知识库',
  fitness: '健身',
};

function readTabFromUrl(): V2Tab {
  if (typeof window === 'undefined') return 'output';
  const raw = new URLSearchParams(window.location.search).get('tab');
  return raw === 'review' || raw === 'library' || raw === 'fitness' ? raw : 'output';
}

function readSectionFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('section')?.trim();
  return raw || null;
}

type AuthState = 'checking' | 'locked' | 'ready';

export function V2App() {
  // 在任何鉴权/API 请求之前同步抢存 PWA share_target 参数，避免锁屏/跳转丢失
  const [sharePreset, setSharePreset] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const intent = captureShareIntent(window.location.search);
    if (!intent) return null;
    writeDraft(window.localStorage, DRAFT_KEY_SHARE_PENDING, intent, intent.updatedAt);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('share_title');
      url.searchParams.delete('share_text');
      url.searchParams.delete('share_url');
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // ignore
    }
    return intent.raw;
  });
  const [auth, setAuth] = useState<AuthState>(DEMO_MODE ? 'ready' : 'checking');
  const [tab, setTab] = useState<V2Tab>('output');
  const [data, setData] = useState<CardsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [toastState, setToastState] = useState<{ id: number; message: string; tone: ToastTone } | null>(null);
  const [timerOpen, setTimerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aiQuickOpen, setAiQuickOpen] = useState(false);
  const [quickJumpOpen, setQuickJumpOpen] = useState(false);
  const [blindBoxOpen, setBlindBoxOpen] = useState(false);
  const [nightlyOpen, setNightlyOpen] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [lastSession, setLastSession] = useState<TimerSession | null>(null);
  const [focusCardId, setFocusCardId] = useState<string | null>(null);
  const [targetSection, setTargetSection] = useState<string | null>(null);
  const [outputPreset, setOutputPreset] = useState<OutputPreset | null>(null);
  const toastTimer = useRef<number | null>(null);
  const restStatus = useGlobalRestTimer().state.status;

  // ---- 初始化：主题 / 路由 / 待消费分享 / 上次计时 ----
  useEffect(() => {
    applyThemeToDocument(readStoredTheme(window.localStorage), document);
    const t = window.setTimeout(() => {
      setTab(readTabFromUrl());
      setTargetSection(readSectionFromUrl());
      const pendingShare = readDraft<unknown>(window.localStorage, DRAFT_KEY_SHARE_PENDING);
      if (pendingShare.ok) {
        const normalized = normalizeShareIntentDraft(pendingShare.data);
        if (normalized) {
          setSharePreset((prev) => prev ?? normalized.raw);
        } else {
          clearDraft(window.localStorage, DRAFT_KEY_SHARE_PENDING);
        }
      }
      setLastSession(readLastSession());
    }, 0);
    const onPop = () => {
      setTab(readTabFromUrl());
      setTargetSection(readSectionFromUrl());
      setFocusCardId(null);
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('popstate', onPop);
    };
  }, []);

  const toast = useCallback((message: string, tone: ToastTone = 'neutral') => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToastState({ id: Date.now(), message, tone });
    toastTimer.current = window.setTimeout(() => setToastState(null), 2600);
  }, []);

  // ---- 鉴权 ----
  useEffect(() => {
    if (DEMO_MODE) return;
    let cancelled = false;
    void checkAuth().then((s) => {
      if (cancelled) return;
      setAuth(!s.pinRequired || s.authenticated ? 'ready' : 'locked');
    });
    const onUnauthorized = () => setAuth('locked');
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => {
      cancelled = true;
      window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    };
  }, []);

  const refreshDashboard = useCallback(async () => {
    const res = await fetchDashboard();
    if (res.ok) {
      setDashboard(res.data);
    }
    setDashboardLoading(false);
  }, []);

  const runRefresh = useCallback(
    async (trackSync: boolean) => {
      if (trackSync) setSyncing(true);
      try {
        const [cardsRes] = await Promise.all([fetchCards(), refreshDashboard()]);
        if (cardsRes.ok) {
          setData(cardsRes.data);
          setLoadError(null);
        } else if (cardsRes.status !== 401) {
          setLoadError(cardsRes.error);
        }
      } finally {
        setLoading(false);
        if (trackSync) setSyncing(false);
      }
    },
    [refreshDashboard],
  );

  const refresh = useCallback(() => runRefresh(true), [runRefresh]);

  useEffect(() => {
    if (auth !== 'ready') return;
    const t = window.setTimeout(() => void runRefresh(false), 0);
    return () => window.clearTimeout(t);
  }, [auth, runRefresh]);

  // ---- 全局快寻快捷键（Cmd/Ctrl+K） ----
  useEffect(() => {
    if (typeof window === 'undefined' || auth !== 'ready') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        !isQuickJumpShortcut({
          key: e.key,
          code: e.code,
          ctrlOrMeta: e.ctrlKey || e.metaKey,
          alt: e.altKey,
          shift: e.shiftKey,
          isComposing: e.isComposing || e.keyCode === 229,
        })
      ) {
        return;
      }
      e.preventDefault();
      if (quickJumpOpen) {
        setQuickJumpOpen(false);
        return;
      }
      if (document.querySelector('[role="dialog"][aria-modal="true"]') !== null) {
        return;
      }
      setQuickJumpOpen(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [auth, quickJumpOpen]);

  // ---- 回网自动同步本机待同步队列（仅非演示模式） ----
  useEffect(() => {
    if (DEMO_MODE) return;
    const onOnline = () => {
      void flushOfflineOutbox().then((summary) => {
        if (summary.replayed > 0) {
          toast('已同步到云端', 'success');
          void runRefresh(false);
        }
      });
    };
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('online', onOnline);
    };
  }, [toast, runRefresh]);

  // ---- 全局计时器（复用番茄钟 store：持久化、零漂移、结算写 focus_sessions） ----
  const recordSession = useCallback(
    (session: TimerSession) => {
      writeLastSession(session);
      writeTimerBridge({
        pillar: session.pillar,
        minutes: session.minutes,
        endedAt: session.endedAt,
      });
      setLastSession(session);
    },
    [],
  );

  const pomodoro = usePomodoroTimer({
    onSettled: () => {
      void refresh();
    },
    onCompleted: (pillar, minutes) => {
      recordSession({ pillar, minutes, endedAt: Date.now() });
      toast(`${timerLabelForPillar(pillar)} ${minutes} 分钟完成，趁热写一条输出`, 'success');
    },
    onUnauthorized: () => setAuth('locked'),
    onNotify: ({ message, tone }) => {
      toast(message, tone === 'error' ? 'error' : tone === 'success' ? 'success' : 'neutral');
    },
  });

  const pomodoroFinishEarly = pomodoro.finishEarly;
  const pomodoroGetState = pomodoro.getState;
  const finishTimer = useCallback(() => {
    const current = pomodoroGetState();
    const minutes = getElapsedWholeMinutes(getLiveElapsedMs(current, Date.now()));
    if (minutes >= 1) {
      recordSession({ pillar: current.pillar, minutes, endedAt: Date.now() });
    }
    pomodoroFinishEarly();
  }, [pomodoroFinishEarly, pomodoroGetState, recordSession]);

  const pomodoroWithFinish = useMemo(
    () => ({ ...pomodoro, finishEarly: finishTimer }),
    [pomodoro, finishTimer],
  );

  const navigate = useCallback((next: V2Tab, opts?: { cardId?: string; section?: string }) => {
    setTab(next);
    const nextCardId = resolveNavigationFocusCardId(opts);
    setFocusCardId(nextCardId);
    if (opts?.section) setTargetSection(opts.section);
    else if (next === 'library' && nextCardId) setTargetSection('cards');
    const url = new URL(window.location.href);
    ['share_title', 'share_text', 'share_url', 'view', 'focus'].forEach((k) => url.searchParams.delete(k));
    if (next === 'output') url.searchParams.delete('tab');
    else url.searchParams.set('tab', next);
    if (opts?.section) url.searchParams.set('section', opts.section);
    else url.searchParams.delete('section');
    try {
      window.history.pushState({ tab: next, section: opts?.section ?? null }, '', `${url.pathname}${url.search}`);
    } catch {
      // ignore
    }
    window.scrollTo({ top: 0 });
  }, []);

  const clearTargetSection = useCallback(() => {
    setTargetSection(null);
  }, []);

  const clearLastSession = useCallback(() => {
    writeLastSession(null);
    setLastSession(null);
  }, []);

  const clearSharePreset = useCallback(() => {
    if (typeof window !== 'undefined') {
      clearDraft(window.localStorage, DRAFT_KEY_SHARE_PENDING);
    }
    setSharePreset(null);
  }, []);

  const ctx: V2ContextValue = useMemo(
    () => ({
      tab,
      navigate,
      data,
      loading,
      loadError,
      refresh,
      dashboard,
      dashboardLoading,
      refreshDashboard,
      toast,
      pomodoro: pomodoroWithFinish,
      openTimer: () => setTimerOpen(true),
      openAiQuick: () => setAiQuickOpen(true),
      aiBusy,
      setAiBusy,
      syncing,
      lastSession,
      clearLastSession,
      focusCardId,
      setFocusCardId,
      targetSection,
      clearTargetSection,
      outputPreset,
      setOutputPreset,
      sharePreset,
      clearSharePreset,
    }),
    [
      tab,
      navigate,
      data,
      loading,
      loadError,
      refresh,
      dashboard,
      dashboardLoading,
      refreshDashboard,
      toast,
      pomodoroWithFinish,
      aiBusy,
      syncing,
      lastSession,
      clearLastSession,
      focusCardId,
      targetSection,
      clearTargetSection,
      outputPreset,
      sharePreset,
      clearSharePreset,
    ],
  );

  if (auth === 'checking') {
    return <div className="v2-root" aria-busy="true" />;
  }
  if (auth === 'locked') {
    return <PinScreen onUnlocked={() => setAuth('ready')} />;
  }

  const dueCount = data?.stats.due_count ?? 0;
  const restBarVisible = tab !== 'fitness' && restStatus !== 'idle';
  const pillKind = resolveDynamicPill({
    aiBusy,
    timerStatus: pomodoro.state.status,
    restStatus,
    syncing: false,
    tab,
  });
  const activeTabIndex = Math.max(
    0,
    V2_TABS.findIndex((t) => t.id === tab),
  );

  return (
    <V2Context.Provider value={ctx}>
      <div className="v2-root">
        {/* 桌面左侧导航 */}
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-[232px] flex-col border-r border-v2-line bg-v2-bg px-4 pb-6 pt-7 lg:flex">
          <div className="flex items-center gap-2.5 px-3 text-[15px] font-semibold tracking-[-0.01em] text-v2-ink">
            <CompoundBrandGlyph className="h-7 w-7" />
            <span>CompoundOS</span>
          </div>
          <nav aria-label="主导航" className="mt-8 flex flex-col gap-1.5">
            {V2_TABS.map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => navigate(t.id)}
                  aria-current={active ? 'page' : undefined}
                  className={cx(
                    'v2-tactile-btn v2-tactile-flat flex h-11 items-center gap-3 rounded-[14px] px-3 text-[15px] transition-colors',
                    active
                      ? 'bg-v2-surface font-semibold text-v2-ink shadow-[var(--v2-shadow-subtle)] ring-1 ring-v2-line'
                      : 'font-medium text-v2-ink-2 hover:bg-v2-well hover:text-v2-ink',
                  )}
                >
                  <ClayIcon name={TAB_CLAY[t.id]} size={22} eager />
                  <span className="flex-1 text-left">{t.label}</span>
                  {t.id === 'review' && dueCount > 0 ? (
                    <span className="v2-num min-w-6 rounded-full bg-v2-accent px-1.5 text-center text-[11px] font-semibold leading-5 text-v2-on-accent">
                      {dueCount}
                    </span>
                  ) : active ? (
                    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-v2-terra" />
                  ) : null}
                </button>
              );
            })}
          </nav>
          <button
            type="button"
            onClick={() => setQuickJumpOpen(true)}
            aria-label="快寻（⌘K）"
            className="v2-tactile-btn v2-tactile-flat mt-4 flex h-11 items-center gap-3 rounded-[12px] px-3 text-[14px] font-medium text-v2-ink-3 hover:bg-v2-well hover:text-v2-ink"
          >
            <Search aria-hidden className="h-4 w-4" strokeWidth={1.8} />
            <span className="flex-1 text-left">快寻</span>
            <kbd className="rounded-[6px] border border-v2-line bg-v2-well px-1.5 py-0.5 text-[11px] text-v2-ink-3">
              ⌘K
            </kbd>
          </button>
          <div className="mt-auto flex flex-col gap-2">
            <button
              type="button"
              onClick={() => setAiQuickOpen(true)}
              className="v2-tactile-btn v2-tactile-flat v2-shimmer flex h-11 items-center gap-3 rounded-[12px] px-3 text-[15px] font-medium text-v2-ink-2 hover:bg-v2-well hover:text-v2-ink"
            >
              <Sparkles aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.8} />
              AI 助手
            </button>
            <TimerPill variant="rail" hideClock={pillKind === 'timer'} />
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="v2-tactile-btn v2-tactile-flat flex h-11 items-center gap-3 rounded-[12px] px-3 text-[15px] font-medium text-v2-ink-2 hover:bg-v2-well hover:text-v2-ink"
            >
              <Settings2 aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.8} />
              设置
            </button>
          </div>
        </aside>

        <div className="lg:pl-[232px]">
          {/* 手机顶栏 */}
          <header className="v2-pt-safe sticky top-0 z-20 bg-v2-bg lg:hidden">
            <div className="flex h-[54px] items-center gap-2 px-4">
              <ClayIcon name={TAB_CLAY[tab]} size={26} eager />
              <h1 className="min-w-0 flex-1 truncate text-[22px] font-semibold tracking-[-0.02em] text-v2-ink">
                {tab === 'output' ? (
                  <>
                    今天
                    <span className="sr-only">输出</span>
                  </>
                ) : (
                  PAGE_TITLES[tab]
                )}
              </h1>
              <IconButton
                label="AI 助手"
                onClick={() => setAiQuickOpen(true)}
                className="v2-shimmer min-h-11 min-w-11 rounded-full bg-v2-well/70 text-v2-ink-2 hover:bg-v2-well hover:text-v2-ink"
              >
                <Sparkles className="h-[18px] w-[18px]" strokeWidth={1.8} />
              </IconButton>
              <TimerPill variant="header" hideClock={pillKind === 'timer'} />
              <IconButton
                label="设置"
                onClick={() => setSettingsOpen(true)}
                className="-mr-1.5 min-h-11 min-w-11 rounded-full text-v2-ink-2 hover:bg-v2-well hover:text-v2-ink"
              >
                <Settings2 className="h-[18px] w-[18px]" strokeWidth={1.8} />
              </IconButton>
            </div>
          </header>

          <DynamicPill />

          <main className={cx('v2-pb-tabbar mx-auto w-full max-w-[1120px] px-4 sm:px-6 lg:px-12 lg:pt-10', restBarVisible && 'v2-pb-tabbar-rest')}>
            <div className="mb-8 hidden items-center gap-3 lg:flex">
              <ClayIcon name={TAB_CLAY[tab]} size={30} eager />
              <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-v2-ink">
                {tab === 'output' ? (
                  <>
                    今天
                    <span className="sr-only">输出</span>
                  </>
                ) : (
                  PAGE_TITLES[tab]
                )}
              </h1>
            </div>
            {(loadError || (data && !data.configured)) && (
              <div role="status" className="mb-6 flex items-center gap-3 rounded-[12px] bg-v2-warn-soft px-4 py-3 text-[14px] text-v2-warn">
                <span className="min-w-0 flex-1">
                  {loadError ? `数据没加载出来：${loadError}` : (data?.warning ?? '还没连接数据库，卡片暂时存不进去')}
                </span>
                {loadError && (
                  <button type="button" onClick={() => void refresh()} className="shrink-0 font-semibold underline underline-offset-4">
                    重试
                  </button>
                )}
              </div>
            )}
            <div key={tab} className="v2-spring-in">
              {tab === 'output' && <OutputView />}
              {tab === 'review' && <ReviewView />}
              {tab === 'library' && <LibraryView />}
              {tab === 'fitness' && <FitnessView />}
            </div>
          </main>
        </div>

        {/* 手机底部悬浮导航（拇指区） */}
        <nav
          aria-label="主导航"
          className="fixed inset-x-3 bottom-[max(10px,env(safe-area-inset-bottom))] z-30 mx-auto max-w-[480px] rounded-[28px] border border-v2-line bg-[var(--v2-dock-bg)] shadow-[var(--v2-shadow-pop)] backdrop-blur-xl lg:hidden"
        >
          <div className="relative grid h-[64px] grid-cols-4 items-center px-1.5">
            <span
              aria-hidden="true"
              className="v2-liquid-indicator"
              style={{ transform: `translateX(calc(${activeTabIndex} * (100% + 12px)))` }}
            />
            {V2_TABS.map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => navigate(t.id)}
                  aria-current={active ? 'page' : undefined}
                  className={cx(
                    'v2-tactile-btn v2-tactile-flat relative z-10 flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-[18px] py-1 text-[11px] leading-tight transition-colors',
                    active ? 'font-semibold text-v2-ink' : 'font-medium text-v2-ink-3',
                  )}
                >
                  <span className={cx('relative inline-flex', active && 'v2-tab-icon-bounce')}>
                    <ClayIcon name={TAB_CLAY[t.id]} size={26} eager />
                    {t.id === 'review' && dueCount > 0 && (
                      <span className="v2-num absolute -right-2.5 -top-1 min-w-[18px] rounded-full bg-v2-accent px-1 text-center text-[10px] font-semibold leading-[18px] text-v2-on-accent">
                        {dueCount}
                      </span>
                    )}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span>{t.label}</span>
                    {active && (
                      <span aria-hidden="true" className="h-1 w-1 rounded-full bg-v2-terra" />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        {tab !== 'fitness' && <RestMiniBar onOpen={() => navigate('fitness')} />}

        <TimerSheet open={timerOpen} onClose={() => setTimerOpen(false)} />
        <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} onLocked={() => setAuth('locked')} />
        <AiQuickSheet open={aiQuickOpen} onClose={() => setAiQuickOpen(false)} />
        <QuickJumpSheet
          open={quickJumpOpen}
          onClose={() => setQuickJumpOpen(false)}
          onOpenAi={() => setAiQuickOpen(true)}
          onOpenTimer={() => setTimerOpen(true)}
          onOpenBlindBox={() => setBlindBoxOpen(true)}
          onOpenNightly={() => setNightlyOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
        />
        <BlindBoxSheet open={blindBoxOpen} onClose={() => setBlindBoxOpen(false)} />
        <NightlySummarySheet open={nightlyOpen} onClose={() => setNightlyOpen(false)} />
        <ParticleBurstLayer />

        <div aria-live="polite" role="status" className="pointer-events-none fixed inset-x-0 bottom-[calc(88px+max(10px,env(safe-area-inset-bottom)))] z-[90] flex justify-center px-4 lg:bottom-6">
          {toastState && (
            <div
              key={toastState.id}
              className={cx(
                'v2-rise pointer-events-auto max-w-[420px] rounded-[14px] px-4 py-3 text-[14px] font-medium shadow-[var(--v2-shadow-pop)]',
                toastState.tone === 'error'
                  ? 'bg-v2-danger-soft text-v2-danger ring-1 ring-v2-line'
                  : 'bg-v2-ink text-v2-bg',
              )}
            >
              {toastState.message}
            </div>
          )}
        </div>
      </div>
    </V2Context.Provider>
  );
}

function PinScreen({ onUnlocked }: { onUnlocked: () => void }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    applyThemeToDocument(readStoredTheme(window.localStorage), document);
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!pin.trim() || busy) return;
    setBusy(true);
    setError(null);
    const res = await submitPin(pin.trim());
    setBusy(false);
    if (res.ok && res.data.authenticated) {
      onUnlocked();
      return;
    }
    setPin('');
    setError(res.ok ? '口令不对，再试一次' : res.error);
  }

  return (
    <div className="v2-root flex items-center justify-center px-6">
      <form onSubmit={onSubmit} className="w-full max-w-[320px]">
        <div className="text-[15px] font-semibold text-v2-ink">CompoundOS</div>
        <h1 className="mt-6 text-[24px] font-semibold tracking-[-0.02em] text-v2-ink">输入口令</h1>
        <input
          type="password"
          inputMode="numeric"
          autoComplete="current-password"
          autoFocus
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          aria-label="访问口令"
          className="mt-6 h-12 w-full rounded-[12px] border border-v2-line-strong bg-v2-surface px-4 tracking-[0.3em] text-v2-ink outline-none focus:border-v2-accent"
        />
        {error && <p className="mt-2 text-[14px] text-v2-danger">{error}</p>}
        <Button type="submit" size="lg" block loading={busy} className="mt-4">
          解锁
        </Button>
      </form>
    </div>
  );
}
