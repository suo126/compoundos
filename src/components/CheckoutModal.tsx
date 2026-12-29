'use client';

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  ExternalLink,
  Info,
  Loader2,
  Plus,
  ReceiptText,
  Sparkles,
  Trash2,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import {
  parseSmartCheckoutText,
  type SmartCheckoutParseMode,
} from '@/lib/parser';
import { createIdempotencyKey } from '@/lib/idempotency';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import { API_CACHE_KEYS, getCachedApiData } from '@/lib/client-cache';
import {
  clearCheckoutDraft,
  hasMeaningfulCheckoutDraft,
  loadCheckoutDraft,
  mergeParsedPayloadPreservingDirtyFields,
  readRecentFocusByPillar,
  recordRecentPillarFocus,
  saveCheckoutDraft,
  shouldSuppressAutoDuration,
  type CheckoutDraftDirtyField,
} from '@/lib/checkout-drafts';
import { enqueueOfflineWrite } from '@/lib/offline-outbox';
import { replaySyncOutboxChannel } from './settings/SyncOutboxManager';
import { ModalShell } from './ModalShell';
import { InAppAiInterrogator } from './InAppAiInterrogator';
import {
  buildInterrogationPrompt,
  buildPrompt,
  type InterrogationPillar,
} from '@/lib/prompts';
import type { GetVocabDecksResponse } from '@/lib/vocab-utils';
import {
  ALL_PILLARS,
  type ApiErrorResponse,
  type CheckoutPayload,
  type CheckoutRequest,
  type CheckoutResponse,
  type CheckoutSourceType,
  type Pillar,
  type SyncChannel,
  type ToastTone,
  type VocabQueueRecord,
} from '@/types/compound';
import { SyncStatusBadges, SyncThinkingLoader } from './SyncStatusBadges';
import {
  PILLAR_META,
  copyTextToClipboard,
  getTodaySGT,
} from '@/lib/ui-meta';

export type CheckoutTab = 'gemini_json' | 'quick_loot';
type ModalTab = CheckoutTab | 'gemini_prompt';

interface CheckoutModalProps {
  open: boolean;
  initialTab: CheckoutTab;
  initialPillar: Pillar;
  initialPresetText?: string;
  fromPomodoro?: boolean;
  pendingVocab: VocabQueueRecord[];
  onClose: () => void;
  onCheckoutSuccess: (res: CheckoutResponse) => Promise<void>;
  onSyncingChange?: (syncing: boolean) => void;
  onUnauthorized: () => void;
  onNotify: (payload: {
    message: string;
    xp?: number;
    tone?: ToastTone;
  }) => void;
}

interface QuickSceneChip {
  id: string;
  label: string;
  title: string;
  summary: string;
  duration?: number;
  tags: string;
}

function pillarToSourceType(pillar: Pillar): CheckoutSourceType {
  return pillar === 'thinking' ? 'tweet' : pillar;
}

function parseSmartInput(rawInput: string, fallbackPillar: Pillar) {
  return parseSmartCheckoutText(rawInput, { defaultPillar: fallbackPillar });
}

const GEMINI_APP_URL = 'https://gemini.google.com/app';

const INTERROGATION_PILLARS: ReadonlyArray<{
  id: InterrogationPillar;
  label: string;
}> = [
  { id: 'reading', label: '阅读' },
  { id: 'coding', label: '编程' },
  { id: 'english', label: '英语' },
  { id: 'thinking', label: '思维' },
];

const QUICK_DURATION_PRESETS = [10, 15, 20, 30, 45, 60] as const;

const QUICK_SUMMARY_PLACEHOLDERS: Record<Pillar, string> = {
  english: '例：不背单词 30 词，或精读外刊记下 2 个地道搭配',
  coding: '例：定位并修复竞态 Bug，梳理最小复现与根因',
  reading: '例：精读第 4 章，提炼核心因果模型与反例边界',
  fitness: '例：完成 60 分钟力量训练，硬拉稳住 100kg 4×5',
  thinking: '例：拆解一条高价值推文，沉淀可复用的判断清单',
};

const QUICK_SCENE_CHIPS: Record<Pillar, readonly QuickSceneChip[]> = {
  english: [
    {
      id: 'en-vocab',
      label: '不背单词 30 词 · 20m',
      title: '不背单词 30 词速刷',
      summary: '完成不背单词 30 词复习与例句跟读，巩固高频搭配。',
      duration: 20,
      tags: '英语 词汇 不背单词',
    },
    {
      id: 'en-reading',
      label: '外刊精读 1 篇 · 30m',
      title: '外刊精读 1 篇',
      summary: '精读 1 篇英文外刊文章，提炼核心句式与地道表达。',
      duration: 30,
      tags: '英语 外刊 精读',
    },
    {
      id: 'en-speaking',
      label: '跟读口语 15m',
      title: '口语影子跟读 15 分钟',
      summary: '完成 15 分钟英文影子跟读与连读纠偏，强化流畅语感。',
      duration: 15,
      tags: '英语 口语 跟读',
    },
    {
      id: 'en-output',
      label: '主动造句纠偏 · 15m',
      title: '高频词主动造句纠偏',
      summary: '挑选今日生词完成实战造句输出，消灭中式直译。',
      duration: 15,
      tags: '英语 造句 输出',
    },
  ],
  coding: [
    {
      id: 'code-bug',
      label: '排雷修完 1 个 Bug · 30m',
      title: '排雷并修复 1 个关键 Bug',
      summary: '完成最小复现与根因排查，修复 Bug 并通过验证。',
      duration: 30,
      tags: '编程 Debug 排雷',
    },
    {
      id: 'code-feature',
      label: '完成 1 个功能模块 · 45m',
      title: '完成 1 个核心功能模块',
      summary: '完成模块设计与编码实现，跑通类型检查与功能自测。',
      duration: 45,
      tags: '编程 功能交付 工程实战',
    },
    {
      id: 'code-docs',
      label: '源码/文档精读 · 30m',
      title: '源码与官方文档精读',
      summary: '精读关键源码或官方文档，理清底层机制与边界条件。',
      duration: 30,
      tags: '编程 源码 文档精读',
    },
    {
      id: 'code-refactor',
      label: '重构与边界加固 · 30m',
      title: '代码重构与边界加固',
      summary: '精简冗余逻辑并补全异常处理，提升模块可维护性。',
      duration: 30,
      tags: '编程 重构 代码质量',
    },
  ],
  reading: [
    {
      id: 'read-chapter',
      label: '精读 1 章 · 30m',
      title: '精读 1 章核心内容',
      summary: '精读当前在读书籍 1 章，梳理核心论点与因果链条。',
      duration: 30,
      tags: '阅读 精读 章节复盘',
    },
    {
      id: 'read-quote',
      label: '摘录 1 条硬核金句 · 10m',
      title: '摘录并批注 1 条硬核金句',
      summary: '摘录 1 条高密度洞察，并补上自己的场景联结与反例思考。',
      duration: 10,
      tags: '阅读 金句摘录 洞察',
    },
    {
      id: 'read-model',
      label: '提炼 1 个思维模型 · 20m',
      title: '提炼 1 个可复用思维模型',
      summary: '将书中概念抽象为可迁移决策框架，并记录适用边界。',
      duration: 20,
      tags: '阅读 思维模型 复利',
    },
  ],
  fitness: [
    {
      id: 'fit-strength',
      label: '力量训练 60m',
      title: '力量分化训练 60 分钟',
      summary: '完成今日主项力量训练，保持动作控制与渐进负荷节奏。',
      duration: 60,
      tags: '健身 力量训练 渐进超负荷',
    },
    {
      id: 'fit-cardio',
      label: '有氧燃脂 30m',
      title: '有氧燃脂训练 30 分钟',
      summary: '完成 30 分钟稳定心率有氧训练，提升心肺与恢复能力。',
      duration: 30,
      tags: '健身 有氧 燃脂',
    },
    {
      id: 'fit-recovery',
      label: '核心与拉伸恢复 · 20m',
      title: '核心稳定与拉伸恢复 20 分钟',
      summary: '完成核心强化与全身动态拉伸，缓解僵硬并促进恢复。',
      duration: 20,
      tags: '健身 核心 拉伸恢复',
    },
  ],
  thinking: [
    {
      id: 'think-tweet',
      label: '拆解 1 条高价值推文',
      title: '拆解 1 条高价值推文',
      summary: '剥离表层情绪，提炼该推文背后的底层逻辑与行动启发。',
      duration: 15,
      tags: '思维 推文拆解 降噪',
    },
    {
      id: 'think-decision',
      label: '复盘 1 个决策模型',
      title: '复盘 1 个决策模型',
      summary: '用第一性原理复盘近期关键决策，明确前提假设与纠偏信号。',
      duration: 20,
      tags: '思维 决策模型 复盘',
    },
    {
      id: 'think-spark',
      label: '捕捉 1 条行动灵感',
      title: '记录 1 条高杠杆行动灵感',
      summary: '把刚闪现的想法落地为具体问题与下一步最小验证动作。',
      duration: 10,
      tags: '思维 灵感 行动清单',
    },
  ],
};

