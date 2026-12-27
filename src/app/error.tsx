'use client';

import { useEffect } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[CompoundOS AppError]', error);
  }, [error]);

  return (
    <div className="cockpit-bg flex min-h-screen items-center justify-center px-4 text-ink">
      <div className="tactile-card w-full max-w-md rounded-[22px] border-coral-accent/35 p-6 text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-coral-accent/15 text-coral-ink">
          <AlertTriangle className="h-6 w-6" />
        </div>
        <h1 className="text-lg font-bold text-ink">工作台遇到临时异常</h1>
        <p className="mt-2 text-xs leading-relaxed text-ink-muted">
          {error.message || '当前视图渲染中断，已自动隔离故障，你的云端数据安全无损。'}
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => reset()}
            className="btn-primary inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            重试渲染
          </button>
          <button
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined') window.location.reload();
            }}
            className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium"
          >
            刷新页面
          </button>
        </div>
      </div>
    </div>
  );
}
