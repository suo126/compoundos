'use client';

import { useState, type FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff, KeyRound, Loader2 } from 'lucide-react';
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0c0d0f]/95 px-4 backdrop-blur-md">
      <div
        key={shakeKey}
        className={`surface-elevated relative w-full max-w-sm rounded-xl p-6 ring-1 ring-white/[0.08] sm:p-7 ${
          error ? 'animate-pin-shake' : ''
        }`}
      >
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3.5 flex h-10 w-10 items-center justify-center rounded-lg bg-[#1c1e22] text-[#d4d7de]">
            <KeyRound className="h-4 w-4" />
          </div>
          <h1 className="text-base font-semibold tracking-tight text-[#f2f3f5]">
            解锁 CompoundOS
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-[#8a8f98]">
            输入个人访问口令进入工作台
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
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
                placeholder="输入访问口令"
                className="h-11 w-full rounded-lg bg-[#0c0d0f] pl-3.5 pr-10 font-mono text-sm tracking-[0.2em] text-[#f2f3f5] placeholder:font-sans placeholder:tracking-normal placeholder:text-[#5c616b] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
              />
              <button
                type="button"
                onClick={() => setShowPin((s) => !s)}
                aria-label={showPin ? '隐藏口令' : '显示口令'}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-[#6c727f] transition hover:bg-[#1c1e22] hover:text-[#d4d7de]"
              >
                {showPin ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>

            {error && (
              <p className="mt-2 text-xs text-[#e29797]">{error}</p>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting || pin.trim().length === 0}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#f2f3f5] px-4 text-xs font-semibold text-[#0c0d0f] transition hover:bg-white active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-35"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>验证中…</span>
              </>
            ) : (
              <>
                <span>进入工作台</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