function parseTagsInput(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(/[,，、\s]+/)) {
    const clean = part.replace(/^#+/, '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(clean);
    }
  }
  return result;
}

export function CheckoutModal({
  open,
  initialTab = 'quick_loot',
  initialPillar,
  initialPresetText,
  fromPomodoro = false,
  pendingVocab,
  onClose,
  onCheckoutSuccess,
  onSyncingChange,
  onUnauthorized,
  onNotify,
}: CheckoutModalProps) {
  const trimmedPreset = initialPresetText?.trim() ?? '';
  const [openedAtMs] = useState<number>(() => Date.now());
  const [recentFocusByPillar, setRecentFocusByPillar] = useState<
    Partial<Record<Pillar, number>>
  >(() => readRecentFocusByPillar());
  const restoredDraft = !trimmedPreset ? loadCheckoutDraft(initialPillar) : null;
  const initialSuppression = shouldSuppressAutoDuration({
    fromPomodoro,
    targetPillar: initialPillar,
    recentFocusByPillar,
    nowMs: openedAtMs,
  });
  const initialSmartParse =
    initialTab === 'gemini_json' && trimmedPreset
      ? parseSmartInput(trimmedPreset, initialPillar)
      : null;

  const [tab, setTab] = useState<ModalTab>(initialTab);

  // Tab 1: 3-Second Quick Loot state (hydrated from per-pillar draft when no explicit preset)
  const [quickPillar, setQuickPillar] = useState<Pillar>(initialPillar);
  const [quickSummary, setQuickSummary] = useState(
    initialTab === 'quick_loot' && trimmedPreset
      ? trimmedPreset
      : (restoredDraft?.quickSummary ?? ''),
  );
  const [quickTitle, setQuickTitle] = useState(restoredDraft?.quickTitle ?? '');
  const [quickNotes, setQuickNotes] = useState(restoredDraft?.quickNotes ?? '');
  const [quickDuration, setQuickDuration] = useState(
    initialSuppression.suppress ? '' : (restoredDraft?.quickDuration ?? ''),
  );
  const [quickTagsText, setQuickTagsText] = useState(
    restoredDraft?.quickTagsText ?? '',
  );
  const [activeChipId, setActiveChipId] = useState<string | null>(null);
  const [showMoreQuickFields, setShowMoreQuickFields] = useState(
    Boolean(restoredDraft?.quickTitle || restoredDraft?.quickNotes || restoredDraft?.quickTagsText),
  );
  const [polishingQuick, setPolishingQuick] = useState(false);
  const [polishError, setPolishError] = useState<string | null>(null);
  const [polishPreview, setPolishPreview] = useState<{
    title: string;
    takeaways: string[];
    action_scenario: string;
    review_question: string;
    modelUsed: string | null;
    fallbackFrom: string | null;
  } | null>(null);
  const polishLock = useSubmitLock();

  // Tab 2: Smart Paste / Gemini state
  const [rawInput, setRawInput] = useState(
    initialTab === 'gemini_json' && trimmedPreset
      ? trimmedPreset
      : (restoredDraft?.rawInput ?? ''),
  );
  const [parseMode, setParseMode] = useState<SmartCheckoutParseMode | null>(
    initialSmartParse && initialSmartParse.ok
      ? initialSmartParse.mode
      : restoredDraft?.draftPayload
        ? 'json'
        : null,
  );
  const [parseHint, setParseHint] = useState<string | null>(
    initialSmartParse && !initialSmartParse.ok ? initialSmartParse.error : null,
  );
  const [draftPayload, setDraftPayload] = useState<CheckoutPayload | null>(
    initialSmartParse && initialSmartParse.ok
      ? initialSmartParse.data
      : (restoredDraft?.draftPayload ?? null),
  );
  const [draftTagsText, setDraftTagsText] = useState(
    initialSmartParse && initialSmartParse.ok
      ? initialSmartParse.data.tags.join(' ')
      : (restoredDraft?.draftTagsText ?? ''),
  );
  const [geminiDuration, setGeminiDuration] = useState(
    initialSuppression.suppress
      ? ''
      : initialSmartParse &&
          initialSmartParse.ok &&
          initialSmartParse.extractedDurationMinutes
        ? String(initialSmartParse.extractedDurationMinutes)
        : (restoredDraft?.geminiDuration ?? ''),
  );
  const [selectedVocabIds, setSelectedVocabIds] = useState<string[]>([]);
  const [allowDuplicateDuration, setAllowDuplicateDuration] = useState(false);
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);
  const [dirtyFields, setDirtyFields] = useState<CheckoutDraftDirtyField[]>(
    () => restoredDraft?.dirtyFields ?? [],
  );
  const dirtyFieldsRef = useRef<Set<CheckoutDraftDirtyField>>(
    new Set(restoredDraft?.dirtyFields ?? []),
  );
  const draftPayloadRef = useRef<CheckoutPayload | null>(draftPayload);

  // Tab 3: Gemini Deep Interrogation Prompt state
  const [promptPillar, setPromptPillar] = useState<InterrogationPillar>(
    initialPillar === 'fitness' ? 'reading' : initialPillar,
  );
  const [promptSubMode, setPromptSubMode] = useState<'external' | 'byok'>('external');
  const [copiedInterrogationPrompt, setCopiedInterrogationPrompt] =
    useState(false);
  const [launchedGemini, setLaunchedGemini] = useState(false);
  const [geminiPopupBlocked, setGeminiPopupBlocked] = useState(false);

  // Shared submit/result state
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useSubmitLock();
  const [submitStartedAt, setSubmitStartedAt] = useState<number | undefined>(
    undefined,
  );
  const [lastElapsedMs, setLastElapsedMs] = useState<number | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<CheckoutResponse | null>(null);
  const [retryingChannel, setRetryingChannel] = useState<SyncChannel | null>(null);
  const [copiedCheckoutPrompt, setCopiedCheckoutPrompt] = useState(false);
  const progressPanelRef = useRef<HTMLDivElement | null>(null);
  const quickSummaryRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingSubmitKeyRef = useRef<{ fingerprint: string; key: string } | null>(null);

  useEffect(() => {
    draftPayloadRef.current = draftPayload;
  }, [draftPayload]);

  // Persist per-pillar draft automatically so switching tabs / accidental refresh never loses work
  useEffect(() => {
    if (!open || result) return;
    saveCheckoutDraft(quickPillar, {
      quickSummary,
      quickTitle,
      quickNotes,
      quickDuration,
      quickTagsText,
      rawInput,
      geminiDuration,
      draftTagsText,
      draftPayload,
      dirtyFields,
      updatedAt: new Date().toISOString(),
    });
  }, [
    open,
    result,
    quickPillar,
    quickSummary,
    quickTitle,
    quickNotes,
    quickDuration,
    quickTagsText,
    rawInput,
    geminiDuration,
    draftTagsText,
    draftPayload,
    dirtyFields,
  ]);

  const generatedInterrogationPrompt = useMemo(() => {
    let vocabWords: string[] | undefined;
    if (promptPillar === 'english') {
      if (pendingVocab.length > 0) {
        vocabWords = pendingVocab.slice(0, 8).map((v) => v.word);
      } else {
        const cachedDecks = getCachedApiData<GetVocabDecksResponse>(
          API_CACHE_KEYS.vocabDecksAll,
        );
        if (cachedDecks?.ok && cachedDecks.cards.length > 0) {
          const today = getTodaySGT();
          const due = cachedDecks.cards.filter(
            (card) => card.next_review_date <= today,
          );
          const pool =
            due.length > 0
              ? due
              : [...cachedDecks.cards].sort((a, b) => a.stage - b.stage);
          vocabWords = pool.slice(0, 8).map((card) => card.word);
        }
      }
    }
    return buildInterrogationPrompt(promptPillar, { vocabWords });
  }, [promptPillar, pendingVocab]);

  const quickTagsCount = useMemo(
    () => parseTagsInput(quickTagsText).length,
    [quickTagsText],
  );

  useEffect(() => {
    return () => {
      onSyncingChange?.(false);
    };
  }, [onSyncingChange]);

  useEffect(() => {
    if (!submitting) return;
    const el = progressPanelRef.current;
    if (!el) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({
      block: 'nearest',
      behavior: reduced ? 'auto' : 'smooth',
    });
  }, [submitting]);

  const parseDebounceRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (parseDebounceRef.current !== null) {
        window.clearTimeout(parseDebounceRef.current);
      }
    };
  }, []);

  if (!open) return null;

  const sceneChips = QUICK_SCENE_CHIPS[quickPillar];
  const activeQuickPillarMeta = PILLAR_META[quickPillar];
  const activeDurationPillar: Pillar =
    tab === 'gemini_json' && draftPayload ? draftPayload.pillar : quickPillar;
  const durationSuppression = shouldSuppressAutoDuration({
    fromPomodoro,
    targetPillar: activeDurationPillar,
    recentFocusByPillar,
    nowMs: openedAtMs,
  });
  const suppressDurationNow =
    durationSuppression.suppress && !allowDuplicateDuration;
  const isCheckoutDirty =
    !result &&
    !submitting &&
    hasMeaningfulCheckoutDraft({
      quickSummary,
      quickTitle,
      quickNotes,
      rawInput,
      draftPayload,
    });

  function markFieldDirty(field: CheckoutDraftDirtyField) {
    if (!dirtyFieldsRef.current.has(field)) {
      dirtyFieldsRef.current.add(field);
      setDirtyFields(Array.from(dirtyFieldsRef.current));
    }
  }

  function clearDirtyFields() {
    dirtyFieldsRef.current.clear();
    setDirtyFields([]);
  }

  function requestCloseModal() {
    if (submitting) return;
    if (isCheckoutDirty) {
      setShowCloseConfirm(true);
      return;
    }
    onClose();
  }

  function handleSwitchQuickPillar(nextPillar: Pillar) {
    if (nextPillar === quickPillar) return;
    setQuickPillar(nextPillar);
    setActiveChipId(null);
    setAllowDuplicateDuration(false);
    const nextDraft = loadCheckoutDraft(nextPillar);
    if (nextDraft) {
      setQuickSummary(nextDraft.quickSummary);
      setQuickTitle(nextDraft.quickTitle);
      setQuickNotes(nextDraft.quickNotes);
      setQuickDuration(nextDraft.quickDuration);
      setQuickTagsText(nextDraft.quickTagsText);
    }
  }

  function handleSelectSceneChip(chip: QuickSceneChip) {
    setActiveChipId(chip.id);
    setQuickTitle(chip.title);
    setQuickSummary(chip.summary);
    const chipSuppress = shouldSuppressAutoDuration({
      fromPomodoro,
      targetPillar: quickPillar,
      recentFocusByPillar,
      nowMs: openedAtMs,
    });
    setQuickDuration(
      chip.duration && (!chipSuppress.suppress || allowDuplicateDuration)
        ? String(chip.duration)
        : '',
    );
    setQuickTagsText(chip.tags);
    setSubmitError(null);
    quickSummaryRef.current?.focus();
  }

  function runSmartParseImmediate(value: string) {
    const parsed = parseSmartInput(value, quickPillar);
    if (parsed.ok) {
      const merged = mergeParsedPayloadPreservingDirtyFields(
        draftPayloadRef.current,
        parsed.data,
        dirtyFieldsRef.current,
      );
      setDraftPayload(merged);
      setParseMode(parsed.mode);
      setParseHint(null);
      if (!dirtyFieldsRef.current.has('tags')) {
        setDraftTagsText(merged.tags.join(' '));
      }
      const nextSuppress = shouldSuppressAutoDuration({
        fromPomodoro,
        targetPillar: merged.pillar,
        recentFocusByPillar,
        nowMs: openedAtMs,
      });
      if (
        parsed.extractedDurationMinutes &&
        !geminiDuration.trim() &&
        (!nextSuppress.suppress || allowDuplicateDuration)
      ) {
        setGeminiDuration(String(parsed.extractedDurationMinutes));
      }
    } else {
      if (dirtyFieldsRef.current.size === 0) {
        setDraftPayload(null);
        setParseMode(null);
        setDraftTagsText('');
      }
      setParseHint(parsed.error);
    }
  }

  function handleRawInputChange(value: string) {
    setRawInput(value);
    setSubmitError(null);
    if (parseDebounceRef.current !== null) {
      window.clearTimeout(parseDebounceRef.current);
      parseDebounceRef.current = null;
    }
    if (!value.trim()) {
      clearDirtyFields();
      setDraftPayload(null);
      setParseMode(null);
      setParseHint(null);
      setDraftTagsText('');
      return;
    }

    // Large paste (>120 chars) parses immediately once; interactive typing debounces 160ms
    if (value.length > 120) {
      runSmartParseImmediate(value);
    } else {
      parseDebounceRef.current = window.setTimeout(() => {
        parseDebounceRef.current = null;
        runSmartParseImmediate(value);
      }, 160);
    }
  }

  async function handleCopyInterrogationPrompt() {
    const ok = await copyTextToClipboard(generatedInterrogationPrompt);
    if (ok) {
      setCopiedInterrogationPrompt(true);
      onNotify({
        message: `已复制「${PILLAR_META[promptPillar].shortLabel}」拷问提示词，聊完后直接粘贴回复即可入库`,
        tone: 'success',
      });
      window.setTimeout(() => setCopiedInterrogationPrompt(false), 1800);
    }
  }

  async function handleCopyAndOpenGemini() {
    // Copy FIRST while the current document still has focus so navigator.clipboard.writeText succeeds
    const ok = await copyTextToClipboard(generatedInterrogationPrompt);
    if (!ok) {
      setGeminiPopupBlocked(true);
      onNotify({
        message: '复制失败，请手动复制下方提示词后再点击直达链接打开 Gemini',
        tone: 'error',
      });
      return;
    }

    const popup =
      typeof window !== 'undefined'
        ? window.open(GEMINI_APP_URL, '_blank', 'noopener,noreferrer')
        : null;
    setGeminiPopupBlocked(!popup);

    if (popup) {
      setLaunchedGemini(true);
      onNotify({
        message: `已复制「${PILLAR_META[promptPillar].shortLabel}」提示词并直开 Gemini，聊完直接粘贴回来即可智能入库`,
        tone: 'success',
      });
      window.setTimeout(() => setLaunchedGemini(false), 2000);
    } else {
      setCopiedInterrogationPrompt(true);
      onNotify({
        message: '已复制提示词，浏览器拦截了自动弹窗，请点下方直达链接打开 Gemini',
        tone: 'info',
      });
      window.setTimeout(() => setCopiedInterrogationPrompt(false), 2000);
    }
  }

  async function handlePasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        handleRawInputChange(text);
      }
    } catch {
      onNotify({
        message: '请直接在下方输入框内长按或 Ctrl/Cmd+V 粘贴',
        tone: 'info',
      });
    }
  }

  async function handleCopyCheckoutCommand() {
    const ok = await copyTextToClipboard(buildPrompt('checkout_only'));
    if (ok) {
      setCopiedCheckoutPrompt(true);
      onNotify({ message: '已复制「独立结账指令」', tone: 'success' });
      window.setTimeout(() => setCopiedCheckoutPrompt(false), 1600);
    }
  }

  function updateDraftField<K extends keyof CheckoutPayload>(
    key: K,
    value: CheckoutPayload[K],
  ) {
    if (
      key === 'pillar' ||
      key === 'title' ||
      key === 'loot_summary' ||
      key === 'review_question' ||
      key === 'action_scenario'
    ) {
      markFieldDirty(key);
    }
    setDraftPayload((prev) => {
      if (!prev) return prev;
      if (key === 'pillar') {
        const nextPillar = value as Pillar;
        return {
          ...prev,
          pillar: nextPillar,
          source_type: pillarToSourceType(nextPillar),
        };
      }
      return { ...prev, [key]: value };
    });
  }

  function updateTakeaway(index: number, value: string) {
    markFieldDirty('takeaways');
    setDraftPayload((prev) => {
      if (!prev) return prev;
      const next = [...prev.takeaways];
      next[index] = value;
      return { ...prev, takeaways: next };
    });
  }

  function addTakeaway() {
    markFieldDirty('takeaways');
    setDraftPayload((prev) =>
      prev ? { ...prev, takeaways: [...prev.takeaways, ''] } : prev,
    );
  }

  function removeTakeaway(index: number) {
    markFieldDirty('takeaways');
    setDraftPayload((prev) => {
      if (!prev || prev.takeaways.length <= 1) return prev;
      return {
        ...prev,
        takeaways: prev.takeaways.filter((_, i) => i !== index),
      };
    });
  }

  function toggleVocabId(id: string) {
    setSelectedVocabIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  async function handleSubmitGemini(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting || submitLock.isLocked()) return;
    if (!draftPayload) {
      setSubmitError(
        parseHint ?? '请先粘贴至少 4 个字符的 Gemini 回复、笔记或 JSON',
      );
      return;
    }

    const cleanedTakeaways = draftPayload.takeaways
      .map((t) => t.trim())
      .filter(Boolean);
    if (!draftPayload.title.trim() || cleanedTakeaways.length === 0) {
      setSubmitError('标题与至少 1 条核心结论不能为空');
      return;
    }

    const parsedDuration = geminiDuration.trim()
      ? Number(geminiDuration.trim())
      : undefined;
    const validDuration =
      typeof parsedDuration === 'number' &&
      Number.isFinite(parsedDuration) &&
      parsedDuration > 0
        ? Math.min(600, Math.round(parsedDuration))
        : undefined;

    const cleanedTags = parseTagsInput(draftTagsText);

    const finalPayload: CheckoutPayload = {
      ...draftPayload,
      title: draftPayload.title.trim(),
      takeaways: cleanedTakeaways,
      action_scenario:
        draftPayload.action_scenario.trim() ||
        '在下次遇到同类场景时，先口述本卡核心结论再动手执行。',
      review_question:
        draftPayload.review_question.trim() ||
        `请不看笔记，用自己的话复述「${draftPayload.title.trim()}」的核心要点？`,
      loot_summary:
        draftPayload.loot_summary.trim() || draftPayload.title.trim(),
      tags:
        cleanedTags.length > 0
          ? cleanedTags
          : draftPayload.tags.map((t) => t.trim()).filter(Boolean),
    };

    const geminiSuppress = shouldSuppressAutoDuration({
      fromPomodoro,
      targetPillar: finalPayload.pillar,
      recentFocusByPillar,
      nowMs: openedAtMs,
    });
    const skipFocusSession = geminiSuppress.suppress && !allowDuplicateDuration;

    const reqBody: CheckoutRequest = {
      mode: 'gemini_json',
      payload: finalPayload,
      raw_json: rawInput.trim() || undefined,
      duration_minutes: skipFocusSession ? undefined : validDuration,
      skip_focus_session: skipFocusSession || undefined,
      practiced_vocab_ids:
        finalPayload.pillar === 'english' && selectedVocabIds.length > 0
          ? selectedVocabIds
          : undefined,
    };

    await submitCheckout(reqBody);
  }

  async function submitQuickLoot() {
    if (submitting || submitLock.isLocked()) return;
    const summary = quickSummary.trim();
    if (!summary) {
      setSubmitError('请点选上方场景胶囊，或填写一句今日战利品摘要');
      return;
    }

    const title = quickTitle.trim() || summary.slice(0, 36);
    const parsedDuration = quickDuration.trim()
      ? Number(quickDuration.trim())
      : undefined;
    const validDuration =
      typeof parsedDuration === 'number' &&
      Number.isFinite(parsedDuration) &&
      parsedDuration > 0
        ? Math.min(600, Math.round(parsedDuration))
        : undefined;

    const tags = parseTagsInput(quickTagsText);
    const quickSuppress = shouldSuppressAutoDuration({
      fromPomodoro,
      targetPillar: quickPillar,
      recentFocusByPillar,
      nowMs: openedAtMs,
    });
    const skipFocusSession = quickSuppress.suppress && !allowDuplicateDuration;

    const reqBody: CheckoutRequest = {
      mode: 'quick_loot',
      pillar: quickPillar,
      title,
      loot_summary: summary,
      duration_minutes: skipFocusSession ? undefined : validDuration,
      skip_focus_session: skipFocusSession || undefined,
      notes: quickNotes.trim() || undefined,
      tags: tags.length > 0 ? tags : undefined,
    };

    await submitCheckout(reqBody);
  }

  async function handleSubmitQuickLoot(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    await submitQuickLoot();
  }

  function handleQuickSummaryKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (!e.nativeEvent.isComposing && e.keyCode !== 229 && (e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      void submitQuickLoot();
    }
  }

  async function submitCheckout(body: CheckoutRequest) {
    if (!submitLock.tryLock()) return;
    const startedAt = new Date().getTime();
    setSubmitStartedAt(startedAt);
    setLastElapsedMs(null);
    setSubmitting(true);
    setSubmitError(null);
    onSyncingChange?.(true);

    const serializedBody = JSON.stringify(body);
    if (pendingSubmitKeyRef.current?.fingerprint !== serializedBody) {
      pendingSubmitKeyRef.current = {
        fingerprint: serializedBody,
        key: createIdempotencyKey('checkout'),
      };
    }
    const idempotencyKey = pendingSubmitKeyRef.current.key;

    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: serializedBody,
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | CheckoutResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        setSubmitError(
          data && !data.ok && data.error
            ? data.error
            : '结账提交失败，请检查内容后重试',
        );
        return;
      }

      pendingSubmitKeyRef.current = null;
      const targetPillarForDraft =
        body.mode === 'quick_loot'
          ? body.pillar
          : (body.payload?.pillar ?? quickPillar);
      clearCheckoutDraft(quickPillar);
      if (targetPillarForDraft !== quickPillar) {
        clearCheckoutDraft(targetPillarForDraft);
      }
      clearDirtyFields();
      if (body.duration_minutes && body.duration_minutes > 0) {
        recordRecentPillarFocus(targetPillarForDraft);
        setRecentFocusByPillar(readRecentFocusByPillar());
      }
      setLastElapsedMs(Math.max(1, new Date().getTime() - startedAt));
      setResult(data);
      await onCheckoutSuccess(data);
    } catch {
      // P0-08: 网络异常时将主结账载荷转入本机 offline-outbox 队列，联网后自动重放
      const labelTitle =
        body.mode === 'quick_loot'
          ? body.title
          : (body.payload?.title ?? 'AI 结账卡片');
      await enqueueOfflineWrite({
        url: '/api/checkout',
        method: 'POST',
        body: body as unknown as Record<string, unknown>,
        idempotencyKey,
        label: `结账：${labelTitle.slice(0, 40)}`,
      });
      pendingSubmitKeyRef.current = null;
      clearCheckoutDraft(quickPillar);
      clearDirtyFields();
      onNotify({
        message: '网络中断，本次结账已安全暂存至离线写队列，联网后将自动同步（可在「设置 → 外部同步」查看队列）',
        tone: 'info',
      });
      onClose();
    } finally {
      submitLock.release();
      setSubmitting(false);
      onSyncingChange?.(false);
    }
  }

  async function handleRetryResultChannel(channel: SyncChannel) {
    if (!result || retryingChannel) return;
    setRetryingChannel(channel);
    try {
      const res = await replaySyncOutboxChannel(channel);
      if (res.ok && res.resolved > 0) {
        setResult((prev) =>
          prev
            ? {
                ...prev,
                sync_status: {
                  ...prev.sync_status,
                  [channel]: {
                    status: 'ok',
                    error: null,
                    ref: prev.sync_status[channel].ref ?? '已补发同步',
                  },
                },
              }
            : prev,
        );
        onNotify({
          message: `已补发 ${channel.toUpperCase()} 同步任务（成功 ${res.resolved} 条）`,
          tone: 'success',
        });
      } else if (res.ok && res.skipped > 0 && res.failed === 0) {
        onNotify({
          message: `${channel.toUpperCase()} 通道尚未配置环境变量，任务已安全保留在死信队列`,
          tone: 'info',
        });
      } else {
        onNotify({
          message: res.error ?? `${channel.toUpperCase()} 重试仍失败，请在「设置 → 外部同步」查看死信详情`,
          tone: 'error',
        });
      }
    } finally {
      setRetryingChannel(null);
    }
  }

  async function handlePolishQuickLoot() {
    if (!polishLock.tryLock()) return;
    const summaryText = quickSummary.trim();
    if (!summaryText) {
      polishLock.release();
      return;
    }

    setPolishingQuick(true);
    setPolishError(null);

    const rawText = (
      quickNotes.trim() ? `${summaryText}\n${quickNotes.trim()}` : summaryText
    ).slice(0, 4000);

    try {
      const res = await fetch('/api/ai/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: 'vault_polish',
          pillar: quickPillar,
          raw_text: rawText,
          ...(quickTitle.trim() ? { title_hint: quickTitle.trim().slice(0, 200) } : {}),
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => null)) as
        | {
            ok: true;
            result: {
              title: string;
              takeaways: string[];
              action_scenario: string;
              review_question: string;
            };
            model_used: string;
            fallback_from: string | null;
          }
        | { ok: false; error?: string }
        | null;

      if (!res.ok || !data || !data.ok || !data.result) {
        setPolishError(
          data && !data.ok && data.error
            ? data.error
            : `AI 润色失败（HTTP ${res.status}），可继续直接入库`,
        );
        return;
      }

      setPolishPreview({
        title: data.result.title,
        takeaways: data.result.takeaways,
        action_scenario: data.result.action_scenario,
        review_question: data.result.review_question,
        modelUsed: data.model_used ?? null,
        fallbackFrom: data.fallback_from ?? null,
      });
    } catch {
      setPolishError('网络异常，未能连接 AI 润色服务，可继续手动入库');
    } finally {
      polishLock.release();
      setPolishingQuick(false);
    }
  }

  function handleApplyPolishPreview() {
    if (!polishPreview) return;
    const parsedTags = parseTagsInput(quickTagsText);
    const summaryText = quickSummary.trim();
    const notesText = quickNotes.trim();
    const fullNotes = [summaryText, notesText].filter(Boolean).join('\n\n');

    const payload: CheckoutPayload = {
      pillar: quickPillar,
      source_type: pillarToSourceType(quickPillar),
      title: polishPreview.title,
      loot_summary: summaryText || polishPreview.title,
      takeaways: [...polishPreview.takeaways],
      action_scenario: polishPreview.action_scenario,
      review_question: polishPreview.review_question,
      tags: parsedTags,
      full_notes: fullNotes,
    };

    clearDirtyFields();
    setDraftPayload(payload);
    setDraftTagsText(parsedTags.join(' '));
    setParseMode('smart_text');
    setParseHint(null);
    setSubmitError(null);
    setTab('gemini_json');
    onNotify({
      message: '已将润色结果填入结构化表单，核对无误后点击「一键入库」',
      tone: 'success',
    });
  }

  function handleHeaderAiPolish() {
    if (tab === 'quick_loot' && quickSummary.trim()) {
      void handlePolishQuickLoot();
      return;
    }
    setTab('quick_loot');
    setSubmitError(null);
    window.requestAnimationFrame(() => {
      quickSummaryRef.current?.focus();
    });
  }

  function handleResetForAnother() {
    clearCheckoutDraft(quickPillar);
    clearDirtyFields();
    setResult(null);
    setSubmitStartedAt(undefined);
    setLastElapsedMs(null);
    setRawInput('');
    setParseMode(null);
    setParseHint(null);
    setDraftPayload(null);
    setDraftTagsText('');
    setGeminiDuration('');
    setSelectedVocabIds([]);
    setQuickSummary('');
    setQuickTitle('');
    setQuickNotes('');
    setQuickDuration('');
    setQuickTagsText('');
    setActiveChipId(null);
    setShowMoreQuickFields(false);
    setPolishPreview(null);
    setPolishError(null);
    setAllowDuplicateDuration(false);
    setShowCloseConfirm(false);
    setSubmitError(null);
  }

  return (
    <ModalShell
      open={open}
      onClose={requestCloseModal}
      closeDisabled={submitting}
      onEscapeIntercept={() => {
        if (showCloseConfirm) {
          setShowCloseConfirm(false);
          return true;
        }
        if (isCheckoutDirty) {
          setShowCloseConfirm(true);
          return true;
        }
        return false;
      }}
      ariaLabel="结账与快记弹窗"
      panelClassName="surface-elevated flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl"
    >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-hairline px-4 py-3.5 sm:gap-3 sm:px-5 sm:py-4">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <span
              className="inline-grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-amber-accent/32 dark:border-b-[3px] dark:border-b-[#543705] bg-tint-amber text-amber-ink dark:shadow-[inset_0_1px_0_rgba(255,228,165,0.22)]"
              aria-hidden="true"
            >
              <ReceiptText className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold text-ink sm:text-base">
                结账 / 3 秒快记
              </h2>
              <p className="truncate text-[11px] text-ink-muted">
                <span className="sm:hidden">直记即入库，自动多端同步</span>
                <span className="hidden sm:inline">直记即入库，自动同步 Notion · Sheets · Docs · n8n</span>
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {!result && (
              <button
                type="button"
                disabled={polishingQuick || submitting}
                onClick={handleHeaderAiPolish}
                className="btn-mint v13-jelly inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 text-xs font-bold disabled:opacity-50 sm:h-8 sm:min-h-0 sm:px-3"
              >
                {polishingQuick ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{polishingQuick ? '润色中…' : 'AI 润色'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={requestCloseModal}
              title="关闭结账弹窗"
              aria-label="关闭结账弹窗"
              className="btn-secondary flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-ink-2 sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* P0-09 Unsaved Draft Close Confirmation Banner */}
        {showCloseConfirm && (
          <div
            role="alertdialog"
            aria-label="确认关闭未提交结账草稿"
            className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-amber-accent/35 bg-amber-accent/12 px-5 py-2.5 text-xs"
          >
            <span className="font-semibold text-amber-ink">
              当前有未提交的结账内容（草稿已自动保存），确认关闭弹窗？
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowCloseConfirm(false)}
                className="btn-secondary min-h-[34px] px-2.5 text-[11px] font-bold sm:min-h-[28px]"
              >
                继续编辑
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowCloseConfirm(false);
                  onClose();
                }}
                className="btn-mango min-h-[34px] px-2.5 text-[11px] font-bold sm:min-h-[28px]"
              >
                保留草稿并关闭
              </button>
              <button
                type="button"
                onClick={() => {
                  clearCheckoutDraft(quickPillar);
                  clearDirtyFields();
                  setShowCloseConfirm(false);
                  onClose();
                }}
                className="btn-tertiary min-h-[34px] px-2 text-[11px] font-semibold text-coral-ink sm:min-h-[28px]"
              >
                清空并关闭
              </button>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 pb-safe">
          {result ? (
            <div className="space-y-4">
              <div className="tactile-card rounded-2xl border-mint-accent/35 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-mint-ink" />
                    <span className="text-sm font-bold text-ink">
                      已入库并完成结算
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <SyncThinkingLoader
                      running={false}
                      elapsedMs={lastElapsedMs}
                      settled
                    />
                    <span className="rounded-lg border border-amber-accent/40 bg-amber-accent/16 px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-amber-ink">
                      +{result.xp_earned} XP
                    </span>
                  </div>
                </div>
                <p className="mt-3 text-sm font-bold text-ink">
                  {result.payload.title}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-ink-2">
                  {result.payload.loot_summary}
                </p>
              </div>

              <SyncStatusBadges
                syncStatus={result.sync_status}
                durationMs={lastElapsedMs}
                includeN8n
                variant="detailed"
                onRetryChannel={(ch) => void handleRetryResultChannel(ch)}
              />

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleResetForAnother}
                  className="btn-secondary flex h-11 flex-1 items-center justify-center text-xs font-bold"
                >
                  继续记录
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="btn-primary flex h-11 flex-1 items-center justify-center text-xs font-bold"
                >
                  返回工作台
                </button>
              </div>
            </div>
          ) : (
            <div>
              {/* Tactile 3-Tab Rocker: 1. 3 秒直记 -> 2. 智能粘贴 / Gemini -> 3. 去 Gemini 深度拷问 */}
              <div
                role="tablist"
                aria-label="结账录入方式"
                className="tactile-well mb-4 grid grid-cols-3 gap-1 rounded-2xl p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'quick_loot'}
                  disabled={submitting}
                  onClick={() => {
                    setTab('quick_loot');
                    setSubmitError(null);
                  }}
                  className={`v13-jelly flex min-h-[40px] min-w-0 items-center justify-center gap-1.5 rounded-xl px-1.5 text-[11px] font-bold disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0 sm:h-9 sm:px-2.5 sm:text-xs ${
                    tab === 'quick_loot'
                      ? 'segmented-pill-active text-ink'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  <Zap className="hidden h-3.5 w-3.5 shrink-0 text-mint-ink sm:inline" />
                  <span className="truncate">3 秒直记</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'gemini_json'}
                  disabled={submitting}
                  onClick={() => {
                    setTab('gemini_json');
                    setSubmitError(null);
                  }}
                  className={`v13-jelly flex min-h-[40px] min-w-0 items-center justify-center gap-1.5 rounded-xl px-1.5 text-[11px] font-bold disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0 sm:h-9 sm:px-2.5 sm:text-xs ${
                    tab === 'gemini_json'
                      ? 'segmented-pill-active text-ink'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  <ClipboardPaste className="hidden h-3.5 w-3.5 shrink-0 text-sky-ink sm:inline" />
                  <span className="truncate sm:hidden">智能粘贴</span>
                  <span className="hidden truncate sm:inline">智能粘贴 / Gemini</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'gemini_prompt'}
                  disabled={submitting}
                  onClick={() => {
                    setTab('gemini_prompt');
                    setSubmitError(null);
                  }}
                  className={`v13-jelly flex min-h-[40px] min-w-0 items-center justify-center gap-1.5 rounded-xl px-1.5 text-[11px] font-bold disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0 sm:h-9 sm:px-2.5 sm:text-xs ${
                    tab === 'gemini_prompt'
                      ? 'segmented-pill-active text-ink'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  <Sparkles className="hidden h-3.5 w-3.5 shrink-0 text-amber-ink sm:inline" />
                  <span className="truncate sm:hidden">Gemini 拷问</span>
                  <span className="hidden truncate sm:inline">去 Gemini 深度拷问</span>
                </button>
              </div>

              {durationSuppression.suppress && (
                <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-mint-accent/35 bg-mint-accent/12 px-3.5 py-2 text-xs text-mint-ink">
                  <span className="min-w-0 flex-1 leading-relaxed">
                    {durationSuppression.reason === 'from_pomodoro'
                      ? '番茄钟时长与 XP 已自动入账：本次结账不自动提取文本时长、不二次写入 focus_sessions（防双倍记时）。'
                      : `检测到「${PILLAR_META[activeDurationPillar].shortLabel}」${durationSuppression.minutesAgo ?? 0} 分钟前已有专注/时长结算（20 分钟防重窗口内），已暂停自动提取时长以防双倍记时。`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAllowDuplicateDuration((v) => !v)}
                    className="btn-secondary shrink-0 min-h-[32px] px-2.5 text-[11px] font-semibold text-ink sm:min-h-[26px]"
                  >
                    {allowDuplicateDuration ? '恢复防重保护' : '仍需补记独立时长'}
                  </button>
                </div>
              )}

              {tab === 'quick_loot' ? (
                /* Tab 1 (Primary): 3 秒直记 */
                <form onSubmit={handleSubmitQuickLoot} className="space-y-4">
                  {/* Pillar Selector */}
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-ink">
                      选择支柱
                    </label>
                    <div className="grid grid-cols-5 gap-1.5">
                      {ALL_PILLARS.map((p) => {
                        const meta = PILLAR_META[p];
                        const active = quickPillar === p;
                        return (
                          <button
                            key={p}
                            type="button"
                            onClick={() => handleSwitchQuickPillar(p)}
                            className={`v13-jelly flex min-h-[40px] min-w-0 items-center justify-center gap-1 rounded-xl px-1 text-xs font-semibold sm:min-h-0 sm:h-9 ${
                              active
                                ? `${meta.accentBgSoft} text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.5)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]`
                                : 'v13-tonal-chip'
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dotColor}`}
                            />
                            <span className="truncate">{meta.shortLabel}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 1-Tap Scene Quick-Fill Chips */}
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-ink">
                        场景快填胶囊（点一下直接填好，微调或秒交）
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {sceneChips.map((chip) => {
                        const selected = activeChipId === chip.id;
                        return (
                          <button
                            key={chip.id}
                            type="button"
                            onClick={() => handleSelectSceneChip(chip)}
                            className={`v13-jelly inline-flex min-h-[40px] max-w-full items-center gap-1.5 rounded-xl px-3 py-1.5 text-left text-xs font-semibold sm:min-h-0 sm:h-8 sm:px-2.5 ${
                              selected
                                ? `${activeQuickPillarMeta.accentBgSoft} text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.45)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]`
                                : 'v13-tonal-chip'
                            }`}
                          >
                            {selected ? (
                              <Check
                                className={`h-3.5 w-3.5 shrink-0 ${activeQuickPillarMeta.accentText}`}
                              />
                            ) : (
                              <span
                                className={`h-1.5 w-1.5 shrink-0 rounded-full ${activeQuickPillarMeta.dotColor}`}
                              />
                            )}
                            <span className="truncate">{chip.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Title + Summary */}
                  <div className="space-y-3">
                    <div>
                      <label
                        htmlFor="quick-loot-summary"
                        className="mb-1.5 flex items-center justify-between text-xs font-semibold text-ink"
                      >
                        <span>
                          一句话战利品摘要{' '}
                          <span className="text-amber-ink">*</span>
                        </span>
                        <span className="hidden text-[11px] font-normal text-ink-muted sm:inline">
                          Ctrl / Cmd + Enter 极速提交
                        </span>
                      </label>
                      <textarea
                        ref={quickSummaryRef}
                        id="quick-loot-summary"
                        rows={3}
                        required
                        maxLength={500}
                        value={quickSummary}
                        onKeyDown={handleQuickSummaryKeyDown}
                        onChange={(e) => {
                          setQuickSummary(e.target.value);
                          setSubmitError(null);
                        }}
                        placeholder={QUICK_SUMMARY_PLACEHOLDERS[quickPillar]}
                        className="input-obsidian w-full resize-none rounded-xl px-3.5 py-2.5 text-sm leading-relaxed"
                      />

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          disabled={!quickSummary.trim() || polishingQuick || submitting}
                          onClick={() => void handlePolishQuickLoot()}
                          className="btn-secondary v13-jelly inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 text-xs font-bold text-ink disabled:opacity-45 sm:min-h-[32px]"
                        >
                          {polishingQuick ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-mint-ink" />
                              <span>正在润色成复习卡…</span>
                            </>
                          ) : (
                            <>
                              <Wand2 className="h-3.5 w-3.5 text-mint-ink" />
                              <span>AI 润色成复习卡</span>
                            </>
                          )}
                        </button>
                        {polishPreview?.modelUsed && (
                          <span className="text-[11px] text-ink-muted">
                            {polishPreview.fallbackFrom
                              ? `主力模型繁忙，本次由 ${polishPreview.modelUsed} 回答`
                              : `由 ${polishPreview.modelUsed} 生成`}
                          </span>
                        )}
                      </div>

                      {polishError && (
                        <div
                          role="alert"
                          className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-coral-accent/35 bg-coral-accent/12 px-3 py-2 text-xs text-coral-ink"
                        >
                          <span className="min-w-0 flex-1 break-words">{polishError}</span>
                          <button
                            type="button"
                            disabled={polishingQuick}
                            onClick={() => void handlePolishQuickLoot()}
                            className="btn-secondary min-h-[32px] shrink-0 px-2.5 text-[11px] font-bold sm:min-h-[26px]"
                          >
                            重试
                          </button>
                        </div>
                      )}

                      {polishPreview && (
                        <div className="tactile-well mt-2.5 space-y-2.5 rounded-xl border border-mint-accent/35 p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-mint-ink">
                              <Sparkles className="h-3.5 w-3.5" />
                              <span>AI 复习卡预览</span>
                            </span>
                            {polishPreview.modelUsed && (
                              <span className="font-mono text-[10.5px] text-ink-muted">
                                {polishPreview.modelUsed}
                              </span>
                            )}
                          </div>

                          <p className="break-words text-xs font-bold text-ink">
                            {polishPreview.title}
                          </p>

                          <ul className="space-y-1">
                            {polishPreview.takeaways.map((t, idx) => (
                              <li
                                key={`${idx}-${t.slice(0, 12)}`}
                                className="flex items-start gap-1.5 text-xs leading-relaxed text-ink-2"
                              >
                                <span className="font-mono text-[11px] font-bold tabular-nums text-amber-ink">
                                  {idx + 1}.
                                </span>
                                <span className="min-w-0 break-words">{t}</span>
                              </li>
                            ))}
                          </ul>

                          <div className="space-y-1 border-t border-hairline pt-2 text-[11.5px] text-ink-2">
                            <p className="break-words">
                              <span className="font-semibold text-ink">迁移场景：</span>
                              {polishPreview.action_scenario}
                            </p>
                            <p className="break-words">
                              <span className="font-semibold text-ink">自测考题：</span>
                              {polishPreview.review_question}
                            </p>
                          </div>

                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={handleApplyPolishPreview}
                              className="btn-mint inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl text-xs font-extrabold sm:min-h-[32px]"
                            >
                              <Check className="h-3.5 w-3.5" />
                              <span>填入表单</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setPolishPreview(null)}
                              className="btn-secondary min-h-[38px] rounded-xl px-3.5 text-xs font-semibold sm:min-h-[32px]"
                            >
                              放弃
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="quick-loot-title"
                        className="mb-1 block text-[11px] font-medium text-ink-muted"
                      >
                        卡片标题（留空自动截取摘要）
                      </label>
                      <input
                        id="quick-loot-title"
                        type="text"
                        maxLength={200}
                        value={quickTitle}
                        onChange={(e) => setQuickTitle(e.target.value)}
                        placeholder="点选上方胶囊会自动填充，也可改几个字"
                        className="input-obsidian h-10 w-full rounded-xl px-3 text-xs font-semibold sm:h-9"
                      />
                    </div>
                  </div>

                  {/* Duration Presets */}
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-ink">
                      {suppressDurationNow
                        ? '投入分钟（防双倍记时已暂停）'
                        : '投入分钟（选填）'}
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {QUICK_DURATION_PRESETS.map((mins) => {
                        const active = !suppressDurationNow && quickDuration === String(mins);
                        return (
                          <button
                            key={mins}
                            type="button"
                            disabled={suppressDurationNow}
                            onClick={() =>
                              setQuickDuration(active ? '' : String(mins))
                            }
                            className={`v13-jelly min-h-[40px] rounded-xl px-3 text-xs font-semibold tabular-nums disabled:opacity-45 sm:min-h-0 sm:h-8 sm:px-2.5 ${
                              active
                                ? 'bg-amber-accent/20 text-amber-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]'
                                : 'v13-tonal-chip'
                            }`}
                          >
                            +{mins}m
                          </button>
                        );
                      })}
                      <input
                        type="number"
                        min={0}
                        max={600}
                        disabled={suppressDurationNow}
                        aria-label="自定义投入分钟"
                        value={suppressDurationNow ? '' : quickDuration}
                        onChange={(e) => setQuickDuration(e.target.value)}
                        placeholder={suppressDurationNow ? '不重复记时' : '自定义'}
                        className="input-obsidian h-10 w-24 rounded-xl px-2.5 text-xs tabular-nums disabled:opacity-55 sm:h-8"
                      />
                    </div>
                  </div>

                  {/* Collapsible Optional Tags & Notes */}
                  <div className="tactile-well rounded-xl px-3 py-1.5">
                    <button
                      type="button"
                      onClick={() => setShowMoreQuickFields((prev) => !prev)}
                      aria-expanded={showMoreQuickFields}
                      className="flex min-h-[40px] w-full items-center justify-between gap-2 text-left text-xs font-semibold text-ink-2 transition hover:text-ink sm:min-h-0 sm:h-8"
                    >
                      <span className="flex items-center gap-2">
                        <span>标签与补充笔记（选填）</span>
                        {quickTagsCount > 0 && (
                          <span className="rounded-md border border-mint-accent/35 bg-mint-accent/12 px-1.5 py-0.5 text-[10px] font-semibold text-mint-ink">
                            已带 {quickTagsCount} 个标签
                          </span>
                        )}
                      </span>
                      {showMoreQuickFields ? (
                        <ChevronUp className="h-4 w-4 shrink-0 text-ink-muted" />
                      ) : (
                        <ChevronDown className="h-4 w-4 shrink-0 text-ink-muted" />
                      )}
                    </button>

                    {showMoreQuickFields && (
                      <div
                        data-v13-fold="open"
                        className="v13-spatial-fold mt-2 space-y-2.5 border-t border-hairline pb-2 pt-2.5"
                      >
                        <div>
                          <label
                            htmlFor="quick-loot-tags"
                            className="mb-1 block text-[11px] font-medium text-ink-muted"
                          >
                            标签（空格或逗号分隔）
                          </label>
                          <input
                            id="quick-loot-tags"
                            type="text"
                            value={quickTagsText}
                            onChange={(e) => setQuickTagsText(e.target.value)}
                            placeholder="例：力量训练 硬拉 PR"
                            className="input-obsidian h-10 w-full rounded-xl px-3 text-xs sm:h-9"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="quick-loot-notes"
                            className="mb-1 block text-[11px] font-medium text-ink-muted"
                          >
                            补充笔记（选填）
                          </label>
                          <textarea
                            id="quick-loot-notes"
                            rows={2}
                            value={quickNotes}
                            onChange={(e) => setQuickNotes(e.target.value)}
                            placeholder="关键感受、配速/重量记录、书摘页码…"
                            className="input-obsidian w-full resize-none rounded-xl px-3 py-2 text-xs"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {submitting && (
                    <div
                      ref={progressPanelRef}
                      className="sync-stage-enter space-y-2.5"
                    >
                      <SyncThinkingLoader
                        running
                        startedAt={submitStartedAt}
                      />
                      <SyncStatusBadges
                        isRunning
                        startedAt={submitStartedAt}
                        includeN8n
                        variant="detailed"
                      />
                    </div>
                  )}

                  {submitError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-coral-accent/35 bg-coral-accent/12 px-3.5 py-2.5 text-xs text-coral-ink"
                    >
                      {submitError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || !quickSummary.trim()}
                    className="btn-primary v13-shimmer-border v13-jelly flex h-11 w-full items-center justify-center gap-2 text-xs font-bold"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                        <span>正在入库并并发同步外部通道…</span>
                      </>
                    ) : (
                      <>
                        <Zap className="h-4 w-4" />
                        <span>立即入库 · +30 XP</span>
                      </>
                    )}
                  </button>
                </form>
              ) : tab === 'gemini_json' ? (
                /* Tab 2: 智能粘贴 / Gemini (Zero Red JSON Errors) */
                <form onSubmit={handleSubmitGemini} className="space-y-4">
                  {/* Compact Quick Gemini Launch Strip */}
                  <div className="tactile-well flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {INTERROGATION_PILLARS.map((item) => {
                        const pMeta = PILLAR_META[item.id];
                        const active = promptPillar === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setPromptPillar(item.id)}
                            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition sm:min-h-0 sm:h-7 sm:px-2 sm:text-[11px] ${
                              active
                                ? `${pMeta.accentBorder} ${pMeta.accentBgSoft} text-ink`
                                : 'border-transparent text-ink-muted hover:text-ink'
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${pMeta.dotColor}`}
                            />
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleCopyAndOpenGemini()}
                      className={`inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-8 ${
                        launchedGemini ? 'btn-mint' : 'btn-mango'
                      }`}
                    >
                      {launchedGemini ? (
                        <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                      ) : (
                        <ExternalLink className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {launchedGemini
                          ? '已复制并打开 Gemini'
                          : '复制提示词并直开 Gemini'}
                      </span>
                    </button>
                  </div>

                  <div>
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="gemini-json-input"
                        className="text-xs font-semibold text-ink-2"
                      >
                        粘贴任意 Gemini 回复、Markdown 笔记或结账 JSON
                      </label>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleCopyCheckoutCommand()}
                          title="复制独立结账指令，粘贴到任意已有 Gemini 对话末尾"
                          className="btn-secondary inline-flex min-h-[40px] items-center gap-1 px-2.5 text-xs text-ink-2 sm:min-h-0 sm:h-7 sm:px-2 sm:text-[11px]"
                        >
                          {copiedCheckoutPrompt ? (
                            <Check className="h-3 w-3 text-mint-ink" />
                          ) : (
                            <Copy className="h-3 w-3 text-amber-ink" />
                          )}
                          <span>独立结账指令</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handlePasteFromClipboard()}
                          className="btn-secondary inline-flex min-h-[40px] items-center gap-1 px-3 text-xs text-ink sm:min-h-0 sm:h-7 sm:px-2.5 sm:text-[11px]"
                        >
                          <ClipboardPaste className="h-3 w-3 text-sky-ink" />
                          <span>粘贴</span>
                        </button>
                      </div>
                    </div>

                    <textarea
                      id="gemini-json-input"
                      rows={5}
                      value={rawInput}
                      onChange={(e) => handleRawInputChange(e.target.value)}
                      placeholder="不用强求 JSON 格式：直接粘贴 Gemini 普通对话回复、要点列表、读书笔记，或标准 JSON，下方实时拆解为可编辑知识卡片"
                      className="input-obsidian w-full rounded-xl p-3 text-xs leading-relaxed"
                    />

                    {parseHint && (
                      <div className="mt-2 flex items-start gap-2 rounded-xl border border-sky-accent/30 bg-sky-accent/10 px-3 py-2 text-xs text-sky-ink">
                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-ink" />
                        <span>{parseHint}</span>
                      </div>
                    )}
                  </div>

                  {draftPayload && parseMode && (
                    <div
                      className={`tactile-well space-y-3 rounded-2xl p-4 ${
                        parseMode === 'json'
                          ? 'border-mint-accent/30'
                          : 'border-sky-accent/30'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {parseMode === 'json' ? (
                          <span className="inline-flex items-center gap-1.5 rounded-lg border border-mint-accent/40 bg-mint-accent/14 px-2.5 py-1 text-xs font-bold text-mint-ink">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-mint-ink" />
                            <span>JSON 精确解析</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-lg border border-sky-accent/40 bg-sky-accent/14 px-2.5 py-1 text-xs font-bold text-sky-ink">
                            <Wand2 className="h-3.5 w-3.5 shrink-0 text-sky-ink" />
                            <span>自由文本智能拆解</span>
                          </span>
                        )}

                        <select
                          value={draftPayload.pillar}
                          onChange={(e) =>
                            updateDraftField('pillar', e.target.value as Pillar)
                          }
                          aria-label="选择所属支柱"
                          className="input-obsidian h-10 rounded-xl px-2.5 text-xs font-semibold sm:h-8"
                        >
                          {ALL_PILLARS.map((p) => (
                            <option key={p} value={p}>
                              {PILLAR_META[p].label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {parseMode === 'smart_text' && (
                        <p className="text-[11px] leading-relaxed text-ink-muted">
                          已自动提炼标题、核心结论与标签，完整原文会保留在笔记中；可直接微调后一键入库。
                        </p>
                      )}

                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-ink-muted">
                          标题
                        </label>
                        <input
                          type="text"
                          value={draftPayload.title}
                          onChange={(e) =>
                            updateDraftField('title', e.target.value)
                          }
                          className="input-obsidian h-10 w-full rounded-xl px-3 text-xs font-semibold sm:h-9"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-ink-muted">
                          一句话摘要
                        </label>
                        <input
                          type="text"
                          value={draftPayload.loot_summary}
                          onChange={(e) =>
                            updateDraftField('loot_summary', e.target.value)
                          }
                          className="input-obsidian h-10 w-full rounded-xl px-3 text-xs sm:h-9"
                        />
                      </div>

                      <div>
                        <div className="mb-1 flex items-center justify-between">
                          <label className="text-[11px] font-medium text-ink-muted">
                            核心结论（{draftPayload.takeaways.length} 条）
                          </label>
                          <button
                            type="button"
                            onClick={addTakeaway}
                            className="btn-tertiary inline-flex min-h-[40px] items-center gap-1 px-2 text-xs font-semibold text-amber-ink sm:min-h-0 sm:h-7 sm:text-[11px]"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>添加</span>
                          </button>
                        </div>
                        <div className="space-y-1.5">
                          {draftPayload.takeaways.map((item, idx) => (
                            <div key={idx} className="flex items-center gap-1.5">
                              <span className="w-4 shrink-0 text-center font-mono text-[11px] font-bold tabular-nums text-amber-ink">
                                {idx + 1}.
                              </span>
                              <input
                                type="text"
                                value={item}
                                onChange={(e) =>
                                  updateTakeaway(idx, e.target.value)
                                }
                                className="input-obsidian h-10 flex-1 rounded-xl px-2.5 text-xs sm:h-8"
                              />
                              {draftPayload.takeaways.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => removeTakeaway(idx)}
                                  aria-label="删除结论"
                                  className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-ink-muted transition hover:bg-coral-accent/14 hover:text-coral-ink sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-ink-muted">
                          标签（空格或逗号分隔）
                        </label>
                        <input
                          type="text"
                          value={draftTagsText}
                          onChange={(e) => {
                            markFieldDirty('tags');
                            setDraftTagsText(e.target.value);
                          }}
                          placeholder="自动从 #标签 或当前支柱生成，可自由增删"
                          className="input-obsidian h-10 w-full rounded-xl px-3 text-xs sm:h-9"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-ink-muted">
                          主动回忆自测题
                        </label>
                        <textarea
                          rows={2}
                          value={draftPayload.review_question}
                          onChange={(e) =>
                            updateDraftField('review_question', e.target.value)
                          }
                          className="input-obsidian w-full resize-none rounded-xl px-3 py-2 text-xs"
                        />
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-[11px] font-medium text-ink-muted">
                            迁移场景
                          </label>
                          <input
                            type="text"
                            value={draftPayload.action_scenario}
                            onChange={(e) =>
                              updateDraftField(
                                'action_scenario',
                                e.target.value,
                              )
                            }
                            className="input-obsidian h-10 w-full rounded-xl px-3 text-xs sm:h-9"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-ink-muted">
                            {suppressDurationNow
                              ? '附加分钟（防重已跳过）'
                              : '附加分钟（选填）'}
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={600}
                            disabled={suppressDurationNow}
                            value={suppressDurationNow ? '' : geminiDuration}
                            onChange={(e) => setGeminiDuration(e.target.value)}
                            placeholder={suppressDurationNow ? '不重复记时' : '如 30'}
                            className="input-obsidian h-10 w-full rounded-xl px-3 text-xs tabular-nums disabled:opacity-55 sm:h-9"
                          />
                        </div>
                      </div>

                      {draftPayload.pillar === 'english' &&
                        pendingVocab.length > 0 && (
                          <div className="border-t border-hairline pt-3">
                            <p className="mb-2 text-[11px] font-medium text-ink-2">
                              勾选本次已练完的生词：
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {pendingVocab.slice(0, 12).map((v) => {
                                const checked = selectedVocabIds.includes(v.id);
                                return (
                                  <button
                                    key={v.id}
                                    type="button"
                                    onClick={() => toggleVocabId(v.id)}
                                    className={`v13-jelly inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2.5 text-xs font-semibold sm:min-h-0 sm:h-7 sm:px-2 sm:text-[11px] ${
                                      checked
                                        ? 'bg-sky-accent/18 text-sky-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]'
                                        : 'v13-tonal-chip'
                                    }`}
                                  >
                                    {checked && (
                                      <Check className="h-3 w-3 text-sky-ink" />
                                    )}
                                    <span>{v.word}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                    </div>
                  )}

                  {submitting && (
                    <div
                      ref={progressPanelRef}
                      className="sync-stage-enter space-y-2.5"
                    >
                      <SyncThinkingLoader
                        running
                        startedAt={submitStartedAt}
                      />
                      <SyncStatusBadges
                        isRunning
                        startedAt={submitStartedAt}
                        includeN8n
                        variant="detailed"
                      />
                    </div>
                  )}

                  {submitError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-coral-accent/35 bg-coral-accent/12 px-3.5 py-2.5 text-xs text-coral-ink"
                    >
                      {submitError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || !draftPayload}
                    className="btn-primary v13-shimmer-border v13-jelly flex h-11 w-full items-center justify-center gap-2 text-xs font-bold"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                        <span>正在入库并并发同步外部通道…</span>
                      </>
                    ) : (
                      <span>一键入库并同步知识库 · +30 XP</span>
                    )}
                  </button>
                </form>
              ) : (
                /* Tab 3: 去 Gemini 深度拷问 */
                <div className="space-y-4">
                  <div>
                    <p className="mb-2 text-xs font-semibold text-ink">
                      选择拷问支柱模板
                    </p>
                    <div className="grid grid-cols-4 gap-2">
                      {INTERROGATION_PILLARS.map((item) => {
                        const pMeta = PILLAR_META[item.id];
                        const active = promptPillar === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setPromptPillar(item.id)}
                            className={`v13-jelly flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl text-xs font-semibold sm:min-h-0 sm:h-9 ${
                              active
                                ? `${pMeta.accentBgSoft} text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.5)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]`
                                : 'v13-tonal-chip'
                            }`}
                          >
                            <span
                              className={`h-2 w-2 rounded-full ${pMeta.dotColor}`}
                            />
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-ink-muted">
                      {PILLAR_META[promptPillar].description}
                    </p>
                  </div>

                  {/* Mode Toggle: Free External Gemini vs Zero-Clipboard In-App BYOK */}
                  <div className="tactile-well grid grid-cols-2 gap-1 rounded-xl p-1">
                    <button
                      type="button"
                      onClick={() => setPromptSubMode('external')}
                      className={`v13-jelly min-h-[40px] rounded-lg px-2 text-xs font-bold sm:min-h-[34px] ${
                        promptSubMode === 'external'
                          ? 'segmented-pill-active text-ink'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      免费外跳 Gemini
                    </button>
                    <button
                      type="button"
                      onClick={() => setPromptSubMode('byok')}
                      className={`v13-jelly min-h-[40px] rounded-lg px-2 text-xs font-bold sm:min-h-[34px] ${
                        promptSubMode === 'byok'
                          ? 'segmented-pill-active text-ink'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      站内 BYOK 零剪贴板
                    </button>
                  </div>

                  {promptSubMode === 'byok' ? (
                    <InAppAiInterrogator
                      pillar={promptPillar}
                      systemPrompt={generatedInterrogationPrompt}
                      onNotify={onNotify}
                      onCheckoutReady={(payload, rawReply) => {
                        clearDirtyFields();
                        setRawInput(rawReply);
                        setDraftPayload(payload);
                        setParseMode('json');
                        setParseHint(null);
                        setDraftTagsText(payload.tags.join(' '));
                        setTab('gemini_json');
                      }}
                    />
                  ) : (
                    <>
                      {/* Prompt Preview Well */}
                      <div className="tactile-well max-h-52 overflow-y-auto whitespace-pre-wrap break-words rounded-2xl p-3.5 font-mono text-[11px] leading-relaxed text-ink-2">
                        {generatedInterrogationPrompt}
                      </div>

                      {/* Primary 1-Click Copy + Launch Gemini Keycap */}
                      <button
                        type="button"
                        onClick={() => void handleCopyAndOpenGemini()}
                        className={`flex h-11 w-full items-center justify-center gap-2 px-4 text-xs font-bold ${
                          launchedGemini ? 'btn-mint' : 'btn-primary'
                        }`}
                      >
                        {launchedGemini ? (
                          <Check className="h-4 w-4 stroke-[2.5]" />
                        ) : (
                          <Sparkles className="h-4 w-4" />
                        )}
                        <span>
                          {launchedGemini
                            ? `已复制「${PILLAR_META[promptPillar].shortLabel}」提示词并打开 Gemini`
                            : '复制提示词并直开 Gemini'}
                        </span>
                        {!launchedGemini && <ExternalLink className="h-3.5 w-3.5" />}
                      </button>

                      {geminiPopupBlocked && (
                        <a
                          href={GEMINI_APP_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => setGeminiPopupBlocked(false)}
                          className="btn-mint flex h-11 w-full items-center justify-center gap-2 px-4 text-xs font-bold"
                        >
                          <span>浏览器拦截了自动弹窗，点此直接前往 Gemini</span>
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}

                      {/* Secondary Prompt Copy Actions */}
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <button
                          type="button"
                          onClick={() => void handleCopyInterrogationPrompt()}
                          className={`inline-flex h-11 flex-1 items-center justify-center gap-1.5 px-4 text-xs font-bold ${
                            copiedInterrogationPrompt ? 'btn-mint' : 'btn-secondary'
                          }`}
                        >
                          {copiedInterrogationPrompt ? (
                            <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5 text-amber-ink" />
                          )}
                          <span>
                            {copiedInterrogationPrompt
                              ? '已复制拷问提示词'
                              : `仅复制「${PILLAR_META[promptPillar].shortLabel}」提示词`}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleCopyCheckoutCommand()}
                          className="btn-secondary inline-flex h-11 flex-1 items-center justify-center gap-1.5 px-4 text-xs"
                        >
                          {copiedCheckoutPrompt ? (
                            <Check className="h-3.5 w-3.5 text-mint-ink" />
                          ) : (
                            <Copy className="h-3.5 w-3.5 text-sky-ink" />
                          )}
                          <span>复制独立结账指令</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => setTab('gemini_json')}
                        className="btn-sky flex h-11 w-full items-center justify-center gap-1.5 text-xs font-bold"
                      >
                        <span>已拿到 Gemini 回复，去智能粘贴入库</span>
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
    </ModalShell>
  );
}
