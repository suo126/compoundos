'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpCircle, Trophy, X } from 'lucide-react';
import {
  MILESTONE_DISMISSED_KEY,
  MILESTONE_SEEN_LEVEL_KEY,
  getMilestoneBanner,
} from '@/lib/v2/v23';
import { triggerParticleBurst } from '@/components/motion/MotionPrimitives';
import { useV2 } from './context';

function readStoredNumber(key: string): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 1 ? Math.floor(n) : null;
  } catch {
    return null;
  }
}

function readStoredString(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function MilestoneBanner() {
  const { dashboard } = useV2();
  const [hydrated, setHydrated] = useState(false);
  const [seenLevel, setSeenLevel] = useState<number | null>(null);
  const [dismissedSig, setDismissedSig] = useState<string | null>(null);
  const bannerRef = useRef<HTMLDivElement | null>(null);
  const burstedSigRef = useRef<string | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setSeenLevel(readStoredNumber(MILESTONE_SEEN_LEVEL_KEY));
      setDismissedSig(readStoredString(MILESTONE_DISMISSED_KEY));
      setHydrated(true);
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  const banner = useMemo(
    () => (hydrated ? getMilestoneBanner(dashboard, seenLevel) : null),
    [hydrated, dashboard, seenLevel],
  );

  // 首次访问时基线化 seenLevel，避免未升级误弹；若仅升级命中，写入当前等级供下次不再重复
  useEffect(() => {
    if (!hydrated || !dashboard?.stats) return;
    const currentLevel = Math.max(1, Math.floor(Number(dashboard.stats.level) || 1));
    try {
      if (seenLevel === null) {
        window.localStorage.setItem(MILESTONE_SEEN_LEVEL_KEY, String(currentLevel));
      } else if (banner && banner.levelUp && !banner.grandSlam) {
        window.localStorage.setItem(MILESTONE_SEEN_LEVEL_KEY, String(currentLevel));
      }
    } catch {
      // ignore storage errors
    }
  }, [hydrated, dashboard, seenLevel, banner]);

  const isVisible = Boolean(banner && dismissedSig !== banner.signature);

  // 大满贯横幅首次出现时触发轻量庆祝微粒
  useEffect(() => {
    if (!isVisible || !banner?.grandSlam) return;
    if (burstedSigRef.current === banner.signature) return;
    burstedSigRef.current = banner.signature;
    const t = window.setTimeout(() => {
      triggerParticleBurst(bannerRef.current, { count: 8, tone: 'celebration' });
    }, 120);
    return () => window.clearTimeout(t);
  }, [isVisible, banner]);

  if (!isVisible || !banner) return null;

  function handleDismiss() {
    if (!banner) return;
    setDismissedSig(banner.signature);
    try {
      window.localStorage.setItem(MILESTONE_DISMISSED_KEY, banner.signature);
      window.localStorage.setItem(MILESTONE_SEEN_LEVEL_KEY, String(banner.level));
    } catch {
      // ignore storage errors
    }
  }

  return (
    <div
      ref={bannerRef}
      role="status"
      aria-label="进度里程碑提示"
      className="v2-rise mt-4 flex items-center gap-3 rounded-[20px] bg-v2-surface px-4 py-3 shadow-[var(--v2-shadow-card)]"
    >
      <span
        className={
          banner.grandSlam
            ? 'flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-v2-forest-soft text-v2-forest'
            : 'flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-v2-terra-soft text-v2-accent-ink'
        }
      >
        {banner.grandSlam ? (
          <Trophy aria-hidden className="h-4 w-4" strokeWidth={1.9} />
        ) : (
          <ArrowUpCircle aria-hidden className="h-4 w-4" strokeWidth={1.9} />
        )}
      </span>
      <div className="min-w-0 flex-1 space-y-0.5">
        {banner.items.map((item) => (
          <div key={item.kind} className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-[14px] font-semibold text-v2-ink">{item.title}</span>
            <span className="v2-num text-[12px] text-v2-ink-2">{item.subtitle}</span>
          </div>
        ))}
      </div>
      <button
        type="button"
        aria-label="关闭提示"
        onClick={handleDismiss}
        className="-mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-v2-ink-2 transition-colors hover:bg-v2-well hover:text-v2-ink"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
