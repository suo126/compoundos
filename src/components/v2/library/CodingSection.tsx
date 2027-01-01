'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type {
  CodingMicroNote,
  CodingMicroNoteTag,
  CodingMilestone,
  CodingMilestoneStatus,
  CodingMilestonesSummary,
} from '@/types/compound';
import {
  createMilestone,
  deleteMilestone,
  fetchCodingRoadmap,
  fetchLearningLoop,
  updateMilestone,
} from '@/lib/v2/client';
import { V24_ASSETS } from '@/lib/v2/v24';
import { PitfallBadgeSvg } from '@/components/TactileIcons';
import { triggerParticleBurst } from '@/components/motion/MotionPrimitives';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import { useV2 } from '../context';
import { ClayIcon } from '../ClayIcon';
import { AssetIcon, HeroBanner } from '../V2Media';
import { Button, SectionLabel, Sheet, Tag, cx } from '../ui';
import { HistoryImportSheet } from './HistoryImportSheet';

const NOTE_TAG_LABELS: Record<CodingMicroNoteTag, string> = {
  blocker: '卡点',
  error: '报错',
  api: '接口',
  insight: '心得',
};

const GROUPS: ReadonlyArray<{ status: CodingMilestoneStatus; label: string; actionLabel: string; nextStatus: CodingMilestoneStatus }> = [
  { status: 'in_progress', label: '进行中', actionLabel: '完成', nextStatus: 'done' },
  { status: 'todo', label: '待办', actionLabel: '开始', nextStatus: 'in_progress' },
  { status: 'done', label: '已完成', actionLabel: '重开', nextStatus: 'todo' },
];

