'use client';

import { useId, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookMarked,
  CalendarCheck2,
  Check,
  ChevronDown,
  ChevronUp,
  Circle,
  Clock3,
  Crown,
  ExternalLink,
  History,
  Loader2,
  Pencil,
  Play,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import type { CodingMilestone, CodingMilestoneStatus } from '@/types/compound';
import { useAppTheme } from '@/lib/theme';
import { isValidHttpUrl } from '@/lib/ui-meta';
import { formatMilestoneDate } from '@/lib/coding-utils';

interface RoadmapTimelineProps {
  milestones: CodingMilestone[];
  loading: boolean;
  warning?: string | null;
  busyMilestoneId: string | null;
  milestoneSourceUrls?: Record<string, string>;
  onSetMilestoneSourceUrl?: (milestoneId: string, url: string) => void;
  onLaunchMilestone?: (milestone: CodingMilestone, sourceUrl?: string) => void;
  onCycleStatus?: (
    milestone: CodingMilestone,
    isBackfill: boolean,
  ) => Promise<void>;
  onChangeStatus: (
    milestone: CodingMilestone,
    nextStatus: CodingMilestoneStatus,
    isBackfill: boolean,
  ) => Promise<void>;
  onUpdateMilestone: (
    id: string,
    patch: {
      phase: string;
      title: string;
      description: string | null;
      key_takeaway: string | null;
      notion_url: string | null;
      status: CodingMilestoneStatus;
      isBackfill: boolean;
    },
  ) => Promise<boolean>;
  onReorderMilestones: (
    pairs: Array<{ id: string; sort_order: number }>,
  ) => Promise<void>;
  onDeleteMilestone: (id: string) => Promise<void>;
  onOpenHistoryImport: () => void;
  onOpenCreateModal: () => void;
}

interface PhaseGroup {
  key: string;
  phase: string;
  items: Array<{ milestone: CodingMilestone; globalIndex: number }>;
  doneCount: number;
}

interface EditDraft {
  phase: string;
  title: string;
  description: string;
  key_takeaway: string;
  notion_url: string;
  source_url: string;
  status: CodingMilestoneStatus;
  isBackfill: boolean;
}

interface StagePoint {
  x: number;
  y: number;
}

const MAX_SVG_STAGES = 8;

function getStageLayout(count: number): {
  points: StagePoint[];
  height: number;
  isTwoRow: boolean;
} {
  if (count <= 1) {
    return { points: [{ x: 332, y: 58 }], height: 126, isTwoRow: false };
  }
  if (count === 2) {
    return {
      points: [
        { x: 186, y: 58 },
        { x: 478, y: 48 },
      ],
      height: 126,
      isTwoRow: false,
    };
  }
  if (count === 3) {
    return {
      points: [
        { x: 120, y: 58 },
        { x: 332, y: 46 },
        { x: 544, y: 56 },
      ],
      height: 126,
      isTwoRow: false,
    };
  }
  if (count === 4) {
    return {
      points: [
        { x: 84, y: 56 },
        { x: 248, y: 46 },
        { x: 416, y: 56 },
        { x: 580, y: 48 },
      ],
      height: 126,
      isTwoRow: false,
    };
  }

  const topRow: StagePoint[] = [
    { x: 82, y: 52 },
    { x: 240, y: 40 },
    { x: 398, y: 52 },
    { x: 556, y: 42 },
  ];

  if (count === 5) {
    return {
      points: [...topRow, { x: 486, y: 140 }],
      height: 204,
      isTwoRow: true,
    };
  }
  if (count === 6) {
    return {
      points: [...topRow, { x: 486, y: 140 }, { x: 214, y: 138 }],
      height: 204,
      isTwoRow: true,
    };
  }
  if (count === 7) {
    return {
      points: [
        ...topRow,
        { x: 486, y: 140 },
        { x: 306, y: 134 },
        { x: 126, y: 140 },
      ],
      height: 204,
      isTwoRow: true,
    };
  }
  return {
    points: [
      ...topRow,
      { x: 556, y: 140 },
      { x: 398, y: 134 },
      { x: 240, y: 142 },
      { x: 82, y: 136 },
    ],
    height: 204,
    isTwoRow: true,
  };
}

function buildSegmentPath(
  from: StagePoint,
  to: StagePoint,
  fromIndex: number,
  isTwoRow: boolean,
): string {
  if (isTwoRow && fromIndex === 3) {
    // Scenic U-turn bend on the right edge from top row into bottom row
    const bendX = 636;
    if (Math.abs(to.x - from.x) < 12) {
      return `M ${from.x} ${from.y} C ${bendX} ${from.y + 4}, ${bendX} ${to.y - 4}, ${to.x} ${to.y}`;
    }
    return `M ${from.x} ${from.y} C ${bendX} ${from.y + 4}, ${bendX} ${to.y}, 554 ${to.y} L ${to.x} ${to.y}`;
  }

  const dx = to.x - from.x;
  const c1x = Math.round(from.x + dx * 0.36);
  const c2x = Math.round(to.x - dx * 0.36);
  return `M ${from.x} ${from.y} C ${c1x} ${from.y}, ${c2x} ${to.y}, ${to.x} ${to.y}`;
}

function buildFullTrackPath(points: StagePoint[], isTwoRow: boolean): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const p = points[0];
    return `M ${Math.max(40, p.x - 120)} ${p.y} C ${p.x - 50} ${p.y - 10}, ${p.x + 50} ${p.y + 10}, ${Math.min(624, p.x + 120)} ${p.y}`;
  }

  const parts: string[] = [`M ${points[0].x} ${points[0].y}`];
  for (let i = 0; i < points.length - 1; i += 1) {
    const from = points[i];
    const to = points[i + 1];
    if (isTwoRow && i === 3) {
      const bendX = 636;
      if (Math.abs(to.x - from.x) < 12) {
        parts.push(`C ${bendX} ${from.y + 4}, ${bendX} ${to.y - 4}, ${to.x} ${to.y}`);
      } else {
        parts.push(`C ${bendX} ${from.y + 4}, ${bendX} ${to.y}, 554 ${to.y} L ${to.x} ${to.y}`);
      }
    } else {
      const dx = to.x - from.x;
      const c1x = Math.round(from.x + dx * 0.36);
      const c2x = Math.round(to.x - dx * 0.36);
      parts.push(`C ${c1x} ${from.y}, ${c2x} ${to.y}, ${to.x} ${to.y}`);
    }
  }
  return parts.join(' ');
}

function truncateStageLabel(raw: string): { text: string; width: number } {
  const clean = raw.trim();
  const maxUnits = 13.5;
  let units = 0;
  let out = '';

  for (const ch of clean) {
    const charUnits = ch.charCodeAt(0) > 127 ? 1.85 : 1;
    if (units + charUnits > maxUnits) {
      out = `${out.trimEnd()}…`;
      units += 1.2;
      break;
    }
    out += ch;
    units += charUnits;
  }

  const pillWidth = Math.min(138, Math.max(72, Math.round(units * 7.2 + 22)));
  return { text: out, width: pillWidth };
}

