'use client';

import { useState, type FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff, KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import type { ApiErrorResponse, AuthRequest, AuthResponse } from '@/types/compound';

interface PinGateProps {
  onUnlocked: () => void;
}

export function PinGate({ onUnlocked }: PinGateProps) {
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const cleaned = pin.trim();
    if (!cleaned || submitting) return;

    setSubmitting(true);
    setError(null);

    try {
      const body: AuthRequest = { pin: cleaned };
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const data = (await res.json().catch(() => null)) as
        | AuthResponse
        | ApiErrorResponse
        | null;

      if (res.ok && data && data.ok && data.authenticated) {
        onUnlocked();
        return;
      }

      setError(
        data && !data.ok && data.error
          ? data.error
          : '口令校验未通过，请重新输入',
      );
      setShakeKey((k) => k + 1);
      setPin('');
    } catch {
      setError('网络连接异常，请稍后重试');
      setShakeKey((k) => k + 1);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/95 px-4 backdrop-blur-xl">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute left-1/2 top-1/3 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-500/10 blur-[100px]" />
        <div className="absolute right-1/4 bottom-1/4 h-56 w-56 rounded-full bg-emerald-500/8 blur-[90px]" />
      </div>

      <div
        key={shakeKey}
        className={`surface-elevated relative w-full max-w-sm rounded-2xl border border-zinc-800/90 p-6 sm:p-7 ${
          error ? 'animate-pin-shake' : ''
        }`}
      >
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-400 shadow-[0_0_24px_rgba(245,158,11,0.18)]">
            <KeyRound className="h-5 w-5" />
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900/90 px-2.5 py-0.5 font-mono text-[11px] tracking-wider text-zinc-400">
            COMPOUNDOS · V1.0
          </div>
          <h1 className="mt-3 text-xl font-semibold tracking-tight text-zinc-100">
            解锁复利指挥舱
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
            输入个人访问口令以同步今日专注、盲盒复习与四端知识资产
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="compound-pin-input" className="sr-only">
              访问口令 PIN
            </label>
            <div className="relative">
              <input
                id="compound-pin-input"
                type={showPin ? 'text' : 'password'}
                inputMode="text"
                autoComplete="current-password"
                autoFocus
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="输入访问 PIN 口令"
                className="h-12 w-full rounded-xl border border-zinc-800 bg-zinc-950/90 pl-4 pr-11 font-mono text-sm tracking-[0.22em] text-zinc-100 placeholder:tracking-normal placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
              />
              <button
                type="button"
                onClick={() => setShowPin((s) => !s)}
                aria-label={showPin ? '隐藏口令' : '显示口令'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-zinc-500 transition hover:bg-zinc-800/80 hover:text-zinc-300"
              >
                {showPin ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>

            {error && (
              <p className="mt-2 text-xs font-medium text-rose-400">{error}</p>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting || pin.trim().length === 0}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 px-4 text-sm font-semibold text-zinc-950 shadow-[0_8px_24px_-6px_rgba(245,158,11,0.45)] transition hover:brightness-105 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>验证身份中…</span>
              </>
            ) : (
              <>
                <span>进入指挥舱</span>
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </form>

        <div className="mt-5 flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-500/80" />
          <span>HttpOnly 会话凭证 · 端到端私人工作空间</span>
        </div>
      </div>
    </div>
  );
}
