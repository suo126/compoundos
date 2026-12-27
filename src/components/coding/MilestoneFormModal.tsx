'use client';

import { useState, type FormEvent } from 'react';
import { Flag, Loader2, Plus, X } from 'lucide-react';
import type { CodingMilestoneStatus } from '@/types/compound';
import { isValidHttpUrl } from '@/components/ui-meta';

interface MilestoneFormModalProps {
  open: boolean;
  existingPhases: string[];
  onClose: () => void;
  onCreate: (input: {
    phase: string;
    title: string;
    description: string | null;
    status: CodingMilestoneStatus;
    key_takeaway: string | null;
    notion_url: string | null;
    source_url?: string | null;
    isBackfill: boolean;
  }) => Promise<boolean>;
}

const DEFAULT_PHASE_SUGGESTIONS = [
  'Phase 1 · 工程地基',
  'Phase 2 · 全栈核心',
  'Phase 3 · 并发与可靠性',
  'Phase 4 · AI 工程与架构',
  '自定义实战项目',
];

export function MilestoneFormModal({
  open,
  existingPhases,
  onClose,
  onCreate,
}: MilestoneFormModalProps) {
  const phaseSuggestions = Array.from(
    new Set([...existingPhases, ...DEFAULT_PHASE_SUGGESTIONS]),
  ).slice(0, 6);

  const [phase, setPhase] = useState(
    existingPhases[existingPhases.length - 1] ?? DEFAULT_PHASE_SUGGESTIONS[0],
  );
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<CodingMilestoneStatus>('todo');
  const [keyTakeaway, setKeyTakeaway] = useState('');
  const [notionUrl, setNotionUrl] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [isBackfill, setIsBackfill] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;

    const cleanPhase = phase.trim();
    const cleanTitle = title.trim();
    const cleanNotion = notionUrl.trim();

    if (!cleanPhase) {
      setError('请填写所属阶段（例如 Phase 1 · 工程地基）');
      return;
    }
    if (!cleanTitle) {
      setError('请填写课程或项目里程碑标题');
      return;
    }
    if (cleanNotion && !isValidHttpUrl(cleanNotion)) {
      setError('Notion 链接必须是合法的 http:// 或 https:// 地址');
      return;
    }
    const cleanSource = sourceUrl.trim();
    if (cleanSource && !isValidHttpUrl(cleanSource)) {
      setError('学习来源链接必须是合法的 http:// 或 https:// 地址');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const ok = await onCreate({
        phase: cleanPhase,
        title: cleanTitle,
        description: description.trim() || null,
        status,
        key_takeaway: keyTakeaway.trim() || null,
        notion_url: cleanNotion || null,
        source_url: cleanSource || null,
        isBackfill: status === 'done' ? isBackfill : false,
      });
      if (ok) {
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="新增编程里程碑弹窗"
      className="fixed inset-0 z-50 flex items-end justify-center bg-[var(--modal-backdrop)] p-0 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="surface-elevated flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl dark:border-b-[3px] dark:border-b-black/55 sm:rounded-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-hairline px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-accent/32 border-b-[2.5px] dark:border-b-[#573806] bg-tint-amber text-amber-ink">
              <Flag className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-ink sm:text-base">
                新增编程里程碑
              </h2>
              <p className="text-[11px] text-ink-2">
                添加自定义课程、技术专题或个人实战项目节点
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭弹窗"
            className="btn-secondary flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-ink-2 sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form Body */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex-1 space-y-4 overflow-y-auto px-5 py-4 pb-safe"
        >
          {/* Phase */}
          <div>
            <label
              htmlFor="milestone-phase"
              className="mb-1.5 block text-xs font-bold text-ink"
            >
              所属阶段 <span className="text-amber-ink">*</span>
            </label>
            <input
              id="milestone-phase"
              type="text"
              value={phase}
              onChange={(e) => setPhase(e.target.value)}
              placeholder="例如：Phase 2 · 全栈核心"
              className="input-obsidian h-10 w-full rounded-xl px-3 text-xs"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {phaseSuggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => setPhase(suggestion)}
                  className={`min-h-[40px] rounded-full border px-2.5 py-1 text-[11px] font-bold transition sm:min-h-0 ${
                    phase === suggestion
                      ? 'border-amber-accent/50 bg-amber-accent/18 text-amber-ink'
                      : 'border-hairline bg-surface-raised text-ink-2 hover:text-ink'
                  }`}
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>

          {/* Title */}
          <div>
            <label
              htmlFor="milestone-title"
              className="mb-1.5 block text-xs font-bold text-ink"
            >
              课程 / 实战主题标题 <span className="text-amber-ink">*</span>
            </label>
            <input
              id="milestone-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：Python FastAPI 异步任务与 Pydantic 校验实战"
              autoFocus
              className="input-obsidian h-10 w-full rounded-xl px-3 text-xs"
            />
          </div>

          {/* Description */}
          <div>
            <label
              htmlFor="milestone-desc"
              className="mb-1.5 block text-xs font-bold text-ink"
            >
              验收目标 / 简述（选填）
            </label>
            <textarea
              id="milestone-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="这节课或项目跑通什么才算真正过关？"
              className="input-obsidian w-full rounded-xl px-3 py-2 text-xs leading-relaxed"
            />
          </div>

          {/* Initial Status */}
          <div>
            <label className="mb-1.5 block text-xs font-bold text-ink">
              初始状态
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { key: 'todo', label: '未开始' },
                  { key: 'in_progress', label: '进行中' },
                  { key: 'done', label: '已通关 (+40XP)' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setStatus(opt.key)}
                  className={`min-h-[40px] rounded-xl border border-b-[2.5px] text-xs font-bold transition sm:h-9 ${
                    status === opt.key
                      ? opt.key === 'done'
                        ? 'border-mint-accent/45 dark:border-b-[#12785d] bg-mint-accent/18 text-mint-ink'
                        : opt.key === 'in_progress'
                          ? 'border-coral-accent/45 dark:border-b-[#841b24] bg-coral-accent/18 text-coral-ink'
                          : 'border-amber-accent/45 dark:border-b-[#8c5a06] bg-amber-accent/18 text-amber-ink'
                      : 'border-hairline dark:border-b-black/45 bg-surface-raised text-ink-2 hover:text-ink'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {status === 'done' && (
              <label className="mt-2.5 flex cursor-pointer items-center gap-2 rounded-xl border border-amber-accent/32 bg-amber-accent/[0.1] px-3 py-2.5 text-[11px] text-amber-ink">
                <input
                  type="checkbox"
                  checked={isBackfill}
                  onChange={(e) => setIsBackfill(e.target.checked)}
                  className="h-4 w-4 rounded accent-[#ffb627]"
                />
                <span>标记为历史已学补录（记录成就并发放 +40 XP，不刷爆今日专注分钟）</span>
              </label>
            )}
          </div>

          {/* Key Takeaway */}
          <div>
            <label
              htmlFor="milestone-takeaway"
              className="mb-1.5 block text-xs font-bold text-ink"
            >
              核心收获 / 避坑结论（选填）
            </label>
            <textarea
              id="milestone-takeaway"
              rows={3}
              value={keyTakeaway}
              onChange={(e) => setKeyTakeaway(e.target.value)}
              placeholder="可随时留空，等学完再回来展开补充..."
              className="input-obsidian w-full rounded-xl px-3 py-2 text-xs leading-relaxed"
            />
          </div>

          {/* Source URL */}
          <div>
            <label
              htmlFor="milestone-source-url"
              className="mb-1.5 block text-xs font-bold text-ink"
            >
              学习来源链接（选填，视频/文档/仓库）
            </label>
            <input
              id="milestone-source-url"
              type="url"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="https://…"
              className="input-obsidian h-10 w-full rounded-xl px-3 font-mono text-xs"
            />
          </div>

          {/* Notion URL */}
          <div>
            <label
              htmlFor="milestone-notion"
              className="mb-1.5 block text-xs font-bold text-ink"
            >
              关联 Notion 链接（选填）
            </label>
            <input
              id="milestone-notion"
              type="url"
              value={notionUrl}
              onChange={(e) => setNotionUrl(e.target.value)}
              placeholder="https://www.notion.so/..."
              className="input-obsidian h-10 w-full rounded-xl px-3 font-mono text-xs"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-coral-accent/32 bg-coral-accent/[0.09] px-3 py-2 text-xs text-coral-ink">
              {error}
            </div>
          )}

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary flex min-h-[40px] flex-1 items-center justify-center rounded-xl text-xs sm:h-10"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="btn-primary flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl text-xs disabled:opacity-50 sm:h-10"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              <span>创建里程碑</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
