'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  FileText,
  Loader2,
  Plus,
  Sparkles,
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
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 backdrop-blur-md sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="surface-elevated flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-zinc-800/90 sm:rounded-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-800/80 px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/12 text-sky-400">
              <Upload className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-zinc-100 sm:text-base">
                批量导入词库卡片
              </h2>
              <p className="truncate text-[11px] text-zinc-500">
                从四级网站、推文或笔记直接复制粘贴，自动解析去重入库
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭导入抽屉"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <form
          onSubmit={handleSubmit}
          className="flex flex-1 flex-col overflow-y-auto px-4 py-4 pb-safe sm:px-5"
        >
          <div className="space-y-4">
            {/* Target Deck Picker */}
            <div>
              <span className="mb-2 block text-xs font-medium text-zinc-400">
                目标词库
              </span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {VOCAB_DECK_ORDER.map((key) => {
                  const meta = VOCAB_DECK_META[key];
                  const active = deck === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setDeck(key)}
                      className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition active:scale-[0.98] ${
                        active
                          ? `${meta.accentBorder} ${meta.accentBg} ${meta.accentText}`
                          : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                      }`}
                    >
                      <span className={`h-2 w-2 rounded-full ${meta.dotColor}`} />
                      <span className="truncate">{meta.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Mode Tabs */}
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-zinc-900/90 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('bulk');
                  setError(null);
                }}
                className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition ${
                  mode === 'bulk'
                    ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                <span>批量粘贴导入</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('single');
                  setError(null);
                }}
                className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition ${
                  mode === 'single'
                    ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>单条精细添加</span>
              </button>
            </div>

            {mode === 'bulk' ? (
              <div className="space-y-3">
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label
                      htmlFor="vocab-bulk-textarea"
                      className="text-xs font-medium text-zinc-300"
                    >
                      粘贴词表文本（支持多种格式混贴）
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRawText(deckMeta.sampleLines)}
                        className="inline-flex min-h-[44px] items-center gap-1 rounded-xl bg-zinc-900 px-3 text-xs font-medium text-sky-300 transition hover:bg-zinc-800"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>填入示例</span>
                      </button>
                      {rawText.trim().length > 0 && (
                        <button
                          type="button"
                          onClick={() => setRawText('')}
                          className="inline-flex min-h-[44px] items-center gap-1 rounded-xl bg-zinc-900 px-3 text-xs font-medium text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-200"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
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
                      '每行一个词条，自动兼容以下任意格式：',
                      'ubiquitous - 无处不在的',
                      'idempotent, 幂等的, Retries must be idempotent.',
                      'resilient /rɪˈzɪl.jənt/ 有韧性的 | Stay resilient under pressure.',
                      '或直接每行粘贴纯单词列表',
                    ].join('\n')}
                    className="w-full resize-y rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-3 font-mono text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-sky-500/60 focus:outline-none focus:ring-1 focus:ring-sky-500/25"
                  />
                </div>

                {/* Live Parse Preview */}
                <div className="rounded-xl bg-zinc-950/75 p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-zinc-400">
                      实时解析预览
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                        parsedPreview.length > 0
                          ? 'bg-sky-500/15 text-sky-300'
                          : 'bg-zinc-900 text-zinc-500'
                      }`}
                    >
                      已解析 {parsedPreview.length} 词
                    </span>
                  </div>

                  {parsedPreview.length === 0 ? (
                    <p className="py-3 text-center text-[11px] text-zinc-600">
                      在上方粘贴词表后，此处将实时展示结构化识别结果（入库时自动去重）
                    </p>
                  ) : (
                    <div className="max-h-44 divide-y divide-zinc-800/60 overflow-y-auto pr-1">
                      {parsedPreview.slice(0, 40).map((item, idx) => (
                        <div
                          key={`${item.word.toLowerCase()}-${idx}`}
                          className="flex flex-col gap-0.5 py-2 text-xs sm:flex-row sm:items-baseline sm:justify-between sm:gap-3"
                        >
                          <div className="flex min-w-0 flex-wrap items-baseline gap-1.5">
                            <span className="font-semibold text-zinc-100">
                              {item.word}
                            </span>
                            {item.phonetic && (
                              <span className="font-mono text-[11px] text-zinc-500">
                                {item.phonetic}
                              </span>
                            )}
                          </div>
                          <div className="min-w-0 text-[11px] text-zinc-400 sm:text-right">
                            <span className="break-words">
                              {item.meaning || '（纯词条）'}
                            </span>
                            {item.example && (
                              <span className="ml-1.5 text-zinc-500">
                                · 例句已提取
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                      {parsedPreview.length > 40 && (
                        <div className="py-2 text-center font-mono text-[11px] text-zinc-500">
                          还有 {parsedPreview.length - 40} 个词条待入库…
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* Single Card Entry */
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="single-word"
                      className="mb-1 block text-xs font-medium text-zinc-300"
                    >
                      单词 / 地道表达 <span className="text-rose-400">*</span>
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
                      className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-sky-500/60 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="single-phonetic"
                      className="mb-1 block text-xs font-medium text-zinc-300"
                    >
                      音标（选填）
                    </label>
                    <input
                      id="single-phonetic"
                      type="text"
                      value={singlePhonetic}
                      onChange={(e) => setSinglePhonetic(e.target.value)}
                      placeholder="例如：/ˌaɪ.dɛmˈpoʊ.tənt/"
                      className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-sky-500/60 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="single-meaning"
                    className="mb-1 block text-xs font-medium text-zinc-300"
                  >
                    中文释义 / 用法提示（选填）
                  </label>
                  <input
                    id="single-meaning"
                    type="text"
                    value={singleMeaning}
                    onChange={(e) => setSingleMeaning(e.target.value)}
                    placeholder="例如：adj. 幂等的（多次执行结果与一次相同）"
                    className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-sky-500/60 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="single-example"
                    className="mb-1 block text-xs font-medium text-zinc-300"
                  >
                    真实语境例句（选填）
                  </label>
                  <textarea
                    id="single-example"
                    rows={2}
                    value={singleExample}
                    onChange={(e) => setSingleExample(e.target.value)}
                    placeholder="例如：Payment retry endpoints must be idempotent."
                    className="w-full resize-none rounded-xl border border-zinc-800 bg-zinc-950/90 px-3 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-sky-500/60 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-xl bg-rose-500/12 px-3.5 py-2.5 text-xs text-rose-300">
                {error}
              </div>
            )}

            {/* Submit Bar */}
            <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={onClose}
                className="flex min-h-[46px] items-center justify-center rounded-xl bg-zinc-900 px-4 text-xs font-semibold text-zinc-300 transition hover:bg-zinc-800 sm:min-w-[96px]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={
                  submitting ||
                  (mode === 'bulk' ? parsedPreview.length === 0 : !singleWord.trim())
                }
                className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-sky-500 px-5 text-xs font-semibold text-zinc-950 shadow-[0_8px_20px_-8px_rgba(14,165,233,0.55)] transition hover:bg-sky-400 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:flex-none sm:min-w-[200px]"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>正在入库…</span>
                  </>
                ) : (
                  <>
                    <Upload className="h-4 w-4" />
                    <span>
                      {mode === 'bulk'
                        ? `一键入库 ${parsedPreview.length} 词至${deckMeta.name}`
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
