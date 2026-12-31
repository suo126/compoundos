'use client';

import { useMemo, useState } from 'react';
import { ArrowRight, Copy, Plus, Trash2 } from 'lucide-react';
import type { BookItem, BookTocChapter } from '@/types/compound';
import {
  buildBookTocWarmupPrompt,
  parseBookTocInput,
} from '@/lib/book-toc';
import { serializeBookTocChapters } from '@/lib/v2/v22';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import { useV2 } from '../context';
import { Button, SectionLabel, Sheet } from '../ui';

export function BookTocSheet({
  book,
  existingChapters,
  onClose,
  onSave,
}: {
  book: BookItem | null;
  existingChapters: BookTocChapter[];
  onClose: () => void;
  onSave: (book: BookItem, chapters: BookTocChapter[]) => void;
}) {
  if (!book) return null;
  return (
    <BookTocSheetInner
      key={`${book.id}:${existingChapters.length}`}
      book={book}
      existingChapters={existingChapters}
      onClose={onClose}
      onSave={onSave}
    />
  );
}

interface EditableChapter {
  uid: string;
  chapter: string;
  title: string;
  startPage: string;
  endPage: string;
  keywordsText: string;
}

function toEditable(list: readonly BookTocChapter[]): EditableChapter[] {
  return list.map((ch, idx) => ({
    uid: `ch-${idx}-${ch.chapter}`,
    chapter: ch.chapter,
    title: ch.title,
    startPage: ch.startPage !== null ? String(ch.startPage) : '',
    endPage: ch.endPage !== null ? String(ch.endPage) : '',
    keywordsText: ch.keywords.join('、'),
  }));
}

function parseOptionalPage(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.min(5000, Math.round(num));
}

function toBookTocChapters(items: readonly EditableChapter[]): BookTocChapter[] {
  const out: BookTocChapter[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const it = items[i]!;
    const chapter = it.chapter.trim() || `第 ${i + 1} 章`;
    const title = it.title.trim();
    if (!title) continue;
    const startPage = parseOptionalPage(it.startPage);
    const endPage = parseOptionalPage(it.endPage);
    const keywords = it.keywordsText
      .split(/[、,，;；/]+/)
      .map((k) => k.trim())
      .filter(Boolean)
      .slice(0, 10);
    out.push({
      chapter: chapter.slice(0, 60),
      title: title.slice(0, 160),
      startPage,
      endPage,
      keywords,
    });
  }
  return out;
}

