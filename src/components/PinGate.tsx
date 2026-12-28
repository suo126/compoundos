'use client';

import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Delete,
  Eye,
  EyeOff,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import type { ApiErrorResponse, AuthRequest, AuthResponse } from '@/types/compound';
import { applyThemeToDocument, readStoredTheme } from '@/lib/theme-core';
import { ModalShell } from './ModalShell';
import { CompoundBrandGlyph } from './TactileIcons';
import { ThemeToggleButton } from './ThemeToggleButton';

interface PinGateProps {
  onUnlocked: () => void;
}

const KEYPAD_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

export function PinGate({ onUnlocked }: PinGateProps) {
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);

  useEffect(() => {
    applyThemeToDocument(readStoredTheme(window.localStorage), document);
  }, []);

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

  function appendDigit(digit: string) {
    if (submitting) return;
    setPin((prev) => `${prev}${digit}`);
    if (error) setError(null);
  }

  function handleBackspace() {
    if (submitting) return;
    setPin((prev) => prev.slice(0, -1));
    if (error) setError(null);
  }

  function handleClear() {
    if (submitting) return;
    setPin('');
    if (error) setError(null);
  }

  return (
    <ModalShell
      open
      onClose={() => undefined}
      closeDisabled
      ariaLabel="解锁 CompoundOS"
      backdropClassName="cockpit-bg fixed inset-0 z-50 flex items-center justify-center overflow-y-auto px-4 py-6"
      panelClassName={`surface-elevated relative w-full max-w-sm rounded-[24px] p-6 sm:p-7 ${
        error ? 'animate-pin-shake border-coral-accent/55' : ''
      }`}
    >
      <div data-shake-seq={shakeKey} className="relative">
        <div className="absolute -right-2 -top-2 z-10">
          <ThemeToggleButton variant="compact" />
        </div>

        <div className="mb-5 flex flex-col items-center text-center">
          <CompoundBrandGlyph className="mb-3.5 h-12 w-12" />
          <h1 className="text-lg font-extrabold tracking-tight text-ink">
            解锁 CompoundOS
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-ink-muted">
            输入个人访问口令进入工作台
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
                placeholder="输入访问口令"
                className={`input-obsidian h-12 w-full rounded-xl pl-4 pr-12 font-mono text-sm tracking-[0.22em] placeholder:font-sans placeholder:tracking-normal ${
                  error ? 'border-coral-accent/55' : ''
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPin((s) => !s)}
                title={showPin ? '隐藏口令' : '显示口令'}
                aria-label={showPin ? '隐藏口令' : '显示口令'}
                className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-ink-muted transition hover:bg-[var(--surface-tint-hover)] hover:text-ink"
              >
                {showPin ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>

            {error && (
              <p
                role="alert"
                className="mt-2 rounded-xl border border-coral-accent/35 bg-coral-accent/12 px-3 py-1.5 text-xs font-medium text-coral-ink"
              >
                {error}
              </p>
            )}
          </div>

          {/* Tactile Soft Keypad (optional alongside direct keyboard input) */}
          <div
            aria-label="快捷数字键盘"
            className="tactile-well grid grid-cols-3 gap-2 rounded-2xl p-2.5"
          >
            {KEYPAD_DIGITS.map((digit) => (
              <button
                key={digit}
                type="button"
                disabled={submitting}
                onClick={() => appendDigit(digit)}
                className="btn-secondary flex h-11 items-center justify-center font-mono text-base font-bold tabular-nums text-ink"
              >
                {digit}
              </button>
            ))}

            <button
              type="button"
              disabled={submitting || pin.length === 0}
              onClick={handleClear}
              aria-label="清空口令"
              title="清空口令"
              className="btn-secondary flex h-11 items-center justify-center text-ink-muted"
            >
              <RotateCcw className="h-4 w-4" />
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => appendDigit('0')}
              className="btn-secondary flex h-11 items-center justify-center font-mono text-base font-bold tabular-nums text-ink"
            >
              0
            </button>

            <button
              type="button"
              disabled={submitting || pin.length === 0}
              onClick={handleBackspace}
              aria-label="退格"
              title="退格"
              className="btn-secondary flex h-11 items-center justify-center text-amber-ink"
            >
              <Delete className="h-4 w-4" />
            </button>
          </div>

          <button
            type="submit"
            disabled={submitting || pin.trim().length === 0}
            className="btn-primary flex h-11 w-full items-center justify-center gap-2 text-xs font-bold"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>验证中…</span>
              </>
            ) : (
              <>
                <span>进入工作台</span>
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </form>
      </div>
    </ModalShell>
  );
}