export function CodingSection() {
  const { data, navigate, refresh, setOutputPreset, toast } = useV2();
  const [milestones, setMilestones] = useState<CodingMilestone[]>([]);
  const [summary, setSummary] = useState<CodingMilestonesSummary | null>(null);
  const [notes, setNotes] = useState<CodingMicroNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editing, setEditing] = useState<CodingMilestone | 'new' | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const statusLock = useSubmitLock();

  const loadRoadmap = useCallback(async () => {
    setLoading(true);
    const res = await fetchCodingRoadmap();
    if (res.ok) {
      setMilestones(res.data.milestones);
      setSummary(res.data.summary);
      setError(null);
    } else if (res.status !== 401) {
      setError(res.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadRoadmap();
      void fetchLearningLoop()
        .then((res) => {
          if (res.ok && Array.isArray(res.data.coding_companion?.notes)) {
            setNotes([...res.data.coding_companion.notes].reverse().slice(0, 6));
          }
        })
        .catch(() => {
          // 静默忽略
        });
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadRoadmap]);

  const codingCards = useMemo(
    () => (data?.cards ?? []).filter((c) => c.source === 'coding').slice(0, 12),
    [data?.cards],
  );

  async function moveStatus(
    m: CodingMilestone,
    nextStatus: CodingMilestoneStatus,
    anchorEl?: HTMLElement | null,
  ) {
    if (busyId || !statusLock.tryLock()) return;
    setBusyId(m.id);
    try {
      const res = await updateMilestone({ id: m.id, status: nextStatus });
      if (!res.ok) {
        toast(`更新状态失败：${res.error}`, 'error');
        return;
      }
      if (nextStatus === 'done') {
        triggerParticleBurst(anchorEl ?? null, { count: 8, tone: 'mint' });
      }
      toast(
        nextStatus === 'done' ? '节点已完成' : nextStatus === 'in_progress' ? '已切到进行中' : '已重新打开',
        'success',
      );
      void loadRoadmap();
    } finally {
      setBusyId(null);
      statusLock.release();
    }
  }

  function askAiBreakdown(m: CodingMilestone) {
    setOutputPreset({
      text: `帮我拆解这个编程节点：「${m.title}」——${m.description ?? ''}\n我卡在哪：`,
      source: 'coding',
      ref: m.phase,
    });
    navigate('output');
  }

  if (loading && milestones.length === 0) {
    return (
      <div aria-hidden className="space-y-3">
        <div className="v2-skeleton h-10 w-56" />
        <div className="v2-skeleton h-16 w-full" />
        <div className="v2-skeleton h-16 w-full" />
      </div>
    );
  }

  const doneCount = summary?.done ?? 0;
  const totalCount = summary?.total ?? milestones.length;
  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  return (
    <div className="space-y-8">
      <HeroBanner src={V24_ASSETS.heroCoding} />

      <section aria-label="路线图进度" className="rounded-[22px] bg-v2-surface p-5 shadow-[var(--v2-shadow-card)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="v2-num flex items-center gap-2 text-[14px] text-v2-ink-2">
              <ClayIcon name="laptop" size={20} className="shrink-0" />
              <span>
                完成 <span className="font-semibold text-v2-ink">{doneCount}/{totalCount}</span>
                <span className="ml-2 text-v2-ink-3">{pct}%</span>
              </span>
            </p>
            <div className="mt-2.5 h-[4px] w-full max-w-[320px] overflow-hidden rounded-full bg-v2-well" aria-hidden>
              <div
                className={cx(
                  'v2-bar-elastic h-full rounded-full',
                  pct >= 100 ? 'bg-v2-forest' : 'bg-v2-terra',
                )}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="md"
              variant="secondary"
              icon={<AssetIcon src={V24_ASSETS.codeArchive} size={18} />}
              onClick={() => setImportOpen(true)}
            >
              导入历史
            </Button>
            <Button size="md" icon={<Plus className="h-4 w-4" />} onClick={() => setEditing('new')}>
              添加节点
            </Button>
          </div>
        </div>

        {error && (
          <div role="alert" className="mt-4 flex items-center justify-between rounded-[12px] bg-v2-warn-soft px-4 py-3 text-[14px] text-v2-warn">
            <span>路线图加载失败：{error}</span>
            <button type="button" onClick={() => void loadRoadmap()} className="font-semibold underline underline-offset-4">
              重试
            </button>
          </div>
        )}
      </section>

      {milestones.length === 0 && !error ? (
        <div className="pt-4">
          <h2 className="text-[18px] font-semibold text-v2-ink">路线图还是空的</h2>
          <p className="mt-2 text-[15px] text-v2-ink-2">列几个近期要啃下的技术节点，拆成能一步步划掉的清单。</p>
          <Button className="mt-5" icon={<Plus className="h-4 w-4" />} onClick={() => setEditing('new')}>
            添加第一个节点
          </Button>
        </div>
      ) : (
        <div className="space-y-7">
          {GROUPS.map((g) => {
            const items = milestones.filter((m) => m.status === g.status);
            if (items.length === 0) return null;
            return (
              <section key={g.status} aria-label={g.label}>
                <SectionLabel>
                  {g.label} · <span className="v2-num">{items.length}</span>
                </SectionLabel>
                <ul className="mt-2 divide-y divide-v2-line border-t border-v2-line">
                  {items.map((m) => (
                    <li key={m.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:gap-4">
                      <button
                        type="button"
                        onClick={() => setEditing(m)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <span className="block truncate text-[12px] text-v2-ink-3">{m.phase}</span>
                        <span className="block truncate text-[15px] font-semibold text-v2-ink">{m.title}</span>
                        {m.description && (
                          <span className="mt-0.5 block truncate text-[13px] text-v2-ink-2">{m.description}</span>
                        )}
                      </button>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <Button
                          size="md"
                          variant={g.status === 'in_progress' ? 'primary' : 'secondary'}
                          loading={busyId === m.id}
                          onClick={(e) => void moveStatus(m, g.nextStatus, e.currentTarget)}
                          className="px-4"
                        >
                          {g.actionLabel}
                        </Button>
                        <Button
                          size="md"
                          variant="ghost"
                          className="px-3.5 text-v2-accent-ink"
                          onClick={() => askAiBreakdown(m)}
                        >
                          让 AI 拆解
                        </Button>
                        <Button
                          size="md"
                          variant="ghost"
                          className="px-3.5"
                          onClick={() => setEditing(m)}
                        >
                          编辑
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      {/* 踩坑记录区（始终渲染，无数据时提供安静空态出口） */}
      <section aria-label="踩坑记录" className="border-t border-v2-line pt-7">
        <SectionLabel>
          <span className="inline-flex items-center gap-2">
            <AssetIcon src={V24_ASSETS.codeBug} size={26} />
            <span>踩坑记录</span>
          </span>
        </SectionLabel>
        {codingCards.length === 0 && notes.length === 0 ? (
          <p className="mt-3 text-[14px] text-v2-ink-3">还没有踩坑记录 · 遇到坑先写一条</p>
        ) : (
          <>
            {codingCards.length > 0 && (
              <ul className="mt-2 divide-y divide-v2-line border-t border-v2-line">
                {codingCards.map((c, idx) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => navigate('library', { cardId: c.id, section: 'cards' })}
                      className="flex w-full items-center gap-3 py-3.5 text-left"
                    >
                      {idx === 0 && (
                        <PitfallBadgeSvg tag={c.tags[0]} className="h-9 w-9" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="v2-serif-title truncate text-[15px] text-v2-ink">{c.title}</div>
                        <p className="v2-serif mt-0.5 truncate text-[13px] text-v2-ink-2">
                          {c.verdict?.gaps[0] || c.core}
                        </p>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {notes.length > 0 && (
              <div className="mt-5">
                <p className="text-[12px] font-semibold text-v2-ink-3">伴学微笔记</p>
                <ul className="mt-2 divide-y divide-v2-line border-t border-v2-line">
                  {notes.map((n, idx) => (
                    <li key={n.id} className="flex items-center gap-2.5 py-3">
                      <Tag tone={n.tag === 'error' || n.tag === 'blocker' ? 'warn' : 'neutral'}>
                        {NOTE_TAG_LABELS[n.tag]}
                      </Tag>
                      <p className="v2-serif min-w-0 flex-1 truncate text-[14px] text-v2-ink-2">{n.content}</p>
                      {codingCards.length === 0 && idx === 0 && (
                        <PitfallBadgeSvg tag={n.tag} className="h-9 w-9" />
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
        <div className="mt-4 flex items-center gap-2.5 border-t border-v2-line pt-3 text-[13px] text-v2-ink-3">
          <AssetIcon src={V24_ASSETS.pitfallShield} size={22} />
          <p className="min-w-0 flex-1">防御提示 · 先复现再修，把当时的幻觉写进卡片，下次先查它。</p>
        </div>
      </section>

      <MilestoneSheet
        target={editing}
        onClose={() => setEditing(null)}
        onChanged={(msg) => {
          toast(msg, 'success');
          void loadRoadmap();
        }}
        onError={(msg) => toast(msg, 'error')}
      />

      <HistoryImportSheet
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={() => {
          void loadRoadmap();
          void refresh();
        }}
      />
    </div>
  );
}

function MilestoneSheet({
  target,
  onClose,
  onChanged,
  onError,
}: {
  target: CodingMilestone | 'new' | null;
  onClose: () => void;
  onChanged: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  if (!target) return null;
  return (
    <MilestoneSheetInner
      key={target === 'new' ? 'new' : `${target.id}:${target.title}:${target.status}`}
      target={target}
      onClose={onClose}
      onChanged={onChanged}
      onError={onError}
    />
  );
}

function MilestoneSheetInner({
  target,
  onClose,
  onChanged,
  onError,
}: {
  target: CodingMilestone | 'new';
  onClose: () => void;
  onChanged: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const isNew = target === 'new';
  const existing = target !== 'new' ? target : null;

  const [phase, setPhase] = useState(existing?.phase ?? '');
  const [title, setTitle] = useState(existing?.title ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [keyTakeaway, setKeyTakeaway] = useState(existing?.key_takeaway ?? '');
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const submitLock = useSubmitLock();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!phase.trim() || !title.trim() || busy || !submitLock.tryLock()) return;
    setBusy('save');
    try {
      if (isNew) {
        const res = await createMilestone({
          phase: phase.trim(),
          title: title.trim(),
          description: description.trim() || null,
        });
        if (!res.ok) {
          onError(`添加失败：${res.error}`);
          return;
        }
        onClose();
        onChanged('节点已添加');
        return;
      }
      if (!existing) return;
      const res = await updateMilestone({
        id: existing.id,
        phase: phase.trim(),
        title: title.trim(),
        description: description.trim() || null,
        key_takeaway: keyTakeaway.trim() || null,
      });
      if (!res.ok) {
        onError(`保存失败：${res.error}`);
        return;
      }
      onClose();
      onChanged('节点已保存');
    } finally {
      setBusy(null);
      submitLock.release();
    }
  }

  async function remove() {
    if (!existing || busy || !submitLock.tryLock()) return;
    setBusy('delete');
    try {
      const res = await deleteMilestone(existing.id);
      if (!res.ok) {
        onError(`删除失败：${res.error}`);
        return;
      }
      onClose();
      onChanged('节点已删除');
    } finally {
      setBusy(null);
      submitLock.release();
    }
  }

  const inputCls =
    'mt-1.5 h-11 w-full rounded-[14px] border border-v2-line bg-v2-well px-3.5 text-v2-ink outline-none focus:border-v2-terra';

  return (
    <Sheet
      open
      onClose={onClose}
      title={isNew ? '添加节点' : '编辑节点'}
      footer={
        <div className="flex items-center gap-2">
          {!isNew &&
            (confirmDelete ? (
              <>
                <Button variant="danger" loading={busy === 'delete'} onClick={() => void remove()}>
                  确认删除
                </Button>
                <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                  算了
                </Button>
              </>
            ) : (
              <Button variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirmDelete(true)}>
                删除
              </Button>
            ))}
          <Button
            type="submit"
            form="v2-milestone-form"
            loading={busy === 'save'}
            disabled={!phase.trim() || !title.trim()}
            className="ml-auto min-w-[120px]"
          >
            保存
          </Button>
        </div>
      }
    >
      <form id="v2-milestone-form" onSubmit={(e) => void submit(e)} className="space-y-4 pt-1">
        <label className="block">
          <span className="text-[13px] font-semibold text-v2-ink-3">所属阶段 *</span>
          <input
            value={phase}
            onChange={(e) => setPhase(e.target.value)}
            placeholder="例如：第二阶段 · React 工程化"
            maxLength={80}
            required
            className={inputCls}
          />
        </label>
        <label className="block">
          <span className="text-[13px] font-semibold text-v2-ink-3">节点标题 *</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={160}
            required
            className={inputCls}
          />
        </label>
        <label className="block">
          <span className="text-[13px] font-semibold text-v2-ink-3">说明</span>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            maxLength={1000}
            className="mt-1.5 block w-full resize-none rounded-[14px] border border-v2-line bg-v2-well px-3.5 py-2.5 text-v2-ink outline-none focus:border-v2-terra"
          />
        </label>
        {!isNew && (
          <label className="block">
            <span className="text-[13px] font-semibold text-v2-ink-3">核心笔记</span>
            <textarea
              value={keyTakeaway}
              onChange={(e) => setKeyTakeaway(e.target.value)}
              rows={3}
              maxLength={4000}
              className="v2-serif mt-1.5 block w-full resize-none rounded-[14px] border border-v2-line bg-v2-well px-3.5 py-2.5 text-v2-ink outline-none focus:border-v2-terra"
            />
          </label>
        )}
      </form>
    </Sheet>
  );
}