function BookTocSheetInner({
  book,
  existingChapters,
  onClose,
  onSave,
}: {
  book: BookItem;
  existingChapters: BookTocChapter[];
  onClose: () => void;
  onSave: (book: BookItem, chapters: BookTocChapter[]) => void;
}) {
  const { navigate, setOutputPreset, toast } = useV2();
  const [rawText, setRawText] = useState(() =>
    existingChapters.length > 0 ? serializeBookTocChapters(existingChapters) : '',
  );
  const [chapters, setChapters] = useState<EditableChapter[]>(() =>
    toEditable(existingChapters),
  );
  const [parseError, setParseError] = useState<string | null>(null);
  const [fallbackCopy, setFallbackCopy] = useState<string | null>(null);
  const saveLock = useSubmitLock();

  const warmupPrompt = useMemo(
    () => buildBookTocWarmupPrompt(book.title, book.author),
    [book.author, book.title],
  );

  function handleParseOverwrite() {
    const trimmed = rawText.trim();
    if (!trimmed) {
      setChapters([]);
      setParseError(null);
      return;
    }
    const parsed = parseBookTocInput(trimmed);
    if (parsed.length === 0) {
      setParseError('未能解析出章节，请检查每行格式（如：第1章 章名 p.1-24 | 关键词）或粘贴 JSON 数组');
      return;
    }
    setParseError(null);
    setChapters(toEditable(parsed));
    toast(`已解析出 ${parsed.length} 章`);
  }

  function updateField(uid: string, patch: Partial<EditableChapter>) {
    setChapters((prev) => prev.map((it) => (it.uid === uid ? { ...it, ...patch } : it)));
  }

  function removeChapter(uid: string) {
    setChapters((prev) => prev.filter((it) => it.uid !== uid));
  }

  function addChapter() {
    setChapters((prev) => [
      ...prev,
      {
        uid: `new-${Date.now()}-${prev.length}`,
        chapter: `第 ${prev.length + 1} 章`,
        title: '',
        startPage: '',
        endPage: '',
        keywordsText: '',
      },
    ]);
  }

  async function copyWarmupPrompt() {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(warmupPrompt);
        toast('已复制目录预热提示词', 'success');
        return;
      }
    } catch {
      // 降级展开文本框
    }
    setFallbackCopy(warmupPrompt);
    toast('浏览器未开放剪贴板，已展开文本供全选复制');
  }

  function sendPromptToOutput() {
    setOutputPreset({
      text: warmupPrompt,
      source: 'book',
      ref: book.title,
    });
    onClose();
    navigate('output');
  }

  function handleSave() {
    if (!saveLock.tryLock()) return;
    try {
      const normalized = toBookTocChapters(chapters);
      try {
        onSave(book, normalized);
      } catch {
        // demo 或存储异常静默降级
      }
      toast(
        normalized.length > 0
          ? `已保存《${book.title}》目录地图（${normalized.length} 章）`
          : `已清空《${book.title}》目录地图`,
        'success',
      );
      onClose();
    } finally {
      saveLock.release();
    }
  }

  const inputCls =
    'h-11 w-full rounded-[10px] border border-v2-line-strong bg-v2-surface px-3 text-v2-ink outline-none placeholder:text-v2-ink-3 focus:border-v2-accent';

  return (
    <Sheet
      open
      onClose={onClose}
      title={`《${book.title}》目录`}
      wide
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="v2-num text-[13px] text-v2-ink-3">共 {chapters.length} 章</span>
          <div className="flex items-center gap-2">
            {chapters.length > 0 && (
              <Button
                size="md"
                variant="ghost"
                onClick={() => {
                  setChapters([]);
                  setRawText('');
                  setParseError(null);
                }}
              >
                清空
              </Button>
            )}
            <Button size="md" onClick={handleSave} className="min-w-[120px]">
              保存目录
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-6 pt-1">
        {/* 1. 读前预热提示词 */}
        <section aria-label="目录梳理提示词" className="space-y-2.5">
          <SectionLabel>让 AI 梳理目录</SectionLabel>
          <div className="v2-serif max-h-36 overflow-y-auto whitespace-pre-wrap rounded-[12px] bg-v2-well p-3.5 text-[13px] text-v2-ink-2">
            {warmupPrompt}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="md"
              variant="secondary"
              icon={<Copy className="h-4 w-4" />}
              onClick={() => void copyWarmupPrompt()}
            >
              复制提示词
            </Button>
            <Button
              size="md"
              variant="ghost"
              icon={<ArrowRight className="h-4 w-4" />}
              className="text-v2-accent-ink"
              onClick={sendPromptToOutput}
            >
              带去输出
            </Button>
          </div>
          {fallbackCopy && (
            <div className="space-y-2">
              <textarea
                readOnly
                value={fallbackCopy}
                rows={4}
                onFocus={(e) => e.currentTarget.select()}
                aria-label="目录预热提示词文本"
                className="block w-full rounded-[12px] border border-v2-line-strong bg-v2-well p-3 text-v2-ink outline-none"
              />
              <Button size="md" variant="ghost" onClick={() => setFallbackCopy(null)}>
                收起
              </Button>
            </div>
          )}
        </section>

        {/* 2. 批量粘贴与解析 */}
        <section aria-label="粘贴目录文本" className="space-y-2.5 border-t border-v2-line pt-5">
          <SectionLabel>批量粘贴目录</SectionLabel>
          <textarea
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              if (parseError) setParseError(null);
            }}
            rows={5}
            aria-label="目录文本输入"
            placeholder={'第1章 章名 p.1-24 | 关键词、关键词\n也支持直接粘贴 AI 返回的 JSON 数组'}
            className="block w-full resize-y rounded-[12px] border border-v2-line-strong bg-v2-well px-3.5 py-2.5 text-v2-ink outline-none placeholder:text-v2-ink-3 focus:border-v2-accent"
          />
          {parseError && (
            <p role="alert" className="text-[13px] text-v2-danger">
              {parseError}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="md" variant="secondary" onClick={handleParseOverwrite}>
              解析并覆盖列表
            </Button>
            {chapters.length > 0 && (
              <Button
                size="md"
                variant="ghost"
                onClick={() => setRawText(serializeBookTocChapters(toBookTocChapters(chapters)))}
              >
                回写到文本框
              </Button>
            )}
          </div>
        </section>

        {/* 3. 逐章编辑列表 */}
        <section aria-label="章节列表" className="space-y-3 border-t border-v2-line pt-5">
          <SectionLabel>章节列表（保存时以此为准）</SectionLabel>
          {chapters.length === 0 ? (
            <p className="text-[14px] text-v2-ink-3">还没有章节。粘贴上方文本后解析，或手动加一章。</p>
          ) : (
            <ul className="divide-y divide-v2-line border-t border-v2-line">
              {chapters.map((ch, idx) => (
                <li key={ch.uid} className="space-y-2.5 py-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={ch.chapter}
                      onChange={(e) => updateField(ch.uid, { chapter: e.target.value })}
                      placeholder={`第 ${idx + 1} 章`}
                      aria-label={`第 ${idx + 1} 项章节编号`}
                      className={`${inputCls} w-28 shrink-0`}
                    />
                    <input
                      value={ch.title}
                      onChange={(e) => updateField(ch.uid, { title: e.target.value })}
                      placeholder="章节标题"
                      aria-label={`第 ${idx + 1} 项章节标题`}
                      className={`${inputCls} min-w-[160px] flex-1`}
                    />
                    <Button
                      size="md"
                      variant="danger"
                      icon={<Trash2 className="h-4 w-4" />}
                      aria-label={`删除${ch.chapter || `第 ${idx + 1} 章`}`}
                      onClick={() => removeChapter(ch.uid)}
                      className="px-3"
                    >
                      删除
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-[100px_100px_minmax(0,1fr)]">
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={5000}
                      value={ch.startPage}
                      onChange={(e) => updateField(ch.uid, { startPage: e.target.value })}
                      placeholder="起始页"
                      aria-label={`第 ${idx + 1} 项起始页`}
                      className={`${inputCls} v2-num`}
                    />
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={5000}
                      value={ch.endPage}
                      onChange={(e) => updateField(ch.uid, { endPage: e.target.value })}
                      placeholder="结束页"
                      aria-label={`第 ${idx + 1} 项结束页`}
                      className={`${inputCls} v2-num`}
                    />
                    <input
                      value={ch.keywordsText}
                      onChange={(e) => updateField(ch.uid, { keywordsText: e.target.value })}
                      placeholder="关键词（顿号或逗号分隔）"
                      aria-label={`第 ${idx + 1} 项关键词`}
                      className={`${inputCls} col-span-2 sm:col-span-1`}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
          <Button
            size="md"
            variant="secondary"
            icon={<Plus className="h-4 w-4" />}
            onClick={addChapter}
          >
            + 加一章
          </Button>
        </section>
      </div>
    </Sheet>
  );
}
