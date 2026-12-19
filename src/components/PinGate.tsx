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
    <div className="cockpit-bg fixed inset-0 z-50 flex items-center justify-center px-4">
      <div
        key={shakeKey}
        className={`surface-elevated relative w-full max-w-sm rounded-2xl p-6 sm:p-7 ${
          error ? 'animate-pin-shake' : ''
        }`}
      >
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3.5 flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.05] text-[#e5b15c]">
            <KeyRound className="h-4 w-4" />
          </div>
          <h1 className="text-base font-semibold tracking-tight text-[#f2f3f5]">
            解锁 CompoundOS
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-[#9aa0ad]">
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
                className="input-obsidian h-11 w-full rounded-xl pl-3.5 pr-10 font-mono text-sm tracking-[0.2em] placeholder:font-sans placeholder:tracking-normal placeholder:text-[#7c8492]"
              />
              <button
                type="button"
                onClick={() => setShowPin((s) => !s)}
                title={showPin ? '隐藏口令' : '显示口令'}
                aria-label={showPin ? '隐藏口令' : '显示口令'}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-[#8e95a2] transition hover:bg-white/[0.06] hover:text-[#f2f3f5]"
              >
                {showPin ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>

            {error && (
              <p className="mt-2 text-xs text-[#fca5a5]">{error}</p>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting || pin.trim().length === 0}
            className="btn-primary flex h-10 w-full items-center justify-center gap-2 rounded-xl px-4 text-xs font-medium transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-35"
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
