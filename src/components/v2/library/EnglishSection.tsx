'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowUpRight, Download, KeyRound, Layers, Upload } from 'lucide-react';
import type { VocabCard, VocabDeckKey } from '@/types/compound';
import { buildEnglishLabLaunchUrl, resolveEnglishLabUrl } from '@/lib/english-lab';
import type { GetVocabDecksResponse, VocabReviewRating } from '@/lib/vocab-utils';
import {
  DEMO_MODE,
  fetchSettings,
  fetchVocabDecks,
  importVocab,
  reviewVocab,
  vocabExportUrl,
} from '@/lib/v2/client';
import { CET4_LAB_FALLBACK_URL, CET4_SITE_URL } from '@/lib/v2/extended';
import { ENGLISH_LAB_AUTH_KEY, extractUrlHost } from '@/lib/v2/v23';
import { V24_ASSETS } from '@/lib/v2/v24';
import { VocabDeckEmblemSvg } from '@/components/TactileIcons';
import { useV2 } from '../context';
import { ClayIcon } from '../ClayIcon';
import { AssetIcon, HeroBanner } from '../V2Media';
import { Button, Chip, SectionLabel, Sheet, Tag, cx } from '../ui';
import { StarterVocabPacksBlock } from './StarterVocabPacksBlock';
import { MultiDeckBuilderSheet } from './MultiDeckBuilderSheet';
import { EnglishWarmupSection } from './EnglishWarmupSection';
import { EnglishMiningSection } from './EnglishMiningSection';

type EnglishSubTab = 'decks' | 'warmup' | 'mining';

const ENGLISH_SUB_TABS: ReadonlyArray<{ id: EnglishSubTab; label: string }> = [
  { id: 'decks', label: '词库' },
  { id: 'warmup', label: '热身' },
  { id: 'mining', label: '采矿' },
];

const DECK_OPTIONS: ReadonlyArray<{ key: VocabDeckKey; label: string }> = [
  { key: 'cet4', label: '四级' },
  { key: 'coding', label: '编程' },
  { key: 'tweet', label: '推文' },
  { key: 'daily', label: '日常' },
];

