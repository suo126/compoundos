'use client';

import { useMemo, useState, type FormEvent } from 'react';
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
  ToastTone,
  VocabDeckKey,
} from '@/types/compound';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import { ModalShell } from '@/components/ModalShell';
import { VocabDeckEmblemSvg } from '@/components/TactileIcons';
import {
  VOCAB_DECK_META,
  VOCAB_DECK_ORDER,
  parseVocabCardsRawText,
} from '@/lib/vocab-utils';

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
  onToast: (msg: string, xp?: number, tone?: ToastTone) => void;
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
  const submitLock = useSubmitLock();

  const parsedPreview = useMemo(
    () => parseVocabCardsRawText(rawText),
    [rawText],
  );

  if (!open) return null;

  const deckMeta = VOCAB_DECK_META[deck];

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting || !submitLock.tryLock()) return;
    setError(null);

    let payload: Record<string, unknown>;
    if (mode === 'bulk') {
      if (parsedPreview.length === 0) {
        submitLock.release();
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
        submitLock.release();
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
        undefined,
        data.inserted_count > 0 ? 'success' : 'info',
      );
      onClose();
    } catch {
      setError('网络连接异常，词条入库失败');
    } finally {
      submitLock.release();
      setSubmitting(false);
    }
  }

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      closeDisabled={submitting}
      ariaLabel="批量粘贴导入词汇"
      panelClassName="surface-elevated flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl dark:border-b-[3px] dark:border-b-black/55 sm:rounded-2xl"
    >
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-hairline px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <VocabDeckEmblemSvg deckKey={deck} className="h-9 w-9" />
          <div className="min-w-0">
            <h2 className="truncate text-sm font-extrabold text-ink sm:text-[15px]">
              导入词库卡片
            </h2>
            <p className="truncate text-[11px] text-ink-2">
              支持实验区 JSON / Markdown 表格 / word - 释义 | 例句 / CSV，自动去重
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="关闭导入抽屉"
          className="btn-secondary flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-ink-2 sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Form wrapping scrollable body + pinned footer */}
      <form
        onSubmit={handleSubmit}
        className="flex min-h-0 flex-1 flex-col overflow-hidden"
      >
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
          <div className="space-y-4">
            {/* Target Deck Picker */}
            <div>
              <span className="mb-1.5 block text-xs font-bold text-ink-2">
                目标卡包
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
                      className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-b-[2.5px] px-2.5 text-xs font-bold transition active:translate-y-[1px] sm:h-9 ${
                        active
                          ? `${meta.accentBorder} ${meta.accentBg} ${meta.accentText} dark:border-b-black/50`
                          : 'border-hairline dark:border-b-black/40 bg-surface-raised text-ink-2 hover:text-ink'
                      }`}
                    >
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${meta.dotColor}`}
                      />
                      <span className="truncate">{meta.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Mode Tabs */}
            <div className="tactile-well grid grid-cols-2 gap-1 rounded-xl p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('bulk');
                  setError(null);
                }}
                className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition sm:min-h-0 sm:h-8 ${
                  mode === 'bulk'
                    ? 'border border-hairline border-b-2 dark:border-b-black/45 bg-surface-raised text-ink'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                <FileText className="h-3.5 w-3.5 text-sky-ink" />
                <span>批量粘贴</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('single');
                  setError(null);
                }}
                className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition sm:min-h-0 sm:h-8 ${
                  mode === 'single'
                    ? 'border border-hairline border-b-2 dark:border-b-black/45 bg-surface-raised text-ink'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                <Plus className="h-3.5 w-3.5 text-mint-ink" />
                <span>单条添加</span>
              </button>
            </div>

            {mode === 'bulk' ? (
              <div className="space-y-3">
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label
                      htmlFor="vocab-bulk-textarea"
                      className="text-xs font-bold text-ink-2"
                    >
                      词表文本
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRawText(deckMeta.sampleLines)}
                        className="btn-secondary min-h-[40px] rounded-lg px-2.5 text-[11px] sm:min-h-0 sm:h-7"
                      >
                        填入示例
                      </button>
                      {rawText.trim().length > 0 && (
                        <button
                          type="button"
                          onClick={() => setRawText('')}
                          className="btn-secondary inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2.5 text-[11px] text-ink-2 sm:min-h-0 sm:h-7"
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
                      '支持四级实验区 JSON 数组、Markdown 表格或逐行词表：',
                      '[{"word":"inevitable","meaning":"不可避免的","example":"Change is inevitable."}]',
                      'ubiquitous - 无处不在的 | Smartphones are ubiquitous.',
                      'resilient /rɪˈzɪl.jənt/ 有韧性的 | Stay resilient.',
                    ].join('\n')}
                    className="input-obsidian w-full resize-y rounded-xl px-3 py-2.5 font-mono text-xs leading-relaxed"
                  />
                </div>

                {/* Live Parse Preview */}
                <div className="tactile-well rounded-xl p-3">
                  <div className="mb-2 flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-ink-2">实时解析预览</span>
                    <span className="font-mono font-bold tabular-nums text-amber-ink">
                      已解析 {parsedPreview.length} 词
                    </span>
                  </div>

                  {parsedPreview.length === 0 ? (
                    <p className="py-2 text-center text-[11px] text-ink-muted">
                      粘贴词表后在此展示结构化预览
                    </p>
                  ) : (
                    <div className="max-h-40 divide-y divide-hairline overflow-y-auto pr-1">
                      {parsedPreview.slice(0, 40).map((item, idx) => (
                        <div
                          key={`${item.word.toLowerCase()}-${idx}`}
                          className="flex flex-col gap-0.5 py-1.5 text-xs sm:flex-row sm:items-baseline sm:justify-between sm:gap-3"
                        >
                          <div className="flex min-w-0 flex-wrap items-baseline gap-1.5">
                            <span className="font-bold text-ink">
                              {item.word}
                            </span>
                            {item.phonetic && (
                              <span className="font-mono text-[11px] text-sky-ink">
                                {item.phonetic}
                              </span>
                            )}
                          </div>
                          <div className="min-w-0 text-[11px] text-ink-2 sm:text-right">
                            <span className="break-words">
                              {item.meaning || '纯词条'}
                            </span>
                            {item.example && (
                              <span className="ml-1.5 text-mint-ink">· 含例句</span>
                            )}
                          </div>
                        </div>
                      ))}
                      {parsedPreview.length > 40 && (
                        <div className="py-2 text-center text-[11px] tabular-nums text-ink-muted">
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
                      className="mb-1 block text-xs font-bold text-ink-2"
                    >
                      单词 / 表达 <span className="text-amber-ink">*</span>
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
                      className="input-obsidian h-10 w-full rounded-xl px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="single-phonetic"
                      className="mb-1 block text-xs font-bold text-ink-2"
                    >
                      音标（选填）
                    </label>
                    <input
                      id="single-phonetic"
                      type="text"
                      value={singlePhonetic}
                      onChange={(e) => setSinglePhonetic(e.target.value)}
                      placeholder="例如：/ˌaɪ.dɛmˈpoʊ.tənt/"
                      className="input-obsidian h-10 w-full rounded-xl px-3 font-mono text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="single-meaning"
                    className="mb-1 block text-xs font-bold text-ink-2"
                  >
                    中文释义（选填）
                  </label>
                  <input
                    id="single-meaning"
                    type="text"
                    value={singleMeaning}
                    onChange={(e) => setSingleMeaning(e.target.value)}
                    placeholder="例如：adj. 幂等的"
                    className="input-obsidian h-10 w-full rounded-xl px-3 text-sm"
                  />
                </div>

                <div>
                  <label
                    htmlFor="single-example"
                    className="mb-1 block text-xs font-bold text-ink-2"
                  >
                    语境例句（选填）
                  </label>
                  <textarea
                    id="single-example"
                    rows={2}
                    value={singleExample}
                    onChange={(e) => setSingleExample(e.target.value)}
                    placeholder="例如：Payment retry endpoints must be idempotent."
                    className="input-obsidian w-full resize-none rounded-xl px-3 py-2 text-sm"
                  />
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-coral-accent/32 bg-coral-accent/[0.09] px-3 py-2 text-xs text-coral-ink">
                {error}
              </div>
            )}
          </div>
        </div>

        {/* Pinned Submit Bar (always visible above bottom fold on mobile) */}
        <div className="flex shrink-0 flex-row items-center justify-end gap-2 border-t border-hairline px-5 py-3 pb-safe">
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary flex min-h-[42px] shrink-0 items-center justify-center rounded-xl px-4 text-xs sm:h-10 sm:min-w-[88px]"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={
              submitting ||
              (mode === 'bulk' ? parsedPreview.length === 0 : !singleWord.trim())
            }
            className="btn-primary flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl px-5 text-xs disabled:cursor-not-allowed sm:h-10 sm:flex-none sm:min-w-[180px]"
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
      </form>
    </ModalShell>
  );
}
