'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  AlertTriangle,
  Brain,
  Calendar,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Pencil,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  ALL_PILLARS,
  type ApiErrorResponse,
  type DeleteVaultResponse,
  type PatchReviewResponse,
  type PatchVaultResponse,
  type Pillar,
  type VaultItem,
} from '@/types/compound';
import { formatVaultCardMarkdown } from '@/lib/local-srs';
import {
  PILLAR_META,
  copyTextToClipboard,
  getReviewStageLabel,
  isValidHttpUrl,
} from '@/components/ui-meta';
import { ModalShell } from '@/components/ModalShell';

interface VaultCardModalProps {
  item: VaultItem | null;
  configured: boolean;
  onClose: () => void;
  onUpdated: (item: VaultItem) => void;
  onDeleted: (id: string, xpReverted: number) => void;
  onEnqueued: (itemId: string, nextReviewDate: string) => void;
  onOpenFitnessTab?: () => void;
  onUnauthorized: () => void;
  onToast: (msg: string, xp?: number) => void;
}

function renderInlineCode(text: string): ReactNode[] {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="mx-0.5 rounded-md border border-white/[0.1] bg-[#0e1018] px-1.5 py-[1px] font-mono text-[11px] text-[#ffd275]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

/**
 * 安全的轻量 Markdown 渲染器（零 dangerouslySetInnerHTML，支持行内代码与横滑提示）
 */
function renderSafeMarkdownBlocks(text: string): ReactNode[] {
  const normalized = text.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const nodes: ReactNode[] = [];

  let inFence = false;
  let fenceLang = '';
  let fenceLines: string[] = [];

  const flushFence = (key: string) => {
    if (fenceLines.length === 0) return;
    nodes.push(
      <div
        key={key}
        className="my-2 overflow-hidden rounded-xl border border-white/[0.08] bg-[#0e1018]"
      >
        <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-3 py-1 font-mono text-[10px] text-[#98a2be]">
          <span>{fenceLang || 'code'}</span>
          <span className="font-sans text-[10px] text-[#98a2be]/80">可左右滑动</span>
        </div>
        <pre className="overflow-x-auto p-3 font-mono text-[11.5px] leading-relaxed text-[#e6eaf7]">
          <code>{fenceLines.join('\n')}</code>
        </pre>
      </div>,
    );
    fenceLines = [];
    fenceLang = '';
  };

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith('```')) {
      if (inFence) {
        flushFence(`code-${idx}`);
        inFence = false;
      } else {
        inFence = true;
        fenceLang = trimmed.slice(3).trim();
      }
      return;
    }

    if (inFence) {
      fenceLines.push(rawLine);
      return;
    }

    if (!trimmed) {
      nodes.push(<div key={`sp-${idx}`} className="h-1.5" />);
      return;
    }

    if (trimmed.startsWith('### ')) {
      nodes.push(
        <h4
          key={`h3-${idx}`}
          className="mt-3 text-xs font-bold tracking-tight text-[#ffd275]"
        >
          {renderInlineCode(trimmed.slice(4))}
        </h4>,
      );
      return;
    }

    if (trimmed.startsWith('## ') || trimmed.startsWith('# ')) {
      nodes.push(
        <h3
          key={`h2-${idx}`}
          className="mt-3 text-[13px] font-bold tracking-tight text-[#f7f8fc]"
        >
          {renderInlineCode(trimmed.replace(/^#+\s+/, ''))}
        </h3>,
      );
      return;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      nodes.push(
        <div
          key={`li-${idx}`}
          className="flex items-start gap-2 pl-1 text-xs leading-relaxed text-[#d7dced]"
        >
          <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-[#ffb627]" />
          <span className="min-w-0 break-words">
            {renderInlineCode(trimmed.replace(/^[-*•]\s+/, ''))}
          </span>
        </div>,
      );
      return;
    }

    nodes.push(
      <p
        key={`p-${idx}`}
        className="break-words text-xs leading-relaxed text-[#d7dced]"
      >
        {renderInlineCode(rawLine)}
      </p>,
    );
  });

  if (inFence) {
    flushFence('code-eof');
  }

  return nodes;
}

export function VaultCardModal(props: VaultCardModalProps) {
  if (!props.item) return null;
  return <VaultCardModalContent key={props.item.id} {...props} item={props.item} />;
}

function VaultCardModalContent({
  item,
  configured,
  onClose,
  onUpdated,
  onDeleted,
  onEnqueued,
  onOpenFitnessTab,
  onUnauthorized,
  onToast,
}: Omit<VaultCardModalProps, 'item'> & { item: VaultItem }) {
  const [mode, setMode] = useState<'read' | 'edit'>('read');
  const [copied, setCopied] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [enqueuing, setEnqueuing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [questionRevealed, setQuestionRevealed] = useState(false);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  // Edit form fields initialized directly from item (keyed by item.id)
  const [title, setTitle] = useState(item.title);
  const [pillar, setPillar] = useState<Pillar>(item.pillar);
  const [lootSummary, setLootSummary] = useState(item.loot_summary);
  const [tagsText, setTagsText] = useState(item.tags.join(' '));
  const [takeawaysText, setTakeawaysText] = useState(item.takeaways.join('\n'));
  const [actionScenario, setActionScenario] = useState(item.action_scenario);
  const [reviewQuestion, setReviewQuestion] = useState(item.review_question);
  const [fullNotes, setFullNotes] = useState(item.full_notes);

  const resetFormFromItem = () => {
    setTitle(item.title);
    setPillar(item.pillar);
    setLootSummary(item.loot_summary);
    setTagsText(item.tags.join(' '));
    setTakeawaysText(item.takeaways.join('\n'));
    setActionScenario(item.action_scenario);
    setReviewQuestion(item.review_question);
    setFullNotes(item.full_notes);
  };

  const switchMode = (nextMode: 'read' | 'edit') => {
    setErrorMsg(null);
    setShowDeleteConfirm(false);
    if (nextMode === 'edit') {
      resetFormFromItem();
    }
    setMode(nextMode);
    window.requestAnimationFrame(() => {
      bodyRef.current?.scrollTo({ top: 0 });
    });
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving && !deleting) {
        if (showDeleteConfirm) {
          setShowDeleteConfirm(false);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleting, onClose, saving, showDeleteConfirm]);

  const pMeta = PILLAR_META[item.pillar] ?? PILLAR_META.thinking;

  async function handleCopyMarkdown() {
    if (!item) return;
    const ok = await copyTextToClipboard(formatVaultCardMarkdown(item));
    if (ok) {
      setCopied(true);
      onToast('已复制复利卡片 Markdown');
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      onToast('复制失败，请检查剪贴板权限');
    }
  }

  async function handleEnqueueToday() {
    if (!item || enqueuing || !configured || item.srs.is_due) return;
    setEnqueuing(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/reviews', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          card_id: item.id,
          action: 'enqueue_today',
          source: 'local',
          current_stage: item.srs.stage,
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => null)) as
        | PatchReviewResponse
        | ApiErrorResponse
        | null;
      if (!res.ok || !data || !data.ok) {
        setErrorMsg(
          data && !data.ok && data.error ? data.error : '加入今日盲盒失败，请重试',
        );
        return;
      }
      onEnqueued(item.id, data.next_review_date);
      onToast('已排入今日旧知盲盒，返回「今日」即可自测');
    } catch {
      setErrorMsg('网络异常，未能加入今日盲盒');
    } finally {
      setEnqueuing(false);
    }
  }

  async function handleSaveEdit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!item || saving) return;
    const cleanTitle = title.trim();
    const cleanSummary = lootSummary.trim();
    if (!cleanTitle || !cleanSummary) {
      setErrorMsg('标题和一句话摘要不能为空');
      return;
    }

    const parsedTags = tagsText
      .split(/[\s,，、;；]+/)
      .map((t) => t.replace(/^#/, '').trim())
      .filter(Boolean);
    const parsedTakeaways = takeawaysText
      .split('\n')
      .map((line) => line.replace(/^(?:[-*•]\s+|\d+[.)、]\s*)/, '').trim())
      .filter(Boolean);

    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/vault', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: item.id,
          title: cleanTitle,
          pillar,
          loot_summary: cleanSummary,
          tags: parsedTags,
          takeaways: parsedTakeaways,
          action_scenario: actionScenario.trim(),
          review_question: reviewQuestion.trim(),
          full_notes: fullNotes.trim(),
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => null)) as
        | PatchVaultResponse
        | ApiErrorResponse
        | null;
      if (!res.ok || !data || !data.ok) {
        setErrorMsg(
          data && !data.ok && data.error ? data.error : '保存修改失败，请重试',
        );
        return;
      }
      onUpdated(data.item);
      setMode('read');
      onToast('复利卡片已保存');
    } catch {
      setErrorMsg('网络异常，未能保存修改');
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!item || deleting) return;
    setDeleting(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/vault?id=${encodeURIComponent(item.id)}`, {
        method: 'DELETE',
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => null)) as
        | DeleteVaultResponse
        | ApiErrorResponse
        | null;
      if (!res.ok || !data || !data.ok) {
        setErrorMsg(
          data && !data.ok && data.error ? data.error : '删除失败，请稍后重试',
        );
        return;
      }
      onDeleted(data.id, data.xp_reverted);
      onToast(
        data.xp_reverted > 0
          ? `已删除卡片并回退 ${data.xp_reverted} XP`
          : '已删除卡片',
      );
      onClose();
    } catch {
      setErrorMsg('网络异常，删除请求未完成');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <ModalShell
      open={Boolean(item)}
      onClose={onClose}
      closeDisabled={saving || deleting}
      ariaLabelledBy="vault-modal-title"
      backdropClassName="fixed inset-0 z-50 flex items-end justify-center bg-black/72 p-0 sm:items-center sm:p-5"
      panelClassName="surface-elevated flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl lg:max-w-3xl"
    >
        {/* Top Bar */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-white/[0.08] px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="min-w-0 flex-1">
            <h2
              id="vault-modal-title"
              className="break-words text-base font-bold leading-snug text-[#f7f8fc] sm:text-lg"
            >
              {mode === 'edit' ? '编辑复利卡片' : item.title}
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-semibold ${pMeta.accentBgSoft} ${pMeta.accentBorder} ${pMeta.accentText}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${pMeta.dotColor}`} />
                {pMeta.shortLabel}
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#131621] px-2 py-0.5 font-mono text-[#c4cbe0]">
                <Calendar className="h-3 w-3 text-[#98a2be]" />
                {item.log_date}
              </span>
              <span className="rounded-md border border-[#ffb627]/30 bg-[#ffb627]/14 px-2 py-0.5 font-mono font-bold tabular-nums text-[#ffd275]">
                +{item.xp_earned} XP
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-semibold ${
                  item.srs.is_due
                    ? 'border-[#ff5c5c]/35 bg-[#ff5c5c]/14 text-[#ff9999]'
                    : item.srs.eligible
                      ? 'border-[#2dd4a8]/30 bg-[#2dd4a8]/12 text-[#3de0b6]'
                      : 'border-white/[0.08] bg-[#131621] text-[#98a2be]'
                }`}
              >
                <Brain className="h-3 w-3" />
                {item.srs.is_due
                  ? '今日待复习'
                  : item.srs.eligible
                    ? `${getReviewStageLabel(item.srs.stage)} · ${item.srs.next_review_date}`
                    : '微打卡'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭详情弹窗"
            className="btn-secondary flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#c4cbe0] hover:text-[#f7f8fc] sm:h-9 sm:w-9"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {errorMsg && (
            <div
              role="alert"
              className="mb-3.5 flex items-start gap-2 rounded-xl border border-[#ff5c5c]/35 bg-[#ff5c5c]/12 px-3 py-2.5 text-xs text-[#ffb0b0]"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#ff5c5c]" />
              <span>{errorMsg}</span>
            </div>
          )}

          {mode === 'read' ? (
            <div className="space-y-4">
              {/* Summary */}
              <div className="tactile-well rounded-xl p-3.5">
                <p className="text-[11px] font-semibold text-[#98a2be]">
                  一句话战果摘要
                </p>
                <p className="mt-1 break-words text-sm leading-relaxed text-[#f7f8fc]">
                  {item.loot_summary}
                </p>
                {(item.source_name || item.chapter) && (
                  <p className="mt-2 font-mono text-[11px] text-[#98a2be]">
                    来源：{item.source_name ?? '未命名'}
                    {item.chapter ? ` · ${item.chapter}` : ''}
                  </p>
                )}
              </div>

              {/* Tags + External Links */}
              {(item.tags.length > 0 ||
                (item.notion_url && isValidHttpUrl(item.notion_url)) ||
                (item.doc_ref && isValidHttpUrl(item.doc_ref))) && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {item.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-lg border border-white/[0.09] bg-[#131621] px-2 py-1 text-[11px] font-medium text-[#c4cbe0]"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    {item.notion_url && isValidHttpUrl(item.notion_url) && (
                      <a
                        href={item.notion_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-white/[0.1] bg-[#131621] px-2.5 text-[11px] font-semibold text-[#62b3ff] hover:text-[#9fd0ff] sm:min-h-0 sm:h-7"
                      >
                        <span>Notion 原卡</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    {item.doc_ref && isValidHttpUrl(item.doc_ref) && (
                      <a
                        href={item.doc_ref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-white/[0.1] bg-[#131621] px-2.5 text-[11px] font-semibold text-[#3de0b6] hover:text-[#7ef5d4] sm:min-h-0 sm:h-7"
                      >
                        <span>Google Docs</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
              )}

              {/* Active Recall Question */}
              <div className="rounded-xl border border-[#ffb627]/25 bg-[#ffb627]/[0.06] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#ffd275]">
                    <Sparkles className="h-3.5 w-3.5" />
                    主动回忆自测题
                  </span>
                  <button
                    type="button"
                    onClick={() => setQuestionRevealed((v) => !v)}
                    className="inline-flex min-h-[40px] items-center rounded-lg px-2 text-[11px] font-semibold text-[#ffd275] hover:bg-white/[0.06] sm:min-h-0 sm:h-6"
                  >
                    {questionRevealed ? '隐藏参考要点' : '显示参考要点'}
                  </button>
                </div>
                <p className="mt-1.5 break-words text-[13px] leading-relaxed text-[#f7f8fc]">
                  {item.review_question}
                </p>

                {questionRevealed && item.takeaways.length > 0 && (
                  <ul className="mt-3 space-y-1.5 border-t border-white/[0.08] pt-2.5">
                    {item.takeaways.map((t, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2 text-xs leading-relaxed text-[#e6eaf7]"
                      >
                        <span className="font-mono text-[11px] font-bold text-[#ffb627]">
                          {idx + 1}.
                        </span>
                        <span className="min-w-0 break-words">{t}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Action Scenario */}
              {item.action_scenario && (
                <div className="tactile-well rounded-xl p-3.5">
                  <p className="text-[11px] font-semibold text-[#98a2be]">
                    迁移应用场景
                  </p>
                  <p className="mt-1 break-words text-xs leading-relaxed text-[#d7dced]">
                    {item.action_scenario}
                  </p>
                </div>
              )}

              {/* Full Notes */}
              {item.full_notes && (
                <div className="tactile-well rounded-xl p-3.5">
                  <p className="mb-2 text-[11px] font-semibold text-[#98a2be]">
                    完整复盘笔记
                  </p>
                  <div className="space-y-1">
                    {renderSafeMarkdownBlocks(item.full_notes)}
                  </div>
                </div>
              )}

              {/* Workout-linked notice */}
              {item.is_workout_linked && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#2dd4a8]/28 bg-[#2dd4a8]/10 px-3.5 py-2.5 text-xs text-[#9ff4de]">
                  <span>此记录与「健身」训练组绑定，如需删除请前往健身栏目操作以保持组数一致。</span>
                  {onOpenFitnessTab && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenFitnessTab();
                      }}
                      className="btn-secondary min-h-[40px] px-3 text-[11px] font-bold sm:min-h-0 sm:h-7"
                    >
                      去健身栏目
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <form id="vault-edit-form" onSubmit={handleSaveEdit} className="space-y-3.5">
              <div>
                <label htmlFor="vault-edit-title" className="mb-1 block text-xs font-semibold text-[#c4cbe0]">
                  标题
                </label>
                <input
                  id="vault-edit-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={200}
                  required
                  className="input-obsidian min-h-[44px] w-full rounded-xl px-3 text-sm sm:min-h-[40px] sm:text-xs"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="vault-edit-pillar" className="mb-1 block text-xs font-semibold text-[#c4cbe0]">
                    所属支柱
                  </label>
                  <select
                    id="vault-edit-pillar"
                    value={pillar}
                    onChange={(e) => setPillar(e.target.value as Pillar)}
                    className="input-obsidian min-h-[44px] w-full rounded-xl px-3 text-sm sm:min-h-[40px] sm:text-xs"
                  >
                    {ALL_PILLARS.map((p) => (
                      <option key={p} value={p} className="bg-[#131621] text-[#f7f8fc]">
                        {PILLAR_META[p].label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="vault-edit-tags" className="mb-1 block text-xs font-semibold text-[#c4cbe0]">
                    检索标签（空格或逗号分隔）
                  </label>
                  <input
                    id="vault-edit-tags"
                    type="text"
                    value={tagsText}
                    onChange={(e) => setTagsText(e.target.value)}
                    placeholder="如：Next.js 并发 缓存"
                    className="input-obsidian min-h-[44px] w-full rounded-xl px-3 text-sm sm:min-h-[40px] sm:text-xs"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="vault-edit-summary" className="mb-1 block text-xs font-semibold text-[#c4cbe0]">
                  一句话战果摘要
                </label>
                <input
                  id="vault-edit-summary"
                  type="text"
                  value={lootSummary}
                  onChange={(e) => setLootSummary(e.target.value)}
                  maxLength={500}
                  required
                  className="input-obsidian min-h-[44px] w-full rounded-xl px-3 text-sm sm:min-h-[40px] sm:text-xs"
                />
              </div>

              <div>
                <label htmlFor="vault-edit-takeaways" className="mb-1 block text-xs font-semibold text-[#c4cbe0]">
                  核心结论（每行一条）
                </label>
                <textarea
                  id="vault-edit-takeaways"
                  value={takeawaysText}
                  onChange={(e) => setTakeawaysText(e.target.value)}
                  rows={3}
                  className="input-obsidian w-full resize-none rounded-xl px-3 py-2 text-sm leading-relaxed sm:resize-y sm:text-xs"
                />
              </div>

              <div>
                <label htmlFor="vault-edit-action" className="mb-1 block text-xs font-semibold text-[#c4cbe0]">
                  迁移应用场景
                </label>
                <textarea
                  id="vault-edit-action"
                  value={actionScenario}
                  onChange={(e) => setActionScenario(e.target.value)}
                  maxLength={1000}
                  rows={2}
                  className="input-obsidian w-full resize-none rounded-xl px-3 py-2 text-sm leading-relaxed sm:resize-y sm:text-xs"
                />
              </div>

              <div>
                <label htmlFor="vault-edit-question" className="mb-1 block text-xs font-semibold text-[#c4cbe0]">
                  主动回忆考题（盲盒正面）
                </label>
                <textarea
                  id="vault-edit-question"
                  value={reviewQuestion}
                  onChange={(e) => setReviewQuestion(e.target.value)}
                  maxLength={600}
                  rows={2}
                  className="input-obsidian w-full resize-none rounded-xl px-3 py-2 text-sm leading-relaxed sm:resize-y sm:text-xs"
                />
              </div>

              <div>
                <label htmlFor="vault-edit-notes" className="mb-1 block text-xs font-semibold text-[#c4cbe0]">
                  完整复盘笔记（支持 Markdown）
                </label>
                <textarea
                  id="vault-edit-notes"
                  value={fullNotes}
                  onChange={(e) => setFullNotes(e.target.value)}
                  maxLength={12000}
                  rows={5}
                  className="input-obsidian w-full resize-none rounded-xl px-3 py-2 font-mono text-xs leading-relaxed sm:resize-y"
                />
              </div>
            </form>
          )}
        </div>

        {/* Bottom Sticky Action Bar (Single-row mobile + always-visible delete confirm) */}
        <div
          className={`flex shrink-0 items-center justify-between gap-1.5 border-t px-3 py-3 pb-safe sm:gap-2 sm:px-5 ${
            showDeleteConfirm && mode === 'read'
              ? 'border-[#ff5c5c]/40 bg-[#2a171c]'
              : 'border-white/[0.08] bg-[#171a27]'
          }`}
        >
          {mode === 'read' ? (
            showDeleteConfirm && !item.is_workout_linked ? (
              <>
                <span className="min-w-0 truncate text-xs font-semibold text-[#ffc0c0]">
                  确认删除？{item.xp_earned > 0 ? `（-${item.xp_earned} XP）` : ''}
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => setShowDeleteConfirm(false)}
                    className="btn-secondary min-h-[44px] px-3 text-xs font-semibold sm:min-h-0 sm:h-9"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => void handleConfirmDelete()}
                    className="btn-primary inline-flex min-h-[44px] items-center gap-1.5 px-3 text-xs font-bold sm:min-h-0 sm:h-9"
                  >
                    {deleting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                    <span>确认删除</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    disabled={!configured || item.srs.is_due || enqueuing}
                    onClick={() => void handleEnqueueToday()}
                    title={
                      item.srs.is_due
                        ? '该卡片已在今日旧知盲盒队列中'
                        : '将该卡片排入今日旧知盲盒进行主动回忆'
                    }
                    className="btn-mango inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 text-xs font-extrabold sm:min-h-0 sm:h-9 sm:px-3"
                  >
                    {enqueuing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Brain className="h-3.5 w-3.5" />
                    )}
                    <span className="sm:hidden">
                      {item.srs.is_due ? '已在盲盒' : '入盲盒'}
                    </span>
                    <span className="hidden sm:inline">
                      {item.srs.is_due ? '已在今日盲盒' : '加入今日盲盒'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopyMarkdown()}
                    className="btn-secondary inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap px-2.5 text-xs font-semibold sm:min-h-0 sm:h-9 sm:gap-1.5 sm:px-3"
                  >
                    {copied ? (
                      <Check className="h-3.5 w-3.5 text-[#2dd4a8]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span className="sm:hidden">{copied ? '已复制' : '复制'}</span>
                    <span className="hidden sm:inline">{copied ? '已复制' : '复制 MD'}</span>
                  </button>
                </div>

                <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    disabled={!configured}
                    onClick={() => switchMode('edit')}
                    className="btn-secondary inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap px-2.5 text-xs font-semibold sm:min-h-0 sm:h-9 sm:gap-1.5 sm:px-3"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>编辑</span>
                  </button>

                  {!item.is_workout_linked && (
                    <button
                      type="button"
                      disabled={!configured || deleting}
                      onClick={() => setShowDeleteConfirm(true)}
                      aria-label="删除此卡片"
                      className="btn-secondary inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center px-2.5 text-xs font-semibold text-[#ff8080] hover:border-[#ff5c5c]/40 sm:min-h-0 sm:h-9 sm:min-w-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span className="ml-1 hidden sm:inline">删除</span>
                    </button>
                  )}
                </div>
              </>
            )
          ) : (
            <>
              <button
                type="button"
                disabled={saving}
                onClick={() => switchMode('read')}
                className="btn-secondary min-h-[44px] px-4 text-xs font-semibold sm:min-h-0 sm:h-9"
              >
                取消
              </button>
              <button
                type="submit"
                form="vault-edit-form"
                disabled={saving}
                className="btn-mint inline-flex min-h-[44px] items-center gap-1.5 px-4 text-xs font-extrabold sm:min-h-0 sm:h-9"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                <span>保存修改</span>
              </button>
            </>
          )}
        </div>
    </ModalShell>
  );
}