export function EnglishSection() {
  const { navigate, setOutputPreset, toast } = useV2();
  const [subTab, setSubTab] = useState<EnglishSubTab>('decks');
  const [decksData, setDecksData] = useState<GetVocabDecksResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedDeck, setSelectedDeck] = useState<VocabDeckKey | 'all'>('all');
  const [labUrl, setLabUrl] = useState(CET4_LAB_FALLBACK_URL);
  const [siteUrl, setSiteUrl] = useState(CET4_SITE_URL);
  const [labNote, setLabNote] = useState('');
  const [hasCustomLab, setHasCustomLab] = useState(false);
  const [labAuthCode, setLabAuthCode] = useState('');
  const [authInputOpen, setAuthInputOpen] = useState(false);

  const [sessionQueue, setSessionQueue] = useState<VocabCard[] | null>(null);
  const [sessionIdx, setSessionIdx] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [ratingBusy, setRatingBusy] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importDefaultDeck, setImportDefaultDeck] = useState<VocabDeckKey>('cet4');
  const [multiDeckOpen, setMultiDeckOpen] = useState(false);

  const loadDecks = useCallback(async () => {
    setLoading(true);
    const res = await fetchVocabDecks({ limit: 500 });
    if (res.ok) {
      setDecksData(res.data);
      setError(null);
    } else if (res.status !== 401) {
      setError(res.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        window.localStorage.removeItem(ENGLISH_LAB_AUTH_KEY);
        const savedCode = window.sessionStorage.getItem(ENGLISH_LAB_AUTH_KEY) ?? '';
        if (savedCode) setLabAuthCode(savedCode);
      } catch {
        // ignore storage errors
      }
      void loadDecks();
      void fetchSettings()
        .then((res) => {
          if (res.ok) {
            const rawSite = res.data.settings.english_site_url?.trim() || '';
            const rawLab = res.data.settings.preferences?.english_lab_url?.trim() || '';
            const base = rawSite || CET4_SITE_URL;
            setSiteUrl(base);
            const resolved = resolveEnglishLabUrl(base, rawLab);
            setLabUrl(resolved || CET4_LAB_FALLBACK_URL);
            setHasCustomLab(Boolean((rawSite && rawSite !== CET4_SITE_URL) || rawLab));
            setLabNote(res.data.settings.preferences?.english_lab_note?.trim() || '');
          }
        })
        .catch(() => {
          // 静默回退默认链接
        });
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadDecks]);

  function updateLabAuthCode(next: string) {
    const trimmed = next.slice(0, 128);
    setLabAuthCode(trimmed);
    try {
      window.localStorage.removeItem(ENGLISH_LAB_AUTH_KEY);
      if (trimmed.trim()) window.sessionStorage.setItem(ENGLISH_LAB_AUTH_KEY, trimmed.trim());
      else window.sessionStorage.removeItem(ENGLISH_LAB_AUTH_KEY);
    } catch {
      // ignore storage errors
    }
  }

  function clearLabAuthCode() {
    setLabAuthCode('');
    setAuthInputOpen(false);
    try {
      window.localStorage.removeItem(ENGLISH_LAB_AUTH_KEY);
      window.sessionStorage.removeItem(ENGLISH_LAB_AUTH_KEY);
    } catch {
      // ignore storage errors
    }
    toast('已清除本机认证码');
  }

  function handlePracticeAndLog() {
    try {
      window.open(siteUrl, '_blank', 'noopener,noreferrer');
    } catch {
      // 弹窗拦截不影响跳输出页
    }
    setOutputPreset({
      text: '四级站刷题回记：\n- 今天练了：\n- 错的题/生词：\n- 一句话总结：',
      source: 'english',
      ref: siteUrl,
    });
    navigate('output');
    toast('到输出页补完这条回记', 'success');
  }

  const labLaunchUrl = useMemo(
    () => buildEnglishLabLaunchUrl(labUrl, labAuthCode) || labUrl,
    [labUrl, labAuthCode],
  );
  const siteHost = useMemo(() => extractUrlHost(siteUrl), [siteUrl]);

  const today = decksData?.today ?? '';

  const deckCards = useMemo(() => {
    const all = decksData?.cards ?? [];
    return selectedDeck === 'all' ? all : all.filter((c) => c.deck === selectedDeck);
  }, [decksData?.cards, selectedDeck]);

  const dueCards = useMemo(
    () =>
      deckCards
        .filter((c) => !c.next_review_date || c.next_review_date <= today)
        .sort((a, b) => a.next_review_date.localeCompare(b.next_review_date)),
    [deckCards, today],
  );

  const nonDueCards = useMemo(
    () => deckCards.filter((c) => c.next_review_date && c.next_review_date > today),
    [deckCards, today],
  );

  function startSession(cards: VocabCard[]) {
    if (cards.length === 0) return;
    setSessionQueue(cards.slice(0, 20));
    setSessionIdx(0);
    setRevealed(false);
  }

  async function handleRate(rating: VocabReviewRating) {
    if (!sessionQueue || ratingBusy) return;
    const current = sessionQueue[sessionIdx];
    if (!current) return;
    setRatingBusy(true);
    const res = await reviewVocab(current.id, rating);
    setRatingBusy(false);
    if (!res.ok) {
      toast(`保存复习结果失败：${res.error}`, 'error');
      return;
    }
    setRevealed(false);
    setSessionIdx((i) => i + 1);
    void loadDecks();
  }

  function handleExport(deck: VocabDeckKey | 'all' = selectedDeck) {
    if (DEMO_MODE) {
      toast('演示模式不导出');
      return;
    }
    const url = vocabExportUrl(deck);
    const a = document.createElement('a');
    a.href = url;
    a.download = '';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  function openImport(deck?: VocabDeckKey) {
    setImportDefaultDeck(deck ?? (selectedDeck === 'all' ? 'cet4' : selectedDeck));
    setImportOpen(true);
  }

  if (loading && !decksData) {
    return (
      <div aria-hidden className="space-y-3">
        <div className="v2-skeleton h-11 w-full" />
        <div className="v2-skeleton h-20 w-full" />
      </div>
    );
  }

  const inSession = sessionQueue !== null;
  const sessionDone = inSession && sessionIdx >= sessionQueue.length;
  const currentCard = inSession && !sessionDone ? sessionQueue[sessionIdx] ?? null : null;

  return (
    <div className="space-y-6">
      {/* 英语子切换：词库 | 热身 | 采矿 */}
      <div
        role="tablist"
        aria-label="英语子分区"
        className="v2-scroll-x -mx-4 flex items-center gap-2 px-4 after:block after:w-2 after:shrink-0 after:content-[''] sm:mx-0 sm:px-0 sm:after:hidden"
      >
        <ClayIcon name="headphones" size={20} className="shrink-0" />
        {ENGLISH_SUB_TABS.map((t) => {
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSubTab(t.id)}
              className={cx(
                'v2-tactile-btn inline-flex h-11 shrink-0 items-center rounded-full px-4 text-[14px] font-medium',
                active
                  ? 'bg-v2-accent text-v2-on-accent shadow-[var(--v2-shadow-subtle)]'
                  : 'bg-v2-well text-v2-ink-2 hover:text-v2-ink',
              )}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      <HeroBanner src={V24_ASSETS.heroEnglish} />

      {/* 快捷入口（统一容器自然换行；三个子页均保留外链与联合练习） */}
      <div className="flex flex-wrap items-center gap-2">
        <a
          href={siteUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-v2-well px-4 text-[14px] font-medium text-v2-ink transition-colors hover:brightness-[0.97]"
        >
          四级刷题
          <ArrowUpRight aria-hidden className="h-4 w-4 text-v2-ink-3" />
        </a>
        <a
          href={labUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-v2-well px-4 text-[14px] font-medium text-v2-ink transition-colors hover:brightness-[0.97]"
        >
          实验精学 /lab
          <ArrowUpRight aria-hidden className="h-4 w-4 text-v2-ink-3" />
        </a>
        <Button
          size="md"
          variant="secondary"
          icon={<Layers className="h-4 w-4" />}
          onClick={() => setMultiDeckOpen(true)}
          className="px-3"
        >
          联合练习
        </Button>
        {subTab === 'decks' && (
          <>
            <Button
              size="md"
              variant="secondary"
              icon={<Upload className="h-4 w-4" />}
              onClick={() => openImport()}
              className="px-3"
            >
              导入单词
            </Button>
            <Button
              size="md"
              variant="secondary"
              icon={<Download className="h-4 w-4" />}
              onClick={() => handleExport()}
              className="px-3"
            >
              导出 Anki CSV
            </Button>
          </>
        )}
      </div>

      <div key={subTab} className="v2-spring-in">
      {subTab === 'warmup' && (
        <EnglishWarmupSection
          decksData={decksData}
          onReload={() => void loadDecks()}
          onOpenMultiDeck={() => setMultiDeckOpen(true)}
        />
      )}

      {subTab === 'mining' && (
        <EnglishMiningSection
          decksData={decksData}
          loading={loading}
          error={error}
          onReload={() => void loadDecks()}
          onOpenImport={(deck) => openImport(deck)}
          onExport={(deck) => handleExport(deck)}
        />
      )}

      {subTab === 'decks' && (
        <div className="space-y-7">
          {error && (
            <div role="alert" className="flex items-center justify-between rounded-[12px] bg-v2-warn-soft px-4 py-3 text-[14px] text-v2-warn">
              <span>词库加载失败：{error}</span>
              <button type="button" onClick={() => void loadDecks()} className="font-semibold underline underline-offset-4">
                重试
              </button>
            </div>
          )}

          {/* CET-4 Lab 对接卡 */}
          <section
            aria-label="CET-4 Lab 对接"
            className="space-y-3 rounded-[22px] bg-v2-surface p-5 shadow-[var(--v2-shadow-card)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AssetIcon src={V24_ASSETS.labFlask} size={24} />
                <h2 className="text-[15px] font-semibold text-v2-ink">CET-4 Lab 对接</h2>
              </div>
              <Tag tone={hasCustomLab ? 'forest' : 'neutral'}>
                {hasCustomLab && siteHost
                  ? `已对接 · ${siteHost}`
                  : siteHost
                    ? `使用默认地址 · ${siteHost}`
                    : '默认地址'}
              </Tag>
            </div>

            <p className="text-[13px] leading-relaxed text-v2-ink-2">
              {labNote || '语境听读挖词 · JSON/Markdown 词卡回流本地 SRS'}
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <Button size="md" onClick={handlePracticeAndLog}>
                去四级站刷题并回记
              </Button>
              <a
                href={siteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-11 shrink-0 items-center gap-1 rounded-full bg-v2-well px-4 text-[14px] font-medium text-v2-ink transition-colors hover:brightness-[0.97]"
              >
                四级站 ↗
              </a>
              <a
                href={labLaunchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-11 shrink-0 items-center gap-1 rounded-full bg-v2-well px-4 text-[14px] font-medium text-v2-ink transition-colors hover:brightness-[0.97]"
              >
                实验精学 /lab ↗
              </a>
              <Button size="md" variant="secondary" icon={<Upload className="h-4 w-4" />} onClick={() => openImport('cet4')}>
                导入词卡
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                aria-expanded={authInputOpen}
                onClick={() => setAuthInputOpen((v) => !v)}
                className="inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-v2-ink-2 hover:bg-v2-well hover:text-v2-ink"
              >
                <KeyRound aria-hidden className="h-3.5 w-3.5 text-v2-ink-3" />
                <span>{labAuthCode.trim() ? '本机认证码 · 已开启自动解锁' : '本机认证码'}</span>
              </button>
              {labAuthCode.trim() && (
                <button
                  type="button"
                  onClick={clearLabAuthCode}
                  className="inline-flex h-11 items-center rounded-full px-3 text-[13px] font-medium text-v2-danger hover:bg-v2-danger-soft"
                >
                  清除
                </button>
              )}
            </div>

            {authInputOpen && (
              <div className="v2-rise space-y-2 rounded-[16px] bg-v2-well p-3.5">
                <input
                  type="password"
                  autoComplete="off"
                  maxLength={128}
                  value={labAuthCode}
                  onChange={(e) => updateLabAuthCode(e.target.value)}
                  placeholder="填你的实验区认证码（留空亦可）"
                  aria-label="实验精学区本机认证码"
                  className="h-11 w-full rounded-[12px] border border-v2-line bg-v2-surface px-3 text-v2-ink outline-none placeholder:text-v2-ink-3 focus:border-v2-terra"
                />
                <p className="text-[12px] text-v2-ink-3">
                  仅保存在当前标签页 sessionStorage，通过本地 Hash 自动解锁，不上传服务端。
                </p>
              </div>
            )}
          </section>

          {/* 词库筛选与总览 */}
          {decksData && (
            <section aria-label="词库总览">
              <div className="v2-scroll-x -mx-4 flex gap-2 px-4 sm:mx-0 sm:px-0">
                <Chip
                  selected={selectedDeck === 'all'}
                  onClick={() => {
                    setSelectedDeck('all');
                    setSessionQueue(null);
                  }}
                >
                  全部 <span className="v2-num text-[12px] opacity-70">{decksData.total_count}</span>
                </Chip>
                {decksData.decks.map((d) => (
                  <Chip
                    key={d.key}
                    selected={selectedDeck === d.key}
                    onClick={() => {
                      setSelectedDeck(selectedDeck === d.key ? 'all' : d.key);
                      setSessionQueue(null);
                    }}
                  >
                    {d.name}
                    <span className="v2-num text-[12px] opacity-70">{d.due > 0 ? `${d.due}到期` : d.total}</span>
                  </Chip>
                ))}
                <span aria-hidden="true" className="w-2 shrink-0 sm:hidden" />
              </div>

              <ul className="mt-4 divide-y divide-v2-line border-y border-v2-line">
                {decksData.decks.map((d) => (
                  <li key={d.key}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDeck(d.key);
                        setSessionQueue(null);
                      }}
                      className="flex w-full items-center gap-3 py-3 text-left"
                    >
                      <VocabDeckEmblemSvg deckKey={d.key} className="h-9 w-9" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="text-[15px] font-medium text-v2-ink">{d.name}</span>
                          <span className="v2-num text-[13px] text-v2-ink-2">
                            共 {d.total} · 待复习 {d.due} · 已掌握 {d.mastered}
                          </span>
                        </div>
                        <div className="mt-1.5 h-[3px] w-full overflow-hidden rounded-full bg-v2-well" aria-hidden>
                          <div className="v2-bar-elastic h-full rounded-full bg-v2-forest" style={{ width: `${d.mastery_percent}%` }} />
                        </div>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* 闪卡复习区 */}
          <section aria-label="词卡复习">
            <SectionLabel>闪卡复习</SectionLabel>
            {!inSession ? (
              <div className="mt-3 rounded-[22px] bg-v2-surface p-5 shadow-[var(--v2-shadow-card)]">
                {dueCards.length > 0 ? (
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="v2-num text-[16px] font-semibold text-v2-ink">
                        当前有 {dueCards.length} 张到期词卡
                      </p>
                      <p className="mt-1 text-[13px] text-v2-ink-3">先回忆词义，再翻面自评。</p>
                    </div>
                    <Button size="lg" onClick={() => startSession(dueCards)}>
                      开始复习
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-[16px] font-semibold text-v2-ink">今天没有到期的词</p>
                      <p className="mt-1 text-[13px] text-v2-ink-3">
                        {nonDueCards.length > 0 ? '可以提前翻一轮未到期的词卡巩固。' : '点右上角「导入单词」先加几张词卡。'}
                      </p>
                    </div>
                    {nonDueCards.length > 0 && (
                      <Button size="md" variant="secondary" onClick={() => startSession(nonDueCards)}>
                        背新词
                      </Button>
                    )}
                  </div>
                )}
              </div>
            ) : sessionDone ? (
              <div className="mt-3 rounded-[22px] bg-v2-surface p-6 text-center shadow-[var(--v2-shadow-card)]">
                <p className="v2-num text-[18px] font-semibold text-v2-ink">
                  这轮复习完了 · {sessionQueue.length} 张
                </p>
                <div className="mt-5 flex justify-center gap-2">
                  <Button variant="secondary" onClick={() => setSessionQueue(null)}>
                    返回总览
                  </Button>
                  {dueCards.length > 0 && (
                    <Button onClick={() => startSession(dueCards)}>再来一轮</Button>
                  )}
                </div>
              </div>
            ) : currentCard ? (
              <div className="mt-3 rounded-[22px] bg-v2-surface p-6 shadow-[var(--v2-shadow-card)]">
                <div className="flex items-center justify-between gap-2">
                  <Tag>{currentCard.deck.toUpperCase()}</Tag>
                  <span className="v2-num text-[13px] text-v2-ink-3">
                    {sessionIdx + 1} / {sessionQueue.length}
                  </span>
                </div>
                <div className="mt-5">
                  <div className="text-[28px] font-semibold tracking-[-0.02em] text-v2-ink">{currentCard.word}</div>
                  {currentCard.phonetic && (
                    <p className="mt-1 text-[14px] text-v2-ink-3">{currentCard.phonetic}</p>
                  )}
                </div>

                {!revealed ? (
                  <Button size="lg" block className="mt-6" onClick={() => setRevealed(true)}>
                    显示释义
                  </Button>
                ) : (
                  <div className="v2-rise mt-5 border-t border-v2-line pt-4">
                    <p className="v2-serif text-[16px] text-v2-ink">{currentCard.meaning ?? '暂无释义'}</p>
                    {currentCard.example && (
                      <p className="v2-serif mt-2 text-[14px] text-v2-ink-2">{currentCard.example}</p>
                    )}
                    <div className="mt-6 grid grid-cols-3 gap-2">
                      <Button size="lg" variant="secondary" disabled={ratingBusy} onClick={() => void handleRate('forgot')}>
                        忘了
                      </Button>
                      <Button size="lg" variant="secondary" disabled={ratingBusy} onClick={() => void handleRate('fuzzy')}>
                        模糊
                      </Button>
                      <Button size="lg" disabled={ratingBusy} onClick={() => void handleRate('know')}>
                        记得
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </section>
        </div>
      )}
      </div>

      <ImportVocabSheet
        open={importOpen}
        defaultDeck={importDefaultDeck}
        onClose={() => setImportOpen(false)}
        onImported={(inserted, skipped) => {
          toast(`导入 ${inserted} 个，跳过 ${skipped} 个`, 'success');
          void loadDecks();
        }}
        onStarterImported={() => void loadDecks()}
        onError={(msg) => toast(msg, 'error')}
      />

      <MultiDeckBuilderSheet
        open={multiDeckOpen}
        cards={decksData?.cards ?? []}
        today={today}
        onClose={() => setMultiDeckOpen(false)}
      />
    </div>
  );
}

function ImportVocabSheet({
  open,
  defaultDeck,
  onClose,
  onImported,
  onStarterImported,
  onError,
}: {
  open: boolean;
  defaultDeck: VocabDeckKey;
  onClose: () => void;
  onImported: (inserted: number, skipped: number) => void;
  onStarterImported: () => void;
  onError: (msg: string) => void;
}) {
  if (!open) return null;
  return (
    <ImportVocabSheetInner
      key={defaultDeck}
      defaultDeck={defaultDeck}
      onClose={onClose}
      onImported={onImported}
      onStarterImported={onStarterImported}
      onError={onError}
    />
  );
}

function ImportVocabSheetInner({
  defaultDeck,
  onClose,
  onImported,
  onStarterImported,
  onError,
}: {
  defaultDeck: VocabDeckKey;
  onClose: () => void;
  onImported: (inserted: number, skipped: number) => void;
  onStarterImported: () => void;
  onError: (msg: string) => void;
}) {
  const [deck, setDeck] = useState<VocabDeckKey>(defaultDeck);
  const [rawText, setRawText] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!rawText.trim() || busy) return;
    setBusy(true);
    const res = await importVocab(deck, rawText.trim());
    setBusy(false);
    if (!res.ok) {
      onError(`导入失败：${res.error}`);
      return;
    }
    onClose();
    onImported(res.data.inserted_count, res.data.skipped_count);
  }

  return (
    <Sheet open onClose={onClose} title="导入单词" wide>
      <div className="space-y-6 pt-1">
        <form onSubmit={(e) => void submit(e)} className="space-y-4">
          <div>
            <span className="text-[13px] font-semibold text-v2-ink-3">目标词库</span>
            <div className="mt-2 flex flex-wrap gap-2">
              {DECK_OPTIONS.map((d) => (
                <Chip key={d.key} selected={deck === d.key} onClick={() => setDeck(d.key)}>
                  {d.label}
                </Chip>
              ))}
            </div>
          </div>
          <label className="block">
            <span className="text-[13px] font-semibold text-v2-ink-3">手动粘贴词表</span>
            <textarea
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              rows={5}
              placeholder="一行一个：word - meaning"
              className="mt-1.5 block w-full resize-none rounded-[14px] border border-v2-line bg-v2-well px-3.5 py-2.5 text-v2-ink outline-none placeholder:text-v2-ink-3 focus:border-v2-terra"
            />
          </label>
          <Button type="submit" size="lg" block loading={busy} disabled={!rawText.trim()}>
            导入
          </Button>
        </form>

        <div className="border-t border-v2-line pt-5">
          <StarterVocabPacksBlock onImported={onStarterImported} />
        </div>
      </div>
    </Sheet>
  );
}
