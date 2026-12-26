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
    <div className="flex min-h-screen items-center justify-center bg-[#14161f] px-4 text-[#f7f8fc]">
      <div className="tactile-card w-full max-w-md rounded-2xl border border-[#ff6b81]/30 p-6 text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#ff6b81]/15 text-[#ff6b81]">
          <AlertTriangle className="h-6 w-6" />
        </div>
        <h1 className="text-lg font-bold text-[#f7f8fc]">工作台遇到临时异常</h1>
        <p className="mt-2 text-xs leading-relaxed text-[#a1a7b8]">
          {error.message || '当前视图渲染中断，已自动隔离故障，你的云端数据安全无损。'}
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#ffb627] px-4 py-2 text-xs font-semibold text-[#14161f] hover:brightness-105"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            重试渲染
          </button>
          <button
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined') window.location.reload();
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2 text-xs font-medium text-[#e4e7f0] hover:bg-white/[0.08]"
          >
            刷新页面
          </button>
        </div>
      </div>
    </div>
  );
}
