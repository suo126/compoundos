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
    <html lang="zh-CN" className="dark">
      <body className="flex min-h-screen items-center justify-center bg-[#14161f] px-4 text-[#f7f8fc]">
        <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#1b1f2c] p-6 text-center shadow-2xl">
          <h1 className="text-lg font-bold">CompoundOS 根容器发生异常</h1>
          <p className="mt-2 text-xs leading-relaxed text-[#a1a7b8]">
            {error.message || '页面发生未预期错误，请点击下方按钮恢复。'}
          </p>
          <div className="mt-5 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => reset()}
              className="min-h-[40px] rounded-xl bg-[#ffb627] px-4 py-2 text-xs font-semibold text-[#14161f]"
            >
              重新加载
            </button>
            <Link
              href="/"
              className="inline-flex min-h-[40px] items-center rounded-xl border border-white/15 px-4 py-2 text-xs text-[#e4e7f0]"
            >
              返回首页
            </Link>
          </div>
        </div>
      </body>
    </html>
  );
}
