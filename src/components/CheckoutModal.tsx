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
import { API_CACHE_KEYS, getCachedApiData } from '@/lib/client-cache';
import { ModalShell } from './ModalShell';
import { InAppAiInterrogator } from './InAppAiInterrogator';
import {
  buildInterrogationPrompt,
  buildPrompt,
  type InterrogationPillar,
} from '@/lib/prompts';
import type { GetVocabDecksResponse } from '@/components/english/vocab-utils';
import {
  ALL_PILLARS,
  type ApiErrorResponse,
  type CheckoutPayload,
  type CheckoutRequest,
  type CheckoutResponse,
  type CheckoutSourceType,
  type Pillar,
  type VocabQueueRecord,
} from '@/types/compound';
import { SyncStatusBadges, SyncThinkingLoader } from './SyncStatusBadges';
import {
  PILLAR_META,
  copyTextToClipboard,
  getTodaySGT,
} from './ui-meta';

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
    tone?: 'success' | 'info' | 'error';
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
  const initialSmartParse =
    initialTab === 'gemini_json' && trimmedPreset
      ? parseSmartInput(trimmedPreset, initialPillar)
      : null;

  const [tab, setTab] = useState<ModalTab>(initialTab);

  // Tab 1: 3-Second Quick Loot state
  const [quickPillar, setQuickPillar] = useState<Pillar>(initialPillar);
  const [quickSummary, setQuickSummary] = useState(
    initialTab === 'quick_loot' ? trimmedPreset : '',
  );
  const [quickTitle, setQuickTitle] = useState('');
  const [quickNotes, setQuickNotes] = useState('');
  const [quickDuration, setQuickDuration] = useState('');
  const [quickTagsText, setQuickTagsText] = useState('');
  const [activeChipId, setActiveChipId] = useState<string | null>(null);
  const [showMoreQuickFields, setShowMoreQuickFields] = useState(false);

  // Tab 2: Smart Paste / Gemini state
  const [rawInput, setRawInput] = useState(
    initialTab === 'gemini_json' ? trimmedPreset : '',
  );
  const [parseMode, setParseMode] = useState<SmartCheckoutParseMode | null>(
    initialSmartParse && initialSmartParse.ok ? initialSmartParse.mode : null,
  );
  const [parseHint, setParseHint] = useState<string | null>(
    initialSmartParse && !initialSmartParse.ok ? initialSmartParse.error : null,
  );
  const [draftPayload, setDraftPayload] = useState<CheckoutPayload | null>(
    initialSmartParse && initialSmartParse.ok ? initialSmartParse.data : null,
  );
  const [draftTagsText, setDraftTagsText] = useState(
    initialSmartParse && initialSmartParse.ok
      ? initialSmartParse.data.tags.join(' ')
      : '',
  );
  const [geminiDuration, setGeminiDuration] = useState(
    initialSmartParse &&
      initialSmartParse.ok &&
      initialSmartParse.extractedDurationMinutes
      ? String(initialSmartParse.extractedDurationMinutes)
      : '',
  );
  const [selectedVocabIds, setSelectedVocabIds] = useState<string[]>([]);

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
  const [submitStartedAt, setSubmitStartedAt] = useState<number | undefined>(
    undefined,
  );
  const [lastElapsedMs, setLastElapsedMs] = useState<number | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<CheckoutResponse | null>(null);
  const [copiedCheckoutPrompt, setCopiedCheckoutPrompt] = useState(false);
  const progressPanelRef = useRef<HTMLDivElement | null>(null);
  const quickSummaryRef = useRef<HTMLTextAreaElement | null>(null);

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
    if (!open) return;
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, submitting, onClose]);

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

  function handleSelectSceneChip(chip: QuickSceneChip) {
    setActiveChipId(chip.id);
    setQuickTitle(chip.title);
    setQuickSummary(chip.summary);
    setQuickDuration(chip.duration ? String(chip.duration) : '');
    setQuickTagsText(chip.tags);
    setSubmitError(null);
    quickSummaryRef.current?.focus();
  }

  function runSmartParseImmediate(value: string) {
    const parsed = parseSmartInput(value, quickPillar);
    if (parsed.ok) {
      setDraftPayload(parsed.data);
      setParseMode(parsed.mode);
      setParseHint(null);
      setDraftTagsText(parsed.data.tags.join(' '));
      if (parsed.extractedDurationMinutes && !geminiDuration.trim()) {
        setGeminiDuration(String(parsed.extractedDurationMinutes));
      }
    } else {
      setDraftPayload(null);
      setParseMode(null);
      setParseHint(parsed.error);
      setDraftTagsText('');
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
    // Open Gemini synchronously inside the click gesture so iOS Safari does not block it
    const popup =
      typeof window !== 'undefined'
        ? window.open(GEMINI_APP_URL, '_blank', 'noopener,noreferrer')
        : null;
    setGeminiPopupBlocked(!popup);

    const ok = await copyTextToClipboard(generatedInterrogationPrompt);
    if (ok && popup) {
      setLaunchedGemini(true);
      onNotify({
        message: `已复制「${PILLAR_META[promptPillar].shortLabel}」提示词并直开 Gemini，聊完直接粘贴回来即可智能入库`,
        tone: 'success',
      });
      window.setTimeout(() => setLaunchedGemini(false), 2000);
    } else if (ok && !popup) {
      setCopiedInterrogationPrompt(true);
      onNotify({
        message: '已复制提示词，浏览器拦截了自动弹窗，请点下方直达链接打开 Gemini',
        tone: 'info',
      });
      window.setTimeout(() => setCopiedInterrogationPrompt(false), 2000);
    } else if (popup) {
      onNotify({
        message: '已打开 Gemini，请顺手复制下方提示词粘贴使用',
        tone: 'info',
      });
    } else {
      onNotify({
        message: '请先复制提示词，再点击下方直达链接打开 Gemini',
        tone: 'info',
      });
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
    setDraftPayload((prev) => {
      if (!prev) return prev;
      const next = [...prev.takeaways];
      next[index] = value;
      return { ...prev, takeaways: next };
    });
  }

  function addTakeaway() {
    setDraftPayload((prev) =>
      prev ? { ...prev, takeaways: [...prev.takeaways, ''] } : prev,
    );
  }

  function removeTakeaway(index: number) {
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
    if (submitting) return;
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

    const reqBody: CheckoutRequest = {
      mode: 'gemini_json',
      payload: finalPayload,
      raw_json: rawInput.trim() || undefined,
      duration_minutes: validDuration,
      practiced_vocab_ids:
        finalPayload.pillar === 'english' && selectedVocabIds.length > 0
          ? selectedVocabIds
          : undefined,
    };

    await submitCheckout(reqBody);
  }

  async function submitQuickLoot() {
    if (submitting) return;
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

    const reqBody: CheckoutRequest = {
      mode: 'quick_loot',
      pillar: quickPillar,
      title,
      loot_summary: summary,
      duration_minutes: validDuration,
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
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      void submitQuickLoot();
    }
  }

  async function submitCheckout(body: CheckoutRequest) {
    const startedAt = Date.now();
    setSubmitStartedAt(startedAt);
    setLastElapsedMs(null);
    setSubmitting(true);
    setSubmitError(null);
    onSyncingChange?.(true);

    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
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

      setLastElapsedMs(Math.max(1, Date.now() - startedAt));
      setResult(data);
      await onCheckoutSuccess(data);
    } catch {
      setSubmitError('网络异常，未能连接到结账服务');
    } finally {
      setSubmitting(false);
      onSyncingChange?.(false);
    }
  }

  function handleResetForAnother() {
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
    setSubmitError(null);
  }

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      closeDisabled={submitting}
      ariaLabel="结账与快记弹窗"
      panelClassName="surface-elevated flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl"
    >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="inline-grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-[#ffb627]/32 border-b-[3px] border-b-[#543705] bg-gradient-to-b from-[#3d2d14] to-[#291e0e] text-[#ffd275] shadow-[inset_0_1px_0_rgba(255,228,165,0.22)]"
              aria-hidden="true"
            >
              <ReceiptText className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold text-[#f7f8fc] sm:text-base">
                结账 / 3 秒快记
              </h2>
              <p className="truncate text-[11px] text-[#98a2be]">
                <span className="sm:hidden">直记即入库，自动多端同步</span>
                <span className="hidden sm:inline">直记即入库，自动同步 Notion · Sheets · Docs · n8n</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            title="关闭结账弹窗"
            aria-label="关闭结账弹窗"
            className="btn-secondary flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-[#c4cbe0] sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 pb-safe">
          {result ? (
            <div className="space-y-4">
              <div className="tactile-card rounded-2xl border-[#2dd4a8]/35 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-[#2dd4a8]" />
                    <span className="text-sm font-bold text-[#f7f8fc]">
                      已入库并完成结算
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <SyncThinkingLoader
                      running={false}
                      elapsedMs={lastElapsedMs}
                      settled
                    />
                    <span className="rounded-lg border border-[#ffb627]/40 bg-[#ffb627]/16 px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-[#ffd275]">
                      +{result.xp_earned} XP
                    </span>
                  </div>
                </div>
                <p className="mt-3 text-sm font-bold text-[#f7f8fc]">
                  {result.payload.title}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#c4cbe0]">
                  {result.payload.loot_summary}
                </p>
              </div>

              <SyncStatusBadges
                syncStatus={result.sync_status}
                durationMs={lastElapsedMs}
                includeN8n
                variant="detailed"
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
                  className={`flex min-h-[40px] min-w-0 items-center justify-center gap-1.5 rounded-xl px-1.5 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0 sm:h-9 sm:px-2.5 sm:text-xs ${
                    tab === 'quick_loot'
                      ? 'border border-white/[0.11] bg-[#252a3d] text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_3px_8px_rgba(0,0,0,0.35)]'
                      : 'border border-transparent text-[#98a2be] hover:text-[#f7f8fc]'
                  }`}
                >
                  <Zap className="hidden h-3.5 w-3.5 shrink-0 text-[#2dd4a8] sm:inline" />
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
                  className={`flex min-h-[40px] min-w-0 items-center justify-center gap-1.5 rounded-xl px-1.5 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0 sm:h-9 sm:px-2.5 sm:text-xs ${
                    tab === 'gemini_json'
                      ? 'border border-white/[0.11] bg-[#252a3d] text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_3px_8px_rgba(0,0,0,0.35)]'
                      : 'border border-transparent text-[#98a2be] hover:text-[#f7f8fc]'
                  }`}
                >
                  <ClipboardPaste className="hidden h-3.5 w-3.5 shrink-0 text-[#4da6ff] sm:inline" />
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
                  className={`flex min-h-[40px] min-w-0 items-center justify-center gap-1.5 rounded-xl px-1.5 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0 sm:h-9 sm:px-2.5 sm:text-xs ${
                    tab === 'gemini_prompt'
                      ? 'border border-white/[0.11] bg-[#252a3d] text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_3px_8px_rgba(0,0,0,0.35)]'
                      : 'border border-transparent text-[#98a2be] hover:text-[#f7f8fc]'
                  }`}
                >
                  <Sparkles className="hidden h-3.5 w-3.5 shrink-0 text-[#ffb627] sm:inline" />
                  <span className="truncate sm:hidden">Gemini 拷问</span>
                  <span className="hidden truncate sm:inline">去 Gemini 深度拷问</span>
                </button>
              </div>

              {fromPomodoro && (
                <div className="mb-3.5 rounded-xl border border-[#2dd4a8]/35 bg-[#2dd4a8]/12 px-3.5 py-2 text-xs text-[#7bf0cf]">
                  番茄钟时长与 XP 已自动入账；此处只需记录知识卡片，附加时长可留空。
                </div>
              )}

              {tab === 'quick_loot' ? (
                /* Tab 1 (Primary): 3 秒直记 */
                <form onSubmit={handleSubmitQuickLoot} className="space-y-4">
                  {/* Pillar Selector */}
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#f7f8fc]">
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
                            onClick={() => {
                              setQuickPillar(p);
                              setActiveChipId(null);
                            }}
                            className={`flex min-h-[40px] min-w-0 items-center justify-center gap-1 rounded-xl border px-1 text-xs font-semibold transition sm:min-h-0 sm:h-9 ${
                              active
                                ? `${meta.accentBorder} ${meta.accentBgSoft} text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]`
                                : 'border-white/[0.08] bg-[#131621] text-[#98a2be] hover:border-white/[0.16] hover:text-[#f7f8fc]'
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
                      <span className="text-xs font-semibold text-[#f7f8fc]">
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
                            className={`inline-flex min-h-[40px] max-w-full items-center gap-1.5 rounded-xl border px-3 py-1.5 text-left text-xs font-semibold transition sm:min-h-0 sm:h-8 sm:px-2.5 ${
                              selected
                                ? `${activeQuickPillarMeta.accentBorder} ${activeQuickPillarMeta.accentBgSoft} text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]`
                                : 'border-white/[0.1] bg-[#131621] text-[#c4cbe0] hover:border-white/[0.2] hover:text-[#f7f8fc]'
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
                        className="mb-1.5 flex items-center justify-between text-xs font-semibold text-[#f7f8fc]"
                      >
                        <span>
                          一句话战利品摘要{' '}
                          <span className="text-[#ffb627]">*</span>
                        </span>
                        <span className="hidden text-[11px] font-normal text-[#98a2be] sm:inline">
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
                    </div>

                    <div>
                      <label
                        htmlFor="quick-loot-title"
                        className="mb-1 block text-[11px] font-medium text-[#98a2be]"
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
                    <label className="mb-1.5 block text-xs font-semibold text-[#f7f8fc]">
                      投入分钟（选填）
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {QUICK_DURATION_PRESETS.map((mins) => {
                        const active = quickDuration === String(mins);
                        return (
                          <button
                            key={mins}
                            type="button"
                            onClick={() =>
                              setQuickDuration(active ? '' : String(mins))
                            }
                            className={`min-h-[40px] rounded-xl border px-3 text-xs font-semibold tabular-nums transition sm:min-h-0 sm:h-8 sm:px-2.5 ${
                              active
                                ? 'border-[#ffb627]/50 bg-[#ffb627]/18 text-[#ffd275]'
                                : 'border-white/[0.09] bg-[#131621] text-[#c4cbe0] hover:border-white/[0.18] hover:text-[#f7f8fc]'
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
                        aria-label="自定义投入分钟"
                        value={quickDuration}
                        onChange={(e) => setQuickDuration(e.target.value)}
                        placeholder="自定义"
                        className="input-obsidian h-10 w-24 rounded-xl px-2.5 text-xs tabular-nums sm:h-8"
                      />
                    </div>
                  </div>

                  {/* Collapsible Optional Tags & Notes */}
                  <div className="tactile-well rounded-xl px-3 py-1.5">
                    <button
                      type="button"
                      onClick={() => setShowMoreQuickFields((prev) => !prev)}
                      aria-expanded={showMoreQuickFields}
                      className="flex min-h-[40px] w-full items-center justify-between gap-2 text-left text-xs font-semibold text-[#c4cbe0] transition hover:text-[#f7f8fc] sm:min-h-0 sm:h-8"
                    >
                      <span className="flex items-center gap-2">
                        <span>标签与补充笔记（选填）</span>
                        {quickTagsCount > 0 && (
                          <span className="rounded-md border border-[#2dd4a8]/35 bg-[#2dd4a8]/12 px-1.5 py-0.5 text-[10px] font-semibold text-[#5ce8c3]">
                            已带 {quickTagsCount} 个标签
                          </span>
                        )}
                      </span>
                      {showMoreQuickFields ? (
                        <ChevronUp className="h-4 w-4 shrink-0 text-[#98a2be]" />
                      ) : (
                        <ChevronDown className="h-4 w-4 shrink-0 text-[#98a2be]" />
                      )}
                    </button>

                    {showMoreQuickFields && (
                      <div className="mt-2 space-y-2.5 border-t border-white/[0.07] pb-2 pt-2.5">
                        <div>
                          <label
                            htmlFor="quick-loot-tags"
                            className="mb-1 block text-[11px] font-medium text-[#98a2be]"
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
                            className="mb-1 block text-[11px] font-medium text-[#98a2be]"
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
                      className="rounded-xl border border-[#ff5c5c]/35 bg-[#ff5c5c]/12 px-3.5 py-2.5 text-xs text-[#ffb3b3]"
                    >
                      {submitError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || !quickSummary.trim()}
                    className="btn-primary flex h-11 w-full items-center justify-center gap-2 text-xs font-bold"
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
                                ? `${pMeta.accentBorder} ${pMeta.accentBgSoft} text-[#f7f8fc]`
                                : 'border-transparent text-[#98a2be] hover:text-[#f7f8fc]'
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
                        className="text-xs font-semibold text-[#c4cbe0]"
                      >
                        粘贴任意 Gemini 回复、Markdown 笔记或结账 JSON
                      </label>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleCopyCheckoutCommand()}
                          title="复制独立结账指令，粘贴到任意已有 Gemini 对话末尾"
                          className="btn-secondary inline-flex min-h-[40px] items-center gap-1 px-2.5 text-xs text-[#c4cbe0] sm:min-h-0 sm:h-7 sm:px-2 sm:text-[11px]"
                        >
                          {copiedCheckoutPrompt ? (
                            <Check className="h-3 w-3 text-[#2dd4a8]" />
                          ) : (
                            <Copy className="h-3 w-3 text-[#ffb627]" />
                          )}
                          <span>独立结账指令</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handlePasteFromClipboard()}
                          className="btn-secondary inline-flex min-h-[40px] items-center gap-1 px-3 text-xs text-[#f7f8fc] sm:min-h-0 sm:h-7 sm:px-2.5 sm:text-[11px]"
                        >
                          <ClipboardPaste className="h-3 w-3 text-[#4da6ff]" />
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
                      <div className="mt-2 flex items-start gap-2 rounded-xl border border-[#4da6ff]/30 bg-[#4da6ff]/10 px-3 py-2 text-xs text-[#9ad0ff]">
                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#4da6ff]" />
                        <span>{parseHint}</span>
                      </div>
                    )}
                  </div>

                  {draftPayload && parseMode && (
                    <div
                      className={`tactile-well space-y-3 rounded-2xl p-4 ${
                        parseMode === 'json'
                          ? 'border-[#2dd4a8]/30'
                          : 'border-[#4da6ff]/30'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {parseMode === 'json' ? (
                          <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#2dd4a8]/40 bg-[#2dd4a8]/14 px-2.5 py-1 text-xs font-bold text-[#5ce8c3]">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#2dd4a8]" />
                            <span>JSON 精确解析</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#4da6ff]/40 bg-[#4da6ff]/14 px-2.5 py-1 text-xs font-bold text-[#8ac5ff]">
                            <Wand2 className="h-3.5 w-3.5 shrink-0 text-[#4da6ff]" />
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
                        <p className="text-[11px] leading-relaxed text-[#98a2be]">
                          已自动提炼标题、核心结论与标签，完整原文会保留在笔记中；可直接微调后一键入库。
                        </p>
                      )}

                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-[#98a2be]">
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
                        <label className="mb-1 block text-[11px] font-medium text-[#98a2be]">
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
                          <label className="text-[11px] font-medium text-[#98a2be]">
                            核心结论（{draftPayload.takeaways.length} 条）
                          </label>
                          <button
                            type="button"
                            onClick={addTakeaway}
                            className="btn-tertiary inline-flex min-h-[40px] items-center gap-1 px-2 text-xs font-semibold text-[#ffd275] sm:min-h-0 sm:h-7 sm:text-[11px]"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>添加</span>
                          </button>
                        </div>
                        <div className="space-y-1.5">
                          {draftPayload.takeaways.map((item, idx) => (
                            <div key={idx} className="flex items-center gap-1.5">
                              <span className="w-4 shrink-0 text-center font-mono text-[11px] font-bold tabular-nums text-[#ffb627]">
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
                                  className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#98a2be] transition hover:bg-[#ff5c5c]/14 hover:text-[#ff9b9b] sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-[#98a2be]">
                          标签（空格或逗号分隔）
                        </label>
                        <input
                          type="text"
                          value={draftTagsText}
                          onChange={(e) => setDraftTagsText(e.target.value)}
                          placeholder="自动从 #标签 或当前支柱生成，可自由增删"
                          className="input-obsidian h-10 w-full rounded-xl px-3 text-xs sm:h-9"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-[#98a2be]">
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
                          <label className="mb-1 block text-[11px] font-medium text-[#98a2be]">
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
                          <label className="mb-1 block text-[11px] font-medium text-[#98a2be]">
                            附加分钟（选填）
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={600}
                            value={geminiDuration}
                            onChange={(e) => setGeminiDuration(e.target.value)}
                            placeholder="如 30"
                            className="input-obsidian h-10 w-full rounded-xl px-3 text-xs tabular-nums sm:h-9"
                          />
                        </div>
                      </div>

                      {draftPayload.pillar === 'english' &&
                        pendingVocab.length > 0 && (
                          <div className="border-t border-white/[0.08] pt-3">
                            <p className="mb-2 text-[11px] font-medium text-[#c4cbe0]">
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
                                    className={`inline-flex min-h-[40px] items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition sm:min-h-0 sm:h-7 sm:px-2 sm:text-[11px] ${
                                      checked
                                        ? 'border-[#4da6ff]/50 bg-[#4da6ff]/18 text-[#9ad0ff]'
                                        : 'border-white/[0.09] bg-[#1d202e] text-[#c4cbe0] hover:text-[#f7f8fc]'
                                    }`}
                                  >
                                    {checked && (
                                      <Check className="h-3 w-3 text-[#4da6ff]" />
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
                      className="rounded-xl border border-[#ff5c5c]/35 bg-[#ff5c5c]/12 px-3.5 py-2.5 text-xs text-[#ffb3b3]"
                    >
                      {submitError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || !draftPayload}
                    className="btn-primary flex h-11 w-full items-center justify-center gap-2 text-xs font-bold"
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
                    <p className="mb-2 text-xs font-semibold text-[#f7f8fc]">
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
                            className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition sm:min-h-0 sm:h-9 ${
                              active
                                ? `${pMeta.accentBorder} ${pMeta.accentBgSoft} text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]`
                                : 'border-white/[0.08] bg-[#131621] text-[#98a2be] hover:border-white/[0.16] hover:text-[#f7f8fc]'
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
                    <p className="mt-2 text-xs leading-relaxed text-[#98a2be]">
                      {PILLAR_META[promptPillar].description}
                    </p>
                  </div>

                  {/* Mode Toggle: Free External Gemini vs Zero-Clipboard In-App BYOK */}
                  <div className="tactile-well grid grid-cols-2 gap-1 rounded-xl p-1">
                    <button
                      type="button"
                      onClick={() => setPromptSubMode('external')}
                      className={`min-h-[40px] rounded-lg px-2 text-xs font-bold transition sm:min-h-[34px] ${
                        promptSubMode === 'external'
                          ? 'border border-white/[0.11] bg-[#252a3d] text-[#f7f8fc]'
                          : 'text-[#98a2be] hover:text-[#f7f8fc]'
                      }`}
                    >
                      免费外跳 Gemini
                    </button>
                    <button
                      type="button"
                      onClick={() => setPromptSubMode('byok')}
                      className={`min-h-[40px] rounded-lg px-2 text-xs font-bold transition sm:min-h-[34px] ${
                        promptSubMode === 'byok'
                          ? 'border border-[#4da6ff]/40 bg-[#4da6ff]/15 text-[#f7f8fc]'
                          : 'text-[#98a2be] hover:text-[#f7f8fc]'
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
                      <div className="tactile-well max-h-52 overflow-y-auto whitespace-pre-wrap break-words rounded-2xl p-3.5 font-mono text-[11px] leading-relaxed text-[#c4cbe0]">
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
                            <Copy className="h-3.5 w-3.5 text-[#ffb627]" />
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
                            <Check className="h-3.5 w-3.5 text-[#2dd4a8]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5 text-[#4da6ff]" />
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
