'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  FileText,
  Loader2,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  ApiErrorResponse,
  CreateVocabCardsResponse,
  VocabDeckKey,
} from '@/types/compound';
import {
  VOCAB_DECK_META,
  VOCAB_DECK_ORDER,
  parseVocabCardsRawText,
} from './vocab-utils';

type ImportMode = 'bulk' | 'single';

interface VocabImportModalProps {
  open: boolean;
  initialDeck: VocabDeckKey;
  onClose: () => void;
  onImported: (result: {
    deck: VocabDeckKey;
    insertedCount: number;
    skippedCount: number;
  }) => Promise<void> | void;
  onToast: (msg: string, xp?: number) => void;
}

export function VocabImportModal({
  open,
  initialDeck,
  onClose,
  onImported,
  onToast,
}: VocabImportModalProps) {
  const [deck, setDeck] = useState<VocabDeckKey>(initialDeck);
  const [mode, setMode] = useState<ImportMode>('bulk');
  const [rawText, setRawText] = useState('');

  // Single-card fields
  const [singleWord, setSingleWord] = useState('');
  const [singlePhonetic, setSinglePhonetic] = useState('');
  const [singleMeaning, setSingleMeaning] = useState('');
  const [singleExample, setSingleExample] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const parsedPreview = useMemo(
    () => parseVocabCardsRawText(rawText),
    [rawText],
  );

  if (!open) return null;

  const deckMeta = VOCAB_DECK_META[deck];

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    let payload: Record<string, unknown>;
    if (mode === 'bulk') {
      if (parsedPreview.length === 0) {
        setError('请粘贴至少一个有效单词（支持 word - 释义、CSV 或每行一词）');
        return;
      }
      payload = {
        deck,
        cards: parsedPreview,
      };
    } else {
      const cleanWord = singleWord.trim();
      if (!cleanWord) {
        setError('请输入单词或表达');
        return;
      }
      payload = {
        deck,
        word: cleanWord,
        phonetic: singlePhonetic.trim() || null,
        meaning: singleMeaning.trim() || null,
        example: singleExample.trim() || null,
      };
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/vocab/cards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = (await res.json().catch(() => null)) as
        | CreateVocabCardsResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        setError(
          data && !data.ok && data.error
            ? data.error
            : '词条入库失败，请稍后重试',
        );
        return;
      }

      if (mode === 'bulk') {
        setRawText('');
      } else {
        setSingleWord('');
        setSinglePhonetic('');
        setSingleMeaning('');
        setSingleExample('');
      }

      await onImported({
        deck,
        insertedCount: data.inserted_count,
        skippedCount: data.skipped_count,
      });

      const skipHint =
        data.skipped_count > 0 ? `（自动跳过重复 ${data.skipped_count} 词）` : '';
      onToast(
        data.inserted_count > 0
          ? `已入库 ${data.inserted_count} 词至「${deckMeta.name}」${skipHint}`
          : `所有词条已存在于「${deckMeta.name}」中，未重复添加`,
      );
      onClose();
    } catch {
      setError('网络连接异常，词条入库失败');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="批量粘贴导入词汇"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="surface-elevated flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl ring-1 ring-white/[0.08] sm:rounded-xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-[#f2f3f5] sm:text-[15px]">
              导入词库卡片
            </h2>
            <p className="truncate text-[11px] text-[#6c727f]">
              支持 word - 释义、CSV 或纯词表，自动去重
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭导入抽屉"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1c1e22] text-[#8a8f98] transition hover:bg-[#252830] hover:text-[#f2f3f5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <form
          onSubmit={handleSubmit}
          className="flex flex-1 flex-col overflow-y-auto px-5 py-4 pb-safe"
        >
          <div className="space-y-4">
            {/* Target Deck Picker */}
            <div>
              <span className="mb-1.5 block text-xs font-medium text-[#a1a6b0]">
                目标词库
              </span>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {VOCAB_DECK_ORDER.map((key) => {
                  const meta = VOCAB_DECK_META[key];
                  const active = deck === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setDeck(key)}
                      className={`flex h-9 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition active:scale-[0.98] ${
                        active
                          ? 'bg-[#f2f3f5] font-semibold text-[#0c0d0f]'
                          : 'bg-[#1c1e22] text-[#a1a6b0] hover:bg-[#252830] hover:text-[#f2f3f5]'
                      }`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${meta.dotColor}`} />
                      <span className="truncate">{meta.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Mode Tabs */}
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#0c0d0f] p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('bulk');
                  setError(null);
                }}
                className={`flex h-8 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition ${
                  mode === 'bulk'
                    ? 'bg-[#1c1e22] text-[#f2f3f5]'
                    : 'text-[#6c727f] hover:text-[#d4d7de]'
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                <span>批量粘贴</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('single');
                  setError(null);
                }}
                className={`flex h-8 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition ${
                  mode === 'single'
                    ? 'bg-[#1c1e22] text-[#f2f3f5]'
                    : 'text-[#6c727f] hover:text-[#d4d7de]'
                }`}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>单条添加</span>
              </button>
            </div>

            {mode === 'bulk' ? (
              <div className="space-y-3">
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label
                      htmlFor="vocab-bulk-textarea"
                      className="text-xs font-medium text-[#a1a6b0]"
                    >
                      词表文本
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRawText(deckMeta.sampleLines)}
                        className="h-7 rounded-md bg-[#1c1e22] px-2.5 text-[11px] font-medium text-[#d4d7de] transition hover:bg-[#252830]"
                      >
                        填入示例
                      </button>
                      {rawText.trim().length > 0 && (
                        <button
                          type="button"
                          onClick={() => setRawText('')}
                          className="inline-flex h-7 items-center gap-1 rounded-md bg-[#1c1e22] px-2 text-[11px] text-[#8a8f98] transition hover:bg-[#252830] hover:text-[#f2f3f5]"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>清空</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <textarea
                    id="vocab-bulk-textarea"
                    rows={6}
                    value={rawText}
                    onChange={(e) => {
                      setRawText(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder={[
                      '每行一个词条，支持混贴：',
                      'ubiquitous - 无处不在的',
                      'idempotent, 幂等的, Retries must be idempotent.',
                      'resilient /rɪˈzɪl.jənt/ 有韧性的 | Stay resilient.',
                    ].join('\n')}
                    className="w-full resize-y rounded-lg bg-[#0c0d0f] px-3 py-2.5 font-mono text-xs leading-relaxed text-[#f2f3f5] placeholder:text-[#5c616b] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
                  />
                </div>

                {/* Live Parse Preview */}
                <div className="rounded-lg bg-[#0c0d0f]/75 p-3">
                  <div className="mb-2 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-[#8a8f98]">实时解析预览</span>
                    <span className="font-medium tabular-nums text-[#d99b43]">
                      已解析 {parsedPreview.length} 词
                    </span>
                  </div>

                  {parsedPreview.length === 0 ? (
                    <p className="py-2 text-center text-[11px] text-[#5c616b]">
                      粘贴词表后在此展示结构化预览
                    </p>
                  ) : (
                    <div className="max-h-40 divide-y divide-white/[0.05] overflow-y-auto pr-1">
                      {parsedPreview.slice(0, 40).map((item, idx) => (
                        <div
                          key={`${item.word.toLowerCase()}-${idx}`}
                          className="flex flex-col gap-0.5 py-1.5 text-xs sm:flex-row sm:items-baseline sm:justify-between sm:gap-3"
                        >
                          <div className="flex min-w-0 flex-wrap items-baseline gap-1.5">
                            <span className="font-medium text-[#f2f3f5]">
                              {item.word}
                            </span>
                            {item.phonetic && (
                              <span className="font-mono text-[11px] text-[#6c727f]">
                                {item.phonetic}
                              </span>
                            )}
                          </div>
                          <div className="min-w-0 text-[11px] text-[#8a8f98] sm:text-right">
                            <span className="break-words">
                              {item.meaning || '纯词条'}
                            </span>
                            {item.example && (
                              <span className="ml-1.5 text-[#5c616b]">· 含例句</span>
                            )}
                          </div>
                        </div>
                      ))}
                      {parsedPreview.length > 40 && (
                        <div className="py-2 text-center text-[11px] text-[#6c727f]">
                          还有 {parsedPreview.length - 40} 个词条待入库…
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="single-word"
                      className="mb-1 block text-xs font-medium text-[#a1a6b0]"
                    >
                      单词 / 表达 <span className="text-[#d99b43]">*</span>
                    </label>
                    <input
                      id="single-word"
                      type="text"
                      value={singleWord}
                      onChange={(e) => {
                        setSingleWord(e.target.value);
                        if (error) setError(null);
                      }}
                      placeholder="例如：idempotent 或 ship fast"
                      className="h-10 w-full rounded-lg bg-[#0c0d0f] px-3 text-sm text-[#f2f3f5] placeholder:text-[#5c616b] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="single-phonetic"
                      className="mb-1 block text-xs font-medium text-[#a1a6b0]"
                    >
                      音标（选填）
                    </label>
                    <input
                      id="single-phonetic"
                      type="text"
                      value={singlePhonetic}
                      onChange={(e) => setSinglePhonetic(e.target.value)}
                      placeholder="例如：/ˌaɪ.dɛmˈpoʊ.tənt/"
                      className="h-10 w-full rounded-lg bg-[#0c0d0f] px-3 font-mono text-xs text-[#f2f3f5] placeholder:text-[#5c616b] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="single-meaning"
                    className="mb-1 block text-xs font-medium text-[#a1a6b0]"
                  >
                    中文释义（选填）
                  </label>
                  <input
                    id="single-meaning"
                    type="text"
                    value={singleMeaning}
                    onChange={(e) => setSingleMeaning(e.target.value)}
                    placeholder="例如：adj. 幂等的"
                    className="h-10 w-full rounded-lg bg-[#0c0d0f] px-3 text-sm text-[#f2f3f5] placeholder:text-[#5c616b] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
                  />
                </div>

                <div>
                  <label
                    htmlFor="single-example"
                    className="mb-1 block text-xs font-medium text-[#a1a6b0]"
                  >
                    语境例句（选填）
                  </label>
                  <textarea
                    id="single-example"
                    rows={2}
                    value={singleExample}
                    onChange={(e) => setSingleExample(e.target.value)}
                    placeholder="例如：Payment retry endpoints must be idempotent."
                    className="w-full resize-none rounded-lg bg-[#0c0d0f] px-3 py-2 text-sm text-[#f2f3f5] placeholder:text-[#5c616b] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
                  />
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-lg bg-[#d97777]/12 px-3 py-2 text-xs text-[#e29797]">
                {error}
              </div>
            )}

            {/* Submit Bar */}
            <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={onClose}
                className="flex h-10 items-center justify-center rounded-lg bg-[#1c1e22] px-4 text-xs font-medium text-[#a1a6b0] transition hover:bg-[#252830] hover:text-[#f2f3f5] sm:min-w-[88px]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={
                  submitting ||
                  (mode === 'bulk' ? parsedPreview.length === 0 : !singleWord.trim())
                }
                className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#f2f3f5] px-5 text-xs font-semibold text-[#0c0d0f] transition hover:bg-white active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-35 sm:flex-none sm:min-w-[180px]"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>入库中…</span>
                  </>
                ) : (
                  <>
                    <Upload className="h-3.5 w-3.5" />
                    <span>
                      {mode === 'bulk'
                        ? `入库 ${parsedPreview.length} 词至${deckMeta.name}`
                        : `添加到${deckMeta.name}`}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
