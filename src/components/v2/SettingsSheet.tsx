'use client';

import { useEffect, useState } from 'react';
import { ArrowUpRight, Lock, Moon, Sun } from 'lucide-react';
import { readStoredTheme, setThemePreference, type AppTheme } from '@/lib/theme-core';
import { DEMO_MODE } from '@/lib/v2/client';
import { Sheet, cx } from './ui';

export function SettingsSheet({
  open,
  onClose,
  onLocked,
}: {
  open: boolean;
  onClose: () => void;
  onLocked: () => void;
}) {
  const [theme, setTheme] = useState<AppTheme>('light');

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => setTheme(readStoredTheme(window.localStorage)), 0);
    return () => window.clearTimeout(t);
  }, [open]);

  function choose(next: AppTheme) {
    setTheme(setThemePreference(next, window.localStorage, document));
  }

  async function lock() {
    try {
      await fetch('/api/auth', { method: 'DELETE' });
    } catch {
      // ignore
    }
    onClose();
    onLocked();
  }

  return (
    <Sheet open={open} onClose={onClose} title="设置">
      <div className="flex flex-col gap-6 pt-2">
        <section>
          <h3 className="text-[13px] font-semibold text-v2-ink-3">外观</h3>
          <div role="radiogroup" aria-label="外观" className="mt-2 grid grid-cols-2 gap-2 rounded-[14px] bg-v2-well p-1">
            {(
              [
                { id: 'light', label: '浅色', Icon: Sun },
                { id: 'dark', label: '深色', Icon: Moon },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={theme === id}
                onClick={() => choose(id)}
                className={cx(
                  'flex h-10 items-center justify-center gap-2 rounded-[10px] text-[15px] font-medium transition-colors',
                  theme === id ? 'bg-v2-surface text-v2-ink shadow-[0_1px_2px_rgb(0_0_0/0.08)]' : 'text-v2-ink-2',
                )}
              >
                <Icon aria-hidden className="h-4 w-4" />
                {label}
              </button>
            ))}
          </div>
        </section>

        <section className="divide-y divide-v2-line rounded-[14px] border border-v2-line">
          <a
            href="/legacy"
            className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-v2-well"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-medium text-v2-ink">旧功能</span>
              <span className="block text-[13px] text-v2-ink-3">英语 / 编程 / 阅读 / 周复盘等 v1 页面，暂时保留</span>
            </span>
            <ArrowUpRight aria-hidden className="h-4 w-4 text-v2-ink-3" />
          </a>
          {!DEMO_MODE && (
            <button
              type="button"
              onClick={() => void lock()}
              className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-v2-well"
            >
              <span className="flex-1 text-[15px] font-medium text-v2-ink">锁定</span>
              <Lock aria-hidden className="h-4 w-4 text-v2-ink-3" />
            </button>
          )}
        </section>
        {DEMO_MODE && <p className="text-[13px] text-v2-ink-3">演示模式：数据是假的，不会写入数据库。</p>}
      </div>
    </Sheet>
  );
}
