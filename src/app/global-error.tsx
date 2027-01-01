'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { clearCompoundOsCorruptedCache } from '@/lib/storage-hygiene';
import { captureClientException } from '@/lib/observability-client';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    captureClientException(error, { tags: { boundary: 'global' } });
  }, [error]);

  return (
    <html lang="zh-CN">
      <body className="flex min-h-screen items-center justify-center bg-[#FAF6EF] px-4 text-[#1F1A17]">
        <div className="w-full max-w-md rounded-[24px] border border-[#1F1A17]/10 bg-[#FFFDF9] p-6 text-center shadow-[0_8px_28px_rgba(31,26,23,0.08)]">
          <h1 className="text-lg font-bold">CompoundOS 根容器发生异常</h1>
          <p className="mt-2 text-xs leading-relaxed text-[#6B5F55]">
            {error.message || '页面发生未预期错误，请点击下方按钮恢复。'}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => reset()}
              className="min-h-[40px] rounded-xl bg-[#1F1A17] px-4 py-2 text-xs font-semibold text-[#FFFDF9]"
            >
              重新加载
            </button>
            <button
              type="button"
              onClick={() => {
                clearCompoundOsCorruptedCache();
                if (typeof window !== 'undefined') window.location.reload();
                else reset();
              }}
              className="min-h-[40px] rounded-xl border border-[#DCD1C0] bg-[#F2EBE0] px-3.5 py-2 text-xs font-semibold text-[#1F1A17]"
            >
              清理损坏本地缓存
            </button>
            <Link
              href="/"
              className="inline-flex min-h-[40px] items-center rounded-xl border border-[#DCD1C0] px-4 py-2 text-xs text-[#1F1A17]"
            >
              返回首页
            </Link>
          </div>
          <p className="mt-3 text-[11px] text-[#6B5F55]">
            清理本地缓存不会影响已保存的云端数据。
          </p>
        </div>
      </body>
    </html>
  );
}