export function RoadmapTimeline({
  milestones,
  loading,
  warning,
  busyMilestoneId,
  milestoneSourceUrls = {},
  onSetMilestoneSourceUrl,
  onLaunchMilestone,
  onCycleStatus,
  onChangeStatus,
  onUpdateMilestone,
  onReorderMilestones,
  onDeleteMilestone,
  onOpenHistoryImport,
  onOpenCreateModal,
}: RoadmapTimelineProps) {
  const { isDark } = useAppTheme();
  const svgUid = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  // Dual-theme palette for Serpentine SVG Maps:
  // Light = Sage Warm Topographic Map; Dark = Preserved Midnight Star Map
  const mapTheme = isDark
    ? {
        bg: '#131621',
        gridDot: 'rgba(174,182,204,0.16)',
        contour1: 'rgba(77,166,255,0.08)',
        contour2: 'rgba(45,212,168,0.08)',
        roadOuter: '#0c0e17',
        roadInner: '#262c42',
        roadDash: 'rgba(174,182,204,0.22)',
        emptyRoad: '#22283d',
        emptyTrailStops: ['#2dd4a8', '#4da6ff', '#E07A5F'] as const,
        litTrailStops: ['#2dd4a8', '#35d9bd', '#4da6ff'] as const,
        litDash: 'rgba(255,255,255,0.34)',
        bossSegment: '#E07A5F',
        doneCoinTop: '#49ebb9',
        doneCoinBot: '#1eb88f',
        doneLip: '#12785d',
        doneStroke: 'rgba(216,255,244,0.68)',
        doneCheck: '#071d16',
        bossCoinTop: '#E88B72',
        bossCoinBot: '#C4573B',
        bossLip: '#7A2F1D',
        bossStroke: 'rgba(255,218,206,0.72)',
        bossHalo: '#E07A5F',
        bossOuterHalo: '#E6A94D',
        todoCoinTop: '#353c57',
        todoCoinBot: '#23283c',
        todoLip: '#121521',
        todoStroke: 'rgba(255,255,255,0.18)',
        todoNum: '#dce2f5',
        bossPillBg: '#ffb627',
        bossPillInk: '#16120a',
        flagStroke: '#ffb627',
        flagFill: 'rgba(255,182,39,0.28)',
        emptyStartLabel: '#82f0d0',
        emptyFlagLabel: '#ffd170',
        emptyGhostLip: '#111420',
        emptyGhostBg: '#23283c',
        emptyGhostStroke: 'rgba(255,255,255,0.22)',
        emptyGhostNum: '#aeb6cc',
        propFill: '#1f2538',
        propStroke: '#4da6ff',
        propDot: '#2dd4a8',
        propArrow: '#aeb6cc',
        capsuleBossBg: 'rgba(224,122,95,0.18)',
        capsuleBossStroke: 'rgba(224,122,95,0.48)',
        capsuleBossText: '#F5B5A3',
        capsuleDoneBg: 'rgba(45,212,168,0.13)',
        capsuleDoneStroke: 'rgba(45,212,168,0.3)',
        capsuleDoneText: '#b9f7e5',
        capsuleTodoBg: 'rgba(29,32,46,0.92)',
        capsuleTodoStroke: 'rgba(255,255,255,0.12)',
        capsuleTodoText: '#cbd3e8',
        glowDone: '#2dd4a8',
        glowBoss: '#E07A5F',
      }
    : {
        bg: '#F3F6F1',
        gridDot: 'rgba(29,62,66,0.12)',
        contour1: 'rgba(75,139,115,0.20)',
        contour2: 'rgba(201,142,46,0.18)',
        roadOuter: '#D8E3DC',
        roadInner: '#E7EFEA',
        roadDash: 'rgba(29,62,66,0.24)',
        emptyRoad: '#DCE6DF',
        emptyTrailStops: ['#4B8B73', '#8FA96B', '#E6A94D'] as const,
        litTrailStops: ['#4B8B73', '#7DA46B', '#E6A94D'] as const,
        litDash: 'rgba(255,255,255,0.58)',
        bossSegment: '#E07A5F',
        doneCoinTop: '#569B81',
        doneCoinBot: '#3E7F68',
        doneLip: '#275746',
        doneStroke: 'rgba(255,255,255,0.75)',
        doneCheck: '#FFFFFF',
        bossCoinTop: '#E88A71',
        bossCoinBot: '#C96045',
        bossLip: '#8F3C26',
        bossStroke: 'rgba(255,244,238,0.8)',
        bossHalo: '#E07A5F',
        bossOuterHalo: '#E6A94D',
        todoCoinTop: '#264F54',
        todoCoinBot: '#1D3E42',
        todoLip: '#11272A',
        todoStroke: 'rgba(255,255,255,0.34)',
        todoNum: '#FFFFFF',
        bossPillBg: '#E6A94D',
        bossPillInk: '#1C2A2B',
        flagStroke: '#C98E2E',
        flagFill: 'rgba(230,169,77,0.30)',
        emptyStartLabel: '#235A45',
        emptyFlagLabel: '#734B0B',
        emptyGhostLip: '#12282B',
        emptyGhostBg: '#1D3E42',
        emptyGhostStroke: 'rgba(255,255,255,0.45)',
        emptyGhostNum: '#FFFFFF',
        propFill: '#E6EFEA',
        propStroke: '#4B8B73',
        propDot: '#C98E2E',
        propArrow: '#475859',
        capsuleBossBg: '#FAEEE9',
        capsuleBossStroke: 'rgba(201,96,69,0.45)',
        capsuleBossText: '#983921',
        capsuleDoneBg: '#E8F3EC',
        capsuleDoneStroke: 'rgba(75,139,115,0.42)',
        capsuleDoneText: '#235A45',
        capsuleTodoBg: '#FFFFFF',
        capsuleTodoStroke: 'rgba(29,62,66,0.16)',
        capsuleTodoText: '#1C2A2B',
        glowDone: '#4B8B73',
        glowBoss: '#C96045',
      };

  const [backfillMode, setBackfillMode] = useState(false);
  const [listOpen, setListOpen] = useState(true);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<EditDraft | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const phaseGroups = useMemo<PhaseGroup[]>(() => {
    const groups: PhaseGroup[] = [];
    milestones.forEach((milestone, globalIndex) => {
      const phaseName = milestone.phase?.trim() || '实战进阶';
      const lastGroup = groups[groups.length - 1];
      if (lastGroup && lastGroup.phase === phaseName) {
        lastGroup.items.push({ milestone, globalIndex });
        if (milestone.status === 'done') lastGroup.doneCount += 1;
      } else {
        groups.push({
          key: `${phaseName}-${globalIndex}`,
          phase: phaseName,
          items: [{ milestone, globalIndex }],
          doneCount: milestone.status === 'done' ? 1 : 0,
        });
      }
    });
    return groups;
  }, [milestones]);

  // Identify Boss stage (active in_progress first, else first todo)
  const bossGlobalIndex = useMemo(() => {
    const inProgIdx = milestones.findIndex((m) => m.status === 'in_progress');
    if (inProgIdx !== -1) return inProgIdx;
    return milestones.findIndex((m) => m.status === 'todo');
  }, [milestones]);

  const bossMilestone = bossGlobalIndex >= 0 ? milestones[bossGlobalIndex] : null;
  const doneCount = useMemo(
    () => milestones.filter((m) => m.status === 'done').length,
    [milestones],
  );

  // Window up to 8 milestones for the serpentine quest map, centered around active Boss when > 8
  const svgWindow = useMemo(() => {
    if (milestones.length <= MAX_SVG_STAGES) {
      return {
        startIndex: 0,
        items: milestones.map((m, i) => ({ milestone: m, globalIndex: i })),
      };
    }

    const focusIdx = bossGlobalIndex >= 0 ? bossGlobalIndex : milestones.length - 1;
    const maxStart = milestones.length - MAX_SVG_STAGES;
    const startIndex = Math.max(0, Math.min(maxStart, focusIdx - 4));
    return {
      startIndex,
      items: milestones
        .slice(startIndex, startIndex + MAX_SVG_STAGES)
        .map((m, offset) => ({ milestone: m, globalIndex: startIndex + offset })),
    };
  }, [bossGlobalIndex, milestones]);

  const svgLayout = useMemo(
    () => getStageLayout(svgWindow.items.length),
    [svgWindow.items.length],
  );

  const fullTrackD = useMemo(
    () => buildFullTrackPath(svgLayout.points, svgLayout.isTwoRow),
    [svgLayout],
  );

  async function handleMedallionCycle(milestone: CodingMilestone) {
    if (busyMilestoneId === milestone.id) return;
    if (onCycleStatus) {
      await onCycleStatus(milestone, backfillMode);
      return;
    }
    const nextStatus: CodingMilestoneStatus =
      milestone.status === 'done'
        ? 'todo'
        : milestone.status === 'in_progress'
          ? 'done'
          : backfillMode
            ? 'done'
            : 'in_progress';
    await onChangeStatus(
      milestone,
      nextStatus,
      nextStatus === 'done' && backfillMode,
    );
  }

  function toggleExpand(id: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        if (editingId === id) {
          setEditingId(null);
          setEditDraft(null);
          setEditError(null);
        }
      } else {
        next.add(id);
      }
      return next;
    });
    setConfirmDeleteId(null);
  }

  function startEditing(milestone: CodingMilestone) {
    setExpandedIds((prev) => new Set(prev).add(milestone.id));
    setEditingId(milestone.id);
    setEditError(null);
    setConfirmDeleteId(null);
    setEditDraft({
      phase: milestone.phase,
      title: milestone.title,
      description: milestone.description ?? '',
      key_takeaway: milestone.key_takeaway ?? '',
      notion_url: milestone.notion_url ?? '',
      source_url: milestoneSourceUrls[milestone.id] ?? '',
      status: milestone.status,
      isBackfill: backfillMode,
    });
  }

  function cancelEditing() {
    setEditingId(null);
    setEditDraft(null);
    setEditError(null);
  }

  async function handleSaveEdit(e: FormEvent<HTMLFormElement>, milestoneId: string) {
    e.preventDefault();
    if (!editDraft || savingEdit) return;

    const cleanPhase = editDraft.phase.trim();
    const cleanTitle = editDraft.title.trim();
    const cleanNotion = editDraft.notion_url.trim();

    if (!cleanPhase || !cleanTitle) {
      setEditError('所属阶段与节点标题不能为空');
      return;
    }
    if (cleanNotion && !isValidHttpUrl(cleanNotion)) {
      setEditError('Notion 链接必须以 http:// 或 https:// 开头');
      return;
    }
    const cleanSource = editDraft.source_url.trim();
    if (cleanSource && !isValidHttpUrl(cleanSource)) {
      setEditError('学习来源链接必须以 http:// 或 https:// 开头');
      return;
    }

    setSavingEdit(true);
    setEditError(null);
    try {
      const ok = await onUpdateMilestone(milestoneId, {
        phase: cleanPhase,
        title: cleanTitle,
        description: editDraft.description.trim() || null,
        key_takeaway: editDraft.key_takeaway.trim() || null,
        notion_url: cleanNotion || null,
        status: editDraft.status,
        isBackfill: editDraft.isBackfill,
      });
      if (ok) {
        onSetMilestoneSourceUrl?.(milestoneId, cleanSource);
        setEditingId(null);
        setEditDraft(null);
      }
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleMove(globalIndex: number, direction: -1 | 1) {
    const targetIndex = globalIndex + direction;
    if (targetIndex < 0 || targetIndex >= milestones.length) return;
    const current = milestones[globalIndex];
    const neighbor = milestones[targetIndex];
    if (!current || !neighbor) return;

    const currentOrder =
      current.sort_order === neighbor.sort_order ? globalIndex + 1 : current.sort_order;
    const neighborOrder =
      current.sort_order === neighbor.sort_order ? targetIndex + 1 : neighbor.sort_order;

    await onReorderMilestones([
      { id: current.id, sort_order: neighborOrder },
      { id: neighbor.id, sort_order: currentOrder },
    ]);
  }

  return (
    <section className="min-w-0 space-y-4">
      {/* DB Migration / Config Warning */}
      {warning && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-accent/28 bg-amber-accent/[0.08] px-3.5 py-2.5 text-xs text-amber-ink">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-ink" />
          <span className="leading-relaxed">{warning}</span>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && milestones.length === 0 ? (
        <div className="tactile-card rounded-2xl p-4 sm:p-5">
          <div className="h-5 w-36 animate-pulse rounded-md bg-[var(--surface-tint-soft)]" />
          <div className="mt-3 h-40 animate-pulse rounded-xl bg-well" />
        </div>
      ) : milestones.length === 0 ? (
        /* Inviting Serpentine Dotted Preview Empty State */
        <div className="tactile-card rounded-2xl p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-[15px] font-extrabold tracking-tight text-ink">
                工程闯关路线图
              </h2>
              <p className="mt-0.5 text-xs text-ink-2">
                添加首个编程课题或批量导入旧课程，点亮你的专属通关轨迹
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-mint-accent/30 bg-mint-accent/12 px-2.5 py-1 text-[11px] font-bold text-mint-ink">
              首次通关 +40 XP
            </span>
          </div>

          {/* Preview Serpentine Dotted SVG Trail */}
          <div className="tactile-well mt-3.5 overflow-hidden rounded-xl">
            <svg
              viewBox="0 0 664 134"
              className="block h-auto w-full"
              role="img"
              aria-label="编程闯关路线图空状态预览路径"
            >
              <defs>
                <pattern
                  id={`emptyGrid-${svgUid}`}
                  width="22"
                  height="22"
                  patternUnits="userSpaceOnUse"
                >
                  <circle cx="11" cy="11" r="1" fill={mapTheme.gridDot} />
                </pattern>
                <linearGradient
                  id={`emptyTrail-${svgUid}`}
                  x1="76"
                  y1="68"
                  x2="588"
                  y2="68"
                  gradientUnits="userSpaceOnUse"
                >
                  <stop stopColor={mapTheme.emptyTrailStops[0]} stopOpacity="0.92" />
                  <stop offset="0.52" stopColor={mapTheme.emptyTrailStops[1]} stopOpacity="0.88" />
                  <stop offset="1" stopColor={mapTheme.emptyTrailStops[2]} stopOpacity="0.95" />
                </linearGradient>
              </defs>

              <rect width="664" height="134" fill={mapTheme.bg} />
              <rect width="664" height="134" fill={`url(#emptyGrid-${svgUid})`} />
              <path
                d="M-10 104 C120 72, 230 124, 360 92 C480 62, 560 112, 676 80"
                fill="none"
                stroke={mapTheme.contour1}
                strokeWidth="1.2"
              />
              <path
                d="M-10 34 C140 58, 280 14, 420 42 C530 64, 600 26, 676 38"
                fill="none"
                stroke={mapTheme.contour2}
                strokeWidth="1.2"
              />

              {/* Dotted serpentine trail */}
              <path
                d="M 86 72 C 160 72, 198 44, 276 48 C 354 52, 396 86, 474 82 C 524 79, 550 56, 586 58"
                fill="none"
                stroke={mapTheme.emptyRoad}
                strokeWidth="9"
                strokeLinecap="round"
              />
              <path
                d="M 86 72 C 160 72, 198 44, 276 48 C 354 52, 396 86, 474 82 C 524 79, 550 56, 586 58"
                fill="none"
                stroke={`url(#emptyTrail-${svgUid})`}
                strokeWidth="2.6"
                strokeDasharray="6 8"
                strokeLinecap="round"
              />

              {/* Start Beacon */}
              <g>
                <circle
                  cx="86"
                  cy="72"
                  r="17"
                  fill="none"
                  stroke={mapTheme.doneCoinTop}
                  strokeWidth="1.8"
                  className="animate-boss-pulse"
                />
                <circle cx="86" cy="75" r="14" fill={mapTheme.doneLip} />
                <circle
                  cx="86"
                  cy="72"
                  r="14"
                  fill={mapTheme.doneCoinBot}
                  stroke={mapTheme.doneStroke}
                  strokeWidth="1.4"
                />
                <path
                  d="M 80.5 72.5 L 84.5 76.2 L 92 68.5"
                  fill="none"
                  stroke={mapTheme.doneCheck}
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <text
                  x="86"
                  y="104"
                  textAnchor="middle"
                  fill={mapTheme.emptyStartLabel}
                  fontSize="10.5"
                  fontWeight="700"
                >
                  起点 · Stage 1
                </text>
              </g>

              {/* Middle node */}
              <g>
                <circle cx="276" cy="51" r="13" fill={mapTheme.emptyGhostLip} />
                <circle
                  cx="276"
                  cy="48"
                  r="13"
                  fill={mapTheme.emptyGhostBg}
                  stroke={mapTheme.emptyGhostStroke}
                  strokeWidth="1.3"
                  strokeDasharray={isDark ? '3 3' : undefined}
                />
                <text
                  x="276"
                  y="52"
                  textAnchor="middle"
                  fill={mapTheme.emptyGhostNum}
                  fontSize="11"
                  fontWeight="800"
                >
                  2
                </text>
              </g>

              {/* Warm Terracotta Target Boss Beacon */}
              <g>
                <circle
                  cx="474"
                  cy="82"
                  r="19"
                  fill="none"
                  stroke={mapTheme.bossHalo}
                  strokeWidth="1.8"
                  className="animate-boss-pulse"
                />
                <circle cx="474" cy="85" r="15" fill={mapTheme.bossLip} />
                <circle
                  cx="474"
                  cy="82"
                  r="15"
                  fill={mapTheme.bossCoinBot}
                  stroke={mapTheme.bossStroke}
                  strokeWidth="1.4"
                />
                <text
                  x="474"
                  y="86.5"
                  textAnchor="middle"
                  fill="#ffffff"
                  fontSize="12"
                  fontWeight="800"
                >
                  3
                </text>
                <rect x="454" y="51" width="40" height="14" rx="7" fill={mapTheme.bossPillBg} />
                <text
                  x="474"
                  y="61"
                  textAnchor="middle"
                  fill={mapTheme.bossPillInk}
                  fontSize="9"
                  fontWeight="800"
                >
                  BOSS
                </text>
              </g>

              {/* Summit Flag */}
              <g>
                <path
                  d="M 586 68 V 36 M 586 36 L 608 44 L 586 52"
                  stroke={mapTheme.flagStroke}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill={mapTheme.flagFill}
                />
                <ellipse
                  cx="586"
                  cy="70"
                  rx="11"
                  ry="3"
                  fill={mapTheme.flagFill}
                />
                <text
                  x="586"
                  y="92"
                  textAnchor="middle"
                  fill={mapTheme.emptyFlagLabel}
                  fontSize="10"
                  fontWeight="700"
                >
                  通关交付
                </text>
              </g>
            </svg>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenCreateModal}
              className="btn-secondary inline-flex min-h-[40px] items-center justify-center gap-1.5 px-3.5 text-xs sm:min-h-0 sm:h-9"
            >
              <Plus className="h-3.5 w-3.5 text-amber-ink" />
              <span>新增第一条课题</span>
            </button>
            <button
              type="button"
              onClick={onOpenHistoryImport}
              className="btn-secondary inline-flex min-h-[40px] items-center justify-center gap-1.5 px-3.5 text-xs sm:min-h-0 sm:h-9"
            >
              <History className="h-3.5 w-3.5 text-sky-ink" />
              <span>导入历史课程</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* ============================================================== */}
          {/* BESPOKE SERPENTINE RPG QUEST PATH SVG CARD                     */}
          {/* ============================================================== */}
          <div className="tactile-card rounded-2xl p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-baseline gap-2.5">
                <h2 className="text-[15px] font-extrabold tracking-tight text-ink">
                  工程闯关路线图
                </h2>
                <span className="text-xs text-ink-2">
                  点击关卡徽章切换进度，首次通关 +40 XP
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {bossMilestone ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-coral-accent/35 bg-coral-accent/14 px-2.5 py-1 text-[11.5px] font-bold tabular-nums text-coral-ink">
                    <Crown className="h-3.5 w-3.5 shrink-0 text-amber-ink" />
                    <span className="max-w-[180px] truncate sm:max-w-[240px]">
                      当前 Boss · Stage {bossGlobalIndex + 1}
                    </span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-mint-accent/35 bg-mint-accent/14 px-2.5 py-1 text-[11.5px] font-bold tabular-nums text-mint-ink">
                    <Crown className="h-3.5 w-3.5 shrink-0 text-mint-ink" />
                    <span>
                      {doneCount}/{milestones.length} 全关卡已通关
                    </span>
                  </span>
                )}
              </div>
            </div>

            {/* Scenic Dark-Grid Serpentine Trail Viewport */}
            <div className="tactile-well relative overflow-hidden rounded-xl">
              <svg
                viewBox={`0 0 664 ${svgLayout.height}`}
                className="block h-auto w-full select-none"
                role="img"
                aria-label={`硬核编程闯关路线图，共 ${milestones.length} 关，已通关 ${doneCount} 关`}
              >
                <defs>
                  <pattern
                    id={`questGrid-${svgUid}`}
                    width="22"
                    height="22"
                    patternUnits="userSpaceOnUse"
                  >
                    <circle cx="11" cy="11" r="1" fill={mapTheme.gridDot} />
                  </pattern>

                  <linearGradient
                    id={`mintTrail-${svgUid}`}
                    x1="68"
                    y1="36"
                    x2="580"
                    y2="136"
                    gradientUnits="userSpaceOnUse"
                  >
                    <stop stopColor={mapTheme.litTrailStops[0]} />
                    <stop offset="0.55" stopColor={mapTheme.litTrailStops[1]} />
                    <stop offset="1" stopColor={mapTheme.litTrailStops[2]} />
                  </linearGradient>

                  <linearGradient id={`mintCoin-${svgUid}`} x1="0" y1="0" x2="0" y2="1">
                    <stop stopColor={mapTheme.doneCoinTop} />
                    <stop offset="1" stopColor={mapTheme.doneCoinBot} />
                  </linearGradient>

                  <linearGradient id={`coralCoin-${svgUid}`} x1="0" y1="0" x2="0" y2="1">
                    <stop stopColor={mapTheme.bossCoinTop} />
                    <stop offset="1" stopColor={mapTheme.bossCoinBot} />
                  </linearGradient>

                  <linearGradient id={`lockedCoin-${svgUid}`} x1="0" y1="0" x2="0" y2="1">
                    <stop stopColor={mapTheme.todoCoinTop} />
                    <stop offset="1" stopColor={mapTheme.todoCoinBot} />
                  </linearGradient>

                  <filter
                    id={`mintGlow-${svgUid}`}
                    x="-40%"
                    y="-40%"
                    width="180%"
                    height="180%"
                  >
                    <feDropShadow
                      dx="0"
                      dy="3"
                      stdDeviation="4"
                      floodColor={mapTheme.glowDone}
                      floodOpacity={isDark ? '0.34' : '0.24'}
                    />
                  </filter>

                  <filter
                    id={`coralGlow-${svgUid}`}
                    x="-45%"
                    y="-45%"
                    width="190%"
                    height="190%"
                  >
                    <feDropShadow
                      dx="0"
                      dy="3"
                      stdDeviation="5"
                      floodColor={mapTheme.glowBoss}
                      floodOpacity={isDark ? '0.44' : '0.3'}
                    />
                  </filter>
                </defs>

                {/* Terrain backdrop + dot grid + subtle contour lines */}
                <rect width="664" height={svgLayout.height} fill={mapTheme.bg} />
                <rect
                  width="664"
                  height={svgLayout.height}
                  fill={`url(#questGrid-${svgUid})`}
                />
                <path
                  d={`M-10 ${svgLayout.height - 38} C110 ${svgLayout.height - 76}, 210 ${svgLayout.height - 10}, 340 ${svgLayout.height - 50} C470 ${svgLayout.height - 92}, 560 ${svgLayout.height - 24}, 676 ${svgLayout.height - 62}`}
                  fill="none"
                  stroke={mapTheme.contour1}
                  strokeWidth="1.2"
                />
                <path
                  d="M-10 26 C130 62, 260 6, 410 38 C530 64, 600 18, 676 34"
                  fill="none"
                  stroke={mapTheme.contour2}
                  strokeWidth="1.2"
                />

                {/* Miniature Scenic Props */}
                <g opacity="0.72" aria-hidden="true">
                  <rect
                    x="18"
                    y="38"
                    width="15"
                    height="15"
                    rx="4.5"
                    fill={mapTheme.propFill}
                    stroke={mapTheme.propStroke}
                    strokeWidth="1.2"
                  />
                  <circle cx="25.5" cy="45.5" r="2.4" fill={mapTheme.propDot} />
                  {svgLayout.isTwoRow && (
                    <>
                      <path
                        d="M36 146V120M36 120L52 126L36 132"
                        stroke={mapTheme.flagStroke}
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        fill={mapTheme.flagFill}
                      />
                      <ellipse
                        cx="36"
                        cy="148"
                        rx="8.5"
                        ry="2.6"
                        fill={mapTheme.flagFill}
                      />
                      <path
                        d="M624 82L630 88L624 94"
                        stroke={mapTheme.propArrow}
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </>
                  )}
                </g>

                {/* Base 3-Layer Serpentine Roadbed Groove */}
                {fullTrackD && (
                  <>
                    <path
                      d={fullTrackD}
                      fill="none"
                      stroke={mapTheme.roadOuter}
                      strokeWidth="15"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d={fullTrackD}
                      fill="none"
                      stroke={mapTheme.roadInner}
                      strokeWidth="8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d={fullTrackD}
                      fill="none"
                      stroke={mapTheme.roadDash}
                      strokeWidth="1.5"
                      strokeDasharray="4 8"
                      strokeLinecap="round"
                    />
                  </>
                )}

                {/* Dynamic Lit Connecting Segments */}
                <g>
                  {svgWindow.items.slice(0, -1).map((fromEntry, idx) => {
                    const toEntry = svgWindow.items[idx + 1];
                    const fromPt = svgLayout.points[idx];
                    const toPt = svgLayout.points[idx + 1];
                    if (!toEntry || !fromPt || !toPt) return null;

                    const d = buildSegmentPath(fromPt, toPt, idx, svgLayout.isTwoRow);
                    const bothDone =
                      fromEntry.milestone.status === 'done' &&
                      toEntry.milestone.status === 'done';
                    const leadsToBoss =
                      fromEntry.milestone.status === 'done' &&
                      toEntry.globalIndex === bossGlobalIndex;

                    if (bothDone) {
                      return (
                        <g key={`seg-${fromEntry.milestone.id}`}>
                          <path
                            d={d}
                            fill="none"
                            stroke={`url(#mintTrail-${svgUid})`}
                            strokeWidth="8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          <path
                            d={d}
                            fill="none"
                            stroke={mapTheme.litDash}
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeDasharray="2 10"
                          />
                        </g>
                      );
                    }

                    if (leadsToBoss) {
                      return (
                        <path
                          key={`seg-${fromEntry.milestone.id}`}
                          d={d}
                          fill="none"
                          stroke={mapTheme.bossSegment}
                          strokeWidth="5.5"
                          strokeLinecap="round"
                          strokeDasharray="7 8"
                          opacity="0.88"
                        />
                      );
                    }

                    return null;
                  })}
                </g>

                {/* Interactive Sculpted 3D Stage Medallions */}
                <g>
                  {svgWindow.items.map(({ milestone, globalIndex }, idx) => {
                    const pt = svgLayout.points[idx];
                    if (!pt) return null;

                    const isDone = milestone.status === 'done';
                    const isInProgress = milestone.status === 'in_progress';
                    const isBoss =
                      isInProgress ||
                      (!isDone && globalIndex === bossGlobalIndex);
                    const isBusy = busyMilestoneId === milestone.id;
                    const r = isBoss ? 19.5 : 17;
                    const label = truncateStageLabel(milestone.title);
                    const labelY = pt.y + (isBoss ? 36 : 33);

                    const nextActionHint = isDone
                      ? '已通关，点击重置为未开始'
                      : isInProgress
                        ? '进行中，点击标记通关 +40 XP'
                        : backfillMode
                          ? '未开始，点击历史补勾通关 +40 XP'
                          : '未开始，点击设为进行中';

                    const lipFill = isDone
                      ? mapTheme.doneLip
                      : isBoss
                        ? mapTheme.bossLip
                        : mapTheme.todoLip;
                    const faceFill = isDone
                      ? `url(#mintCoin-${svgUid})`
                      : isBoss
                        ? `url(#coralCoin-${svgUid})`
                        : `url(#lockedCoin-${svgUid})`;
                    const faceStroke = isDone
                      ? mapTheme.doneStroke
                      : isBoss
                        ? mapTheme.bossStroke
                        : mapTheme.todoStroke;

                    return (
                      <g
                        key={milestone.id}
                        role="button"
                        tabIndex={0}
                        aria-label={`Stage ${globalIndex + 1} ${milestone.title}：${nextActionHint}`}
                        aria-disabled={isBusy}
                        onClick={() => void handleMedallionCycle(milestone)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            void handleMedallionCycle(milestone);
                          }
                        }}
                        className={`group cursor-pointer outline-none transition-opacity ${
                          isBusy ? 'opacity-60' : 'opacity-100'
                        }`}
                      >
                        <title>{`#${globalIndex + 1} ${milestone.title}（${nextActionHint}）`}</title>

                        {/* Boss Pulsing Halos */}
                        {isBoss && (
                          <>
                            <circle
                              cx={pt.x}
                              cy={pt.y}
                              r={r + 3}
                              fill="none"
                              stroke={mapTheme.bossHalo}
                              strokeWidth="2.4"
                              className="animate-boss-pulse"
                            />
                            <circle
                              cx={pt.x}
                              cy={pt.y}
                              r={r + 7}
                              fill="none"
                              stroke={mapTheme.bossOuterHalo}
                              strokeWidth="1.4"
                              opacity="0.48"
                              className="animate-boss-pulse"
                            />
                          </>
                        )}

                        {/* Physical 3D Rim Lip */}
                        <circle cx={pt.x} cy={pt.y + 4} r={r} fill={lipFill} />

                        {/* Main Medallion Face */}
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={r}
                          fill={faceFill}
                          stroke={faceStroke}
                          strokeWidth="1.5"
                          filter={
                            isDone
                              ? `url(#mintGlow-${svgUid})`
                              : isBoss
                                ? `url(#coralGlow-${svgUid})`
                                : undefined
                          }
                        />

                        {/* Specular Top Highlight Crescent */}
                        <path
                          d={`M ${pt.x - r * 0.52} ${pt.y - r * 0.56} A ${r * 0.78} ${r * 0.78} 0 0 1 ${pt.x + r * 0.52} ${pt.y - r * 0.56}`}
                          fill="none"
                          stroke="rgba(255,255,255,0.42)"
                          strokeWidth="2"
                          strokeLinecap="round"
                        />

                        {/* Center Glyph (Checkmark or Stage Number) */}
                        {isDone ? (
                          <path
                            d={`M ${pt.x - 6.5} ${pt.y + 0.5} L ${pt.x - 1.8} ${pt.y + 5.2} L ${pt.x + 7.2} ${pt.y - 4.6}`}
                            fill="none"
                            stroke={mapTheme.doneCheck}
                            strokeWidth="2.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        ) : (
                          <text
                            x={pt.x}
                            y={pt.y + 5}
                            textAnchor="middle"
                            fill={isBoss ? '#ffffff' : mapTheme.todoNum}
                            fontSize={isBoss ? '14' : '13'}
                            fontWeight="800"
                          >
                            {globalIndex + 1}
                          </text>
                        )}

                        {/* Crown / BOSS Pill Tag Above Active Boss */}
                        {isBoss && (
                          <g>
                            <rect
                              x={pt.x - 22}
                              y={pt.y - 36}
                              width="44"
                              height="15"
                              rx="7.5"
                              fill={mapTheme.bossPillBg}
                            />
                            <text
                              x={pt.x}
                              y={pt.y - 25.3}
                              textAnchor="middle"
                              fill={mapTheme.bossPillInk}
                              fontSize="9.5"
                              fontWeight="800"
                            >
                              {isInProgress ? '攻克中' : 'BOSS'}
                            </text>
                          </g>
                        )}

                        {/* Stage Title Capsule Below Medallion */}
                        <rect
                          x={pt.x - label.width / 2}
                          y={labelY - 11.5}
                          width={label.width}
                          height="18"
                          rx="9"
                          fill={
                            isBoss
                              ? mapTheme.capsuleBossBg
                              : isDone
                                ? mapTheme.capsuleDoneBg
                                : mapTheme.capsuleTodoBg
                          }
                          stroke={
                            isBoss
                              ? mapTheme.capsuleBossStroke
                              : isDone
                                ? mapTheme.capsuleDoneStroke
                                : mapTheme.capsuleTodoStroke
                          }
                          strokeWidth="1"
                        />
                        <text
                          x={pt.x}
                          y={labelY + 1}
                          textAnchor="middle"
                          fill={
                            isBoss
                              ? mapTheme.capsuleBossText
                              : isDone
                                ? mapTheme.capsuleDoneText
                                : mapTheme.capsuleTodoText
                          }
                          fontSize="10.5"
                          fontWeight="700"
                        >
                          {label.text}
                        </text>
                      </g>
                    );
                  })}
                </g>
              </svg>
            </div>

            {milestones.length > MAX_SVG_STAGES && (
              <p className="mt-2.5 text-[11px] tabular-nums text-ink-muted">
                当前地图展示第 {svgWindow.startIndex + 1}–
                {svgWindow.startIndex + svgWindow.items.length} 关窗口（共{' '}
                {milestones.length} 关，下方关卡明细可管理全部阶段）
              </p>
            )}
          </div>

          {/* ============================================================== */}
          {/* INTERACTIVE STAGE LIST CONTROLS + PHASE GROUPS                 */}
          {/* ============================================================== */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => setListOpen((prev) => !prev)}
              className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-8"
            >
              {listOpen ? (
                <ChevronUp className="h-3.5 w-3.5 text-ink-2" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-ink-2" />
              )}
              <span>
                {listOpen ? '收起关卡明细' : '展开全部关卡明细'}（
                <span className="tabular-nums">{milestones.length}</span>）
              </span>
            </button>

            <button
              type="button"
              onClick={() => setBackfillMode((prev) => !prev)}
              aria-pressed={backfillMode}
              className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-[11px] px-3 text-xs font-bold transition sm:min-h-0 sm:h-8 ${
                backfillMode
                  ? 'btn-mango'
                  : 'btn-secondary text-ink-2'
              }`}
              title="开启后点击「标记通关」或关卡徽章将按历史已学补勾入账（+40 XP，不叠加今日专注时长）"
            >
              <History className="h-3.5 w-3.5" />
              <span>历史补勾模式</span>
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                  backfillMode
                    ? 'bg-black/15 text-[var(--ink-dark)]'
                    : 'bg-[var(--surface-tint-badge)] text-ink-2'
                }`}
              >
                {backfillMode ? 'ON' : 'OFF'}
              </span>
            </button>
          </div>

          {backfillMode && (
            <div className="rounded-xl border border-amber-accent/32 bg-amber-accent/[0.1] px-3.5 py-2.5 text-xs text-amber-ink">
              已开启历史补勾模式：点击地图徽章或课题右侧「标记通关」将直接计为历史已学（+40 XP，不叠加今日专注时长）。
            </div>
          )}

          {listOpen && (
            <div className="space-y-5">
              {phaseGroups.map((group) => {
                const phasePct =
                  group.items.length > 0
                    ? Math.round((group.doneCount / group.items.length) * 100)
                    : 0;
                const phaseDone = group.doneCount === group.items.length;

                return (
                  <div key={group.key} className="min-w-0">
                    {/* Phase Header */}
                    <div className="mb-2.5 flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                            phaseDone
                              ? 'border-mint-accent/35 bg-mint-accent/14 text-mint-ink'
                              : 'border-hairline bg-surface-raised text-ink'
                          }`}
                        >
                          {group.phase}
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                          {group.doneCount}/{group.items.length} 已通关
                        </span>
                      </div>
                      <div className="tactile-well hidden h-2 w-28 overflow-hidden rounded-full sm:block">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            phaseDone
                              ? 'bg-gradient-to-r from-[var(--mint-deep)] to-mint-accent'
                              : 'progress-fill'
                          }`}
                          style={{ width: `${phasePct}%` }}
                        />
                      </div>
                    </div>

                    {/* Stage Cards */}
                    <div className="space-y-2.5">
                      {group.items.map(({ milestone, globalIndex }) => {
                        const isDone = milestone.status === 'done';
                        const isInProgress = milestone.status === 'in_progress';
                        const isExpanded = expandedIds.has(milestone.id);
                        const isEditing =
                          editingId === milestone.id && editDraft !== null;
                        const isBusy = busyMilestoneId === milestone.id;
                        const completedDateText = formatMilestoneDate(
                          milestone.completed_at,
                        );

                        return (
                          <div
                            key={milestone.id}
                            className={`tactile-card min-w-0 overflow-hidden rounded-2xl transition-colors ${
                              isInProgress
                                ? 'border-coral-accent/42 bg-surface-raised'
                                : isDone
                                  ? 'border-mint-accent/22'
                                  : 'hover:border-hairline-strong'
                            }`}
                          >
                            {/* Summary Row + Right-Side Explicit Status Actions */}
                            <div
                              role="button"
                              tabIndex={0}
                              onClick={() => toggleExpand(milestone.id)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  toggleExpand(milestone.id);
                                }
                              }}
                              className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                            >
                              <div className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
                                {/* Status Medallion Dot */}
                                <span
                                  aria-hidden="true"
                                  className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[11px] font-extrabold tabular-nums ${
                                    isDone
                                      ? 'border-mint-accent/45 bg-mint-accent/18 text-mint-ink'
                                      : isInProgress
                                        ? 'border-coral-accent/50 bg-coral-accent/18 text-coral-ink'
                                        : 'border-hairline-strong bg-well text-ink-2'
                                  }`}
                                >
                                  {isBusy ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : isDone ? (
                                    <Check className="h-3.5 w-3.5 stroke-[2.8]" />
                                  ) : (
                                    globalIndex + 1
                                  )}
                                </span>

                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-mono text-[11px] font-semibold tabular-nums text-ink-muted">
                                      Stage {String(globalIndex + 1).padStart(2, '0')}
                                    </span>

                                    {isDone ? (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-mint-accent/14 px-2 py-0.5 text-[10.5px] font-bold text-mint-ink">
                                        <CalendarCheck2 className="h-3 w-3" />
                                        <span>
                                          已通关
                                          {completedDateText
                                            ? ` · ${completedDateText}`
                                            : ''}
                                        </span>
                                      </span>
                                    ) : isInProgress ? (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-coral-accent/16 px-2 py-0.5 text-[10.5px] font-bold text-coral-ink">
                                        <Clock3 className="h-3 w-3" />
                                        <span>攻克中</span>
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-muted">
                                        <Circle className="h-2.5 w-2.5" />
                                        <span>待解锁</span>
                                      </span>
                                    )}

                                    {milestone.key_takeaway && (
                                      <span className="inline-flex items-center gap-1 rounded-full border border-hairline bg-well px-2 py-0.5 text-[10px] font-semibold text-ink-2">
                                        <BookMarked className="h-2.5 w-2.5 text-amber-ink" />
                                        <span>笔记</span>
                                      </span>
                                    )}

                                    {milestone.notion_url && (
                                      <span className="inline-flex items-center gap-1 rounded-full border border-hairline bg-well px-2 py-0.5 text-[10px] font-semibold text-ink-2">
                                        <ExternalLink className="h-2.5 w-2.5 text-sky-ink" />
                                        <span>Notion</span>
                                      </span>
                                    )}
                                  </div>

                                  <h3
                                    className={`mt-1 break-words text-sm font-bold leading-snug ${
                                      isDone ? 'text-ink-2' : 'text-ink'
                                    }`}
                                  >
                                    {milestone.title}
                                  </h3>

                                  {!isExpanded && milestone.description && (
                                    <p className="mt-0.5 line-clamp-1 text-xs text-ink-muted">
                                      {milestone.description}
                                    </p>
                                  )}
                                </div>
                              </div>

                              {/* Right-Side Explicit Tactile Status Keycaps */}
                              <div
                                className="flex shrink-0 flex-wrap items-center justify-end gap-1.5"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {isDone ? (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void onChangeStatus(milestone, 'todo', false)
                                    }
                                    title="已通关 · 点击可重开为未开始"
                                    className="inline-flex min-h-[40px] items-center gap-1 rounded-[10px] border border-mint-accent/35 border-b-[2.5px] border-b-[#0f4f3e] bg-mint-accent/14 px-3 text-xs font-bold text-mint-ink transition hover:bg-mint-accent/22 disabled:opacity-50 sm:min-h-0 sm:h-8 sm:px-2.5"
                                  >
                                    <Check className="h-3.5 w-3.5 stroke-[2.6]" />
                                    <span>已通关</span>
                                  </button>
                                ) : isInProgress ? (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void onChangeStatus(
                                        milestone,
                                        'done',
                                        backfillMode,
                                      )
                                    }
                                    title={
                                      backfillMode
                                        ? '历史补勾标记通关 (+40 XP)'
                                        : '标记本课题通关 (+40 XP)'
                                    }
                                    className="btn-mint inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs disabled:opacity-50 sm:min-h-0 sm:h-8 sm:px-2.5"
                                  >
                                    {isBusy ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <Check className="h-3.5 w-3.5 stroke-[2.8]" />
                                    )}
                                    <span>标记通关</span>
                                  </button>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() =>
                                        void onChangeStatus(
                                          milestone,
                                          'in_progress',
                                          false,
                                        )
                                      }
                                      title="将该课题设为进行中"
                                      className="btn-secondary inline-flex min-h-[40px] items-center gap-1 px-3 text-xs disabled:opacity-50 sm:min-h-0 sm:h-8 sm:px-2.5"
                                    >
                                      <Play className="h-3 w-3 text-amber-ink" />
                                      <span>开始</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() =>
                                        void onChangeStatus(
                                          milestone,
                                          'done',
                                          backfillMode,
                                        )
                                      }
                                      title={
                                        backfillMode
                                          ? '历史补勾标记通关 (+40 XP)'
                                          : '直接标记通关 (+40 XP)'
                                      }
                                      className="btn-tertiary inline-flex min-h-[40px] items-center gap-1 px-2.5 text-xs disabled:opacity-50 sm:min-h-0 sm:h-8"
                                    >
                                      <Check className="h-3.5 w-3.5 text-mint-ink" />
                                      <span>通关</span>
                                    </button>
                                  </>
                                )}

                                <button
                                  type="button"
                                  onClick={() => toggleExpand(milestone.id)}
                                  title={isExpanded ? '收起详情与笔记' : '展开详情与笔记'}
                                  aria-label={isExpanded ? '收起详情' : '展开详情'}
                                  className="btn-tertiary flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
                                >
                                  {isExpanded ? (
                                    <ChevronUp className="h-4 w-4" />
                                  ) : (
                                    <ChevronDown className="h-4 w-4" />
                                  )}
                                </button>
                              </div>
                            </div>

                            {/* Expanded Details or Inline Editor */}
                            {isExpanded && (
                              <div className="border-t border-hairline bg-well/60 px-4 pb-4 pt-3.5">
                                {isEditing ? (
                                  <form
                                    onSubmit={(e) =>
                                      void handleSaveEdit(e, milestone.id)
                                    }
                                    className="space-y-3"
                                  >
                                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                      <div>
                                        <label className="mb-1 block text-[11px] font-semibold text-ink-2">
                                          所属阶段
                                        </label>
                                        <input
                                          type="text"
                                          value={editDraft.phase}
                                          onChange={(e) =>
                                            setEditDraft((prev) =>
                                              prev
                                                ? { ...prev, phase: e.target.value }
                                                : prev,
                                            )
                                          }
                                          className="input-obsidian h-10 w-full rounded-xl px-3 text-xs sm:h-9"
                                        />
                                      </div>
                                      <div>
                                        <label className="mb-1 block text-[11px] font-semibold text-ink-2">
                                          节点状态
                                        </label>
                                        <select
                                          value={editDraft.status}
                                          onChange={(e) =>
                                            setEditDraft((prev) =>
                                              prev
                                                ? {
                                                    ...prev,
                                                    status: e.target
                                                      .value as CodingMilestoneStatus,
                                                  }
                                                : prev,
                                            )
                                          }
                                          className="input-obsidian h-10 w-full rounded-xl px-3 text-xs sm:h-9"
                                        >
                                          <option value="todo">未开始</option>
                                          <option value="in_progress">进行中</option>
                                          <option value="done">已通关</option>
                                        </select>
                                      </div>
                                    </div>

                                    <div>
                                      <label className="mb-1 block text-[11px] font-semibold text-ink-2">
                                        课程 / 里程碑标题
                                      </label>
                                      <input
                                        type="text"
                                        value={editDraft.title}
                                        onChange={(e) =>
                                          setEditDraft((prev) =>
                                            prev
                                              ? { ...prev, title: e.target.value }
                                              : prev,
                                          )
                                        }
                                        className="input-obsidian h-10 w-full rounded-xl px-3 text-xs font-semibold sm:h-9"
                                      />
                                    </div>

                                    <div>
                                      <label className="mb-1 block text-[11px] font-semibold text-ink-2">
                                        学习目标与说明
                                      </label>
                                      <textarea
                                        rows={2}
                                        value={editDraft.description}
                                        onChange={(e) =>
                                          setEditDraft((prev) =>
                                            prev
                                              ? { ...prev, description: e.target.value }
                                              : prev,
                                          )
                                        }
                                        className="input-obsidian w-full rounded-xl px-3 py-2 text-xs"
                                      />
                                    </div>

                                    <div>
                                      <label className="mb-1 block text-[11px] font-semibold text-ink-2">
                                        本课核心收获 / 踩坑笔记
                                      </label>
                                      <textarea
                                        rows={3}
                                        value={editDraft.key_takeaway}
                                        onChange={(e) =>
                                          setEditDraft((prev) =>
                                            prev
                                              ? {
                                                  ...prev,
                                                  key_takeaway: e.target.value,
                                                }
                                              : prev,
                                          )
                                        }
                                        placeholder="写下你这节课真正打通的底层原理、关键坑点或可复用结论..."
                                        className="input-obsidian w-full rounded-xl px-3 py-2 text-xs leading-relaxed"
                                      />
                                    </div>

                                    <div>
                                      <label
                                        htmlFor={`milestone-edit-source-${milestone.id}`}
                                        className="mb-1 block text-[11px] font-semibold text-ink-2"
                                      >
                                        学习来源链接（选填，文档/视频/仓库）
                                      </label>
                                      <input
                                        id={`milestone-edit-source-${milestone.id}`}
                                        type="url"
                                        value={editDraft.source_url}
                                        onChange={(e) =>
                                          setEditDraft((prev) =>
                                            prev
                                              ? { ...prev, source_url: e.target.value }
                                              : prev,
                                          )
                                        }
                                        placeholder="https://…"
                                        className="input-obsidian h-10 w-full rounded-xl px-3 font-mono text-xs sm:h-9"
                                      />
                                    </div>

                                    <div>
                                      <label
                                        htmlFor={`milestone-edit-notion-${milestone.id}`}
                                        className="mb-1 block text-[11px] font-semibold text-ink-2"
                                      >
                                        关联 Notion 卡片链接（选填）
                                      </label>
                                      <input
                                        id={`milestone-edit-notion-${milestone.id}`}
                                        type="url"
                                        value={editDraft.notion_url}
                                        onChange={(e) =>
                                          setEditDraft((prev) =>
                                            prev
                                              ? { ...prev, notion_url: e.target.value }
                                              : prev,
                                          )
                                        }
                                        placeholder="https://www.notion.so/..."
                                        className="input-obsidian h-10 w-full rounded-xl px-3 font-mono text-xs sm:h-9"
                                      />
                                    </div>

                                    {milestone.status !== 'done' &&
                                      editDraft.status === 'done' && (
                                        <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-amber-accent/30 bg-amber-accent/10 px-3 py-2 text-xs text-amber-ink">
                                          <input
                                            type="checkbox"
                                            checked={editDraft.isBackfill}
                                            onChange={(e) =>
                                              setEditDraft((prev) =>
                                                prev
                                                  ? {
                                                      ...prev,
                                                      isBackfill: e.target.checked,
                                                    }
                                                  : prev,
                                              )
                                            }
                                            className="h-4 w-4 rounded accent-[#ffb627]"
                                          />
                                          <span>
                                            标记为历史已学补勾（记录成就与 +40 XP，不叠加今日专注分钟）
                                          </span>
                                        </label>
                                      )}

                                    {editError && (
                                      <p className="text-xs font-medium text-coral-ink">
                                        {editError}
                                      </p>
                                    )}

                                    <div className="flex items-center justify-end gap-2 pt-1">
                                      <button
                                        type="button"
                                        onClick={cancelEditing}
                                        className="btn-secondary inline-flex min-h-[40px] items-center gap-1 px-3 text-xs sm:min-h-0 sm:h-8"
                                      >
                                        <X className="h-3.5 w-3.5" />
                                        <span>取消</span>
                                      </button>
                                      <button
                                        type="submit"
                                        disabled={savingEdit}
                                        className="btn-primary inline-flex min-h-[40px] items-center gap-1 px-3.5 text-xs disabled:opacity-50 sm:min-h-0 sm:h-8"
                                      >
                                        {savingEdit ? (
                                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                        ) : (
                                          <Save className="h-3.5 w-3.5" />
                                        )}
                                        <span>保存修改</span>
                                      </button>
                                    </div>
                                  </form>
                                ) : (
                                  <div className="space-y-3">
                                    {milestone.description && (
                                      <p className="break-words text-xs leading-relaxed text-ink-2">
                                        {milestone.description}
                                      </p>
                                    )}

                                    {/* Core Takeaway Recessed Well */}
                                    <div className="tactile-well rounded-xl p-3">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-[11px] font-bold text-mint-ink">
                                          核心收获与关键笔记
                                        </span>
                                        {!milestone.key_takeaway && (
                                          <button
                                            type="button"
                                            onClick={() => startEditing(milestone)}
                                            className="min-h-[40px] text-[11px] font-semibold text-amber-ink transition hover:brightness-110 sm:min-h-0"
                                          >
                                            + 补充笔记
                                          </button>
                                        )}
                                      </div>
                                      {milestone.key_takeaway ? (
                                        <p className="mt-1.5 whitespace-pre-wrap break-words text-xs leading-relaxed text-ink">
                                          {milestone.key_takeaway}
                                        </p>
                                      ) : (
                                        <p className="mt-1 text-xs text-ink-muted">
                                          暂未记录本课核心复盘，点击下方「编辑」随时沉淀要点或绑定 Notion 卡片。
                                        </p>
                                      )}
                                    </div>

                                    {milestone.notion_url &&
                                      isValidHttpUrl(milestone.notion_url) && (
                                        <div className="flex flex-wrap gap-2">
                                          <a
                                            href={milestone.notion_url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-8"
                                          >
                                            <ExternalLink className="h-3.5 w-3.5 text-sky-ink" />
                                            <span>打开关联 Notion 知识卡片</span>
                                          </a>
                                        </div>
                                      )}

                                    {(onLaunchMilestone ||
                                      (milestoneSourceUrls[milestone.id] &&
                                        isValidHttpUrl(milestoneSourceUrls[milestone.id]!))) && (
                                      <div className="flex flex-wrap gap-2">
                                        {onLaunchMilestone && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              onLaunchMilestone(
                                                milestone,
                                                milestoneSourceUrls[milestone.id],
                                              )
                                            }
                                            className="btn-mango inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs font-extrabold sm:min-h-0 sm:h-8"
                                          >
                                            <Play className="h-3 w-3 fill-current" />
                                            <span>开练（填入伴学启动器）</span>
                                          </button>
                                        )}
                                        {milestoneSourceUrls[milestone.id] &&
                                          isValidHttpUrl(milestoneSourceUrls[milestone.id]!) && (
                                            <a
                                              href={milestoneSourceUrls[milestone.id]}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-8"
                                            >
                                              <ExternalLink className="h-3.5 w-3.5 text-violet-ink" />
                                              <span>打开学习来源</span>
                                            </a>
                                          )}
                                      </div>
                                    )}

                                    {/* Bottom Controls */}
                                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {(
                                          [
                                            { key: 'todo', label: '未开始' },
                                            { key: 'in_progress', label: '进行中' },
                                            { key: 'done', label: '已通关' },
                                          ] as const
                                        ).map((opt) => {
                                          const active = milestone.status === opt.key;
                                          return (
                                            <button
                                              key={opt.key}
                                              type="button"
                                              disabled={isBusy || active}
                                              onClick={() =>
                                                void onChangeStatus(
                                                  milestone,
                                                  opt.key,
                                                  opt.key === 'done' && backfillMode,
                                                )
                                              }
                                              className={`min-h-[40px] rounded-lg px-2.5 text-[11px] font-bold transition sm:min-h-0 sm:h-7 ${
                                                active
                                                  ? 'border border-amber-accent/45 bg-amber-accent/16 text-amber-ink'
                                                  : 'border border-hairline bg-surface-raised text-ink-2 hover:text-ink'
                                              }`}
                                            >
                                              {opt.label}
                                            </button>
                                          );
                                        })}

                                        {!isDone && (
                                          <button
                                            type="button"
                                            disabled={isBusy}
                                            onClick={() =>
                                              void onChangeStatus(
                                                milestone,
                                                'done',
                                                true,
                                              )
                                            }
                                            className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-amber-accent/35 bg-amber-accent/12 px-2.5 text-[11px] font-bold text-amber-ink transition hover:bg-amber-accent/20 sm:min-h-0 sm:h-7"
                                            title="记录历史已学通关（+40 XP，不增加今日专注时长）"
                                          >
                                            <History className="h-3 w-3" />
                                            <span>历史补勾 +40XP</span>
                                          </button>
                                        )}
                                      </div>

                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <button
                                          type="button"
                                          disabled={globalIndex === 0 || isBusy}
                                          onClick={() => void handleMove(globalIndex, -1)}
                                          aria-label="上移节点"
                                          title="上移"
                                          className="btn-secondary flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg disabled:opacity-30 sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7"
                                        >
                                          <ArrowUp className="h-3.5 w-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          disabled={
                                            globalIndex === milestones.length - 1 ||
                                            isBusy
                                          }
                                          onClick={() => void handleMove(globalIndex, 1)}
                                          aria-label="下移节点"
                                          title="下移"
                                          className="btn-secondary flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg disabled:opacity-30 sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7"
                                        >
                                          <ArrowDown className="h-3.5 w-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => startEditing(milestone)}
                                          className="btn-secondary inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2.5 text-[11px] sm:min-h-0 sm:h-7"
                                        >
                                          <Pencil className="h-3 w-3" />
                                          <span>编辑</span>
                                        </button>

                                        {confirmDeleteId === milestone.id ? (
                                          <div className="flex items-center gap-1.5">
                                            <button
                                              type="button"
                                              disabled={isBusy}
                                              onClick={() => {
                                                setConfirmDeleteId(null);
                                                void onDeleteMilestone(milestone.id);
                                              }}
                                              className="btn-primary inline-flex min-h-[40px] items-center rounded-lg px-2.5 text-[11px] sm:min-h-0 sm:h-7"
                                            >
                                              确认删除
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setConfirmDeleteId(null)}
                                              className="btn-secondary inline-flex min-h-[40px] items-center rounded-lg px-2.5 text-[11px] sm:min-h-0 sm:h-7"
                                            >
                                              取消
                                            </button>
                                          </div>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setConfirmDeleteId(milestone.id)
                                            }
                                            aria-label="删除节点"
                                            title="删除节点"
                                            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-hairline bg-surface-raised text-ink-2 transition hover:border-coral-accent/40 hover:bg-coral-accent/15 hover:text-coral-ink sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7"
                                          >
                                            <Trash2 className="h-3.5 w-3.5" />
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}
