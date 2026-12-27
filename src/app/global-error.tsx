'use client';

import Link from 'next/link';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="zh-CN">
      <body className="flex min-h-screen items-center justify-center bg-[#F6F7F4] px-4 text-[#1C2A2B]">
        <div className="w-full max-w-md rounded-[22px] border border-[#1D3E42]/10 bg-white p-6 text-center shadow-[0_12px_32px_rgba(29,62,66,0.1)]">
          <h1 className="text-lg font-bold">CompoundOS 根容器发生异常</h1>
          <p className="mt-2 text-xs leading-relaxed text-[#5E6D6E]">
            {error.message || '页面发生未预期错误，请点击下方按钮恢复。'}
          </p>
          <div className="mt-5 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => reset()}
              className="min-h-[40px] rounded-xl bg-[#1D3E42] px-4 py-2 text-xs font-semibold text-white"
            >
              重新加载
            </button>
            <Link
              href="/"
              className="inline-flex min-h-[40px] items-center rounded-xl border border-[#1D3E42]/15 px-4 py-2 text-xs text-[#1C2A2B]"
            >
              返回首页
            </Link>
          </div>
        </div>
      </body>
    </html>
  );
}
