'use client';

import { useMemo, useState } from 'react';
import { BookOpenCheck, Check, Trash2, X } from 'lucide-react';
import type { BookItem, BookTocChapter, ToastTone } from '@/types/compound';
import {
  buildBookTocWarmupPrompt,
  parseBookTocInput,
} from '@/lib/book-toc';
import { ModalShell } from '@/components/ModalShell';
import { AiLaunchBar } from '@/components/AiLaunchBar';

interface BookTocModalProps {
  open: boolean;
  book: BookItem;
  existingChapters: BookTocChapter[];
  onClose: () => void;
  onSave: (chapters: BookTocChapter[]) => void;
  onToast: (msg: string, xp?: number, tone?: ToastTone) => void;
}

function serializeChaptersToText(chapters: readonly BookTocChapter[]): string {
  return chapters
    .map((ch) => {
      const pagePart =
        ch.startPage !== null
          ? ch.endPage !== null && ch.endPage !== ch.startPage
            ? ` p.${ch.startPage}-${ch.endPage}`
            : ` p.${ch.startPage}`
          : '';
      const kwPart =
        ch.keywords.length > 0 ? ` | ${ch.keywords.join('、')}` : '';
      return `${ch.chapter} ${ch.title}${pagePart}${kwPart}`;
    })
    .join('\n');
}

export function BookTocModal({
  open,
  book,
  existingChapters,
  onClose,
  onSave,
  onToast,
}: BookTocModalProps) {
  const [rawInput, setRawInput] = useState(() =>
    existingChapters.length > 0 ? serializeChaptersToText(existingChapters) : '',
  );

  const parsedChapters = useMemo(
    () => parseBookTocInput(rawInput),
    [rawInput],
  );

  const warmupPrompt = useMemo(
    () => buildBookTocWarmupPrompt(book.title, book.author),
    [book.author, book.title],
  );

  if (!open) return null;

  function handleSaveToc() {
    if (rawInput.trim() && parsedChapters.length === 0) {
      onToast(
        '未能解析出章节，请检查每行格式或直接粘贴 AI 返回的 JSON',
        undefined,
        'error',
      );
      return;
    }
    onSave(parsedChapters);
    onToast(
      parsedChapters.length > 0
        ? `已保存《${book.title}》目录地图（${parsedChapters.length} 章）`
        : `已清空《${book.title}》目录地图`,
    );
    onClose();
  }

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      ariaLabel={`配置《${book.title}》章节目录地图`}
      panelClassName="surface-elevated flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl"
    >
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-hairline px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-accent/35 bg-amber-accent/14 text-amber-ink">
            <BookOpenCheck className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-extrabold text-ink sm:text-[15px]">
              《{book.title}》章节目录地图
            </h2>
            <p className="truncate text-[11px] text-ink-muted">
              记页码（如 80 到 120 页）或章节时自动命中标题与核心概念
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭目录地图弹窗"
          className="btn-secondary flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-ink-2 sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scroll Body */}
      <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 pb-safe">
        {/* Step 1: AI Warmup Prompt */}
        <div className="tactile-well space-y-2.5 rounded-2xl p-3.5">
          <div className="space-y-0.5">
            <p className="text-xs font-bold text-ink">
              1. 让 AI 先帮我梳理这本书目录
            </p>
            <p className="text-[11px] text-ink-muted">
              一键复制预热提示词去任意 AI，把返回的 JSON 数组或纯文本目录粘回下方自动解析
            </p>
          </div>
          <AiLaunchBar
            prompt={warmupPrompt}
            pillar="reading"
            label="目录梳理预热提示词"
            compact
            onToast={onToast}
          />
        </div>

        {/* Step 2: Paste TOC */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="book-toc-raw-input"
              className="text-xs font-bold text-ink"
            >
              2. 粘贴目录 JSON 或章节文本
            </label>
            {rawInput && (
              <button
                type="button"
                onClick={() => setRawInput('')}
                className="btn-tertiary inline-flex min-h-[44px] touch-manipulation items-center gap-1 rounded-lg px-2.5 text-[11px] text-ink-muted sm:min-h-[32px] sm:px-2"
              >
                <Trash2 className="h-3 w-3" />
                <span>清空</span>
              </button>
            )}
          </div>
          <textarea
            id="book-toc-raw-input"
            rows={6}
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            placeholder={[
              '支持 JSON 数组或逐行文本，例如：',
              '第 1 章 复利的惊人力量 p.1-34 | 1% 改进、潜在势能平台期',
              '第 2 章 习惯塑造身份 p.35-62 | 身份投票、行为改变三层模型',
              '第 3 章 四步建立更好习惯 p.63-92 | 提示、渴求、反应、奖赏',
            ].join('\n')}
            className="input-obsidian w-full resize-y rounded-xl px-3 py-2.5 font-mono text-xs leading-relaxed"
          />
        </div>

        {/* Step 3: Live Parsed Preview */}
        <div className="tactile-well rounded-2xl p-3.5">
          <div className="mb-2 flex items-center justify-between text-[11px]">
            <span className="font-semibold text-ink-2">解析预览</span>
            <span className="font-mono font-bold tabular-nums text-amber-ink">
              {parsedChapters.length} 章
            </span>
          </div>

          {parsedChapters.length === 0 ? (
            <p className="py-2 text-center text-[11px] text-ink-muted">
              粘贴目录后自动解析出章节号、起止页码与关键词
            </p>
          ) : (
            <ul className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
              {parsedChapters.map((ch, idx) => (
                <li
                  key={`${ch.chapter}-${idx}`}
                  className="rounded-xl border border-hairline bg-surface px-3 py-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 font-bold text-ink">
                      <span className="mr-1.5 text-amber-ink">{ch.chapter}</span>
                      {ch.title}
                    </span>
                    {ch.startPage !== null && (
                      <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-ink-muted">
                        p.{ch.startPage}
                        {ch.endPage !== null && ch.endPage !== ch.startPage
                          ? `–${ch.endPage}`
                          : ''}
                      </span>
                    )}
                  </div>
                  {ch.keywords.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {ch.keywords.map((kw) => (
                        <span
                          key={kw}
                          className="rounded-md border border-amber-accent/25 bg-amber-accent/10 px-1.5 py-0.5 text-[10.5px] text-amber-ink"
                        >
                          {kw}
                        </span>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Footer */}
      <div className="flex shrink-0 items-center justify-end gap-2 border-t border-hairline px-5 py-3 pb-safe">
        <button
          type="button"
          onClick={onClose}
          className="btn-secondary min-h-[40px] px-4 text-xs sm:min-h-[36px]"
        >
          取消
        </button>
        <button
          type="button"
          onClick={handleSaveToc}
          className="btn-mango inline-flex min-h-[40px] items-center gap-1.5 px-4 text-xs font-extrabold sm:min-h-[36px]"
        >
          <Check className="h-3.5 w-3.5 stroke-[2.6]" />
          <span>
            {parsedChapters.length > 0
              ? `保存 ${parsedChapters.length} 章目录`
              : '清空并保存'}
          </span>
        </button>
      </div>
    </ModalShell>
  );
}
