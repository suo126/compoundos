'use client';

import { memo, useId, useMemo, useState } from 'react';
import {
  ANATOMY_BACK_OUTLINE,
  ANATOMY_BACK_PARTS,
  ANATOMY_FRONT_OUTLINE,
  ANATOMY_FRONT_PARTS,
  type AnatomyMuscleSlug,
} from './anatomy-paths';
import type { ExerciseMuscleGroup, ExerciseSpec } from '@/lib/fitness-meta';

const MUSCLE_LABEL_CN: Partial<Record<AnatomyMuscleSlug, string>> = {
  chest: '胸大肌 · Chest',
  deltoids: '三角肌 · Deltoids',
  biceps: '肱二头肌 · Biceps',
  triceps: '肱三头肌 · Triceps',
  forearm: '前臂肌群 · Forearm',
  abs: '腹直肌 · Abs',
  obliques: '腹斜肌 · Obliques',
  trapezius: '斜方肌 · Traps',
  'upper-back': '背阔肌 / 上背 · Lats',
  'lower-back': '下背竖脊肌 · Lower Back',
  gluteal: '臀大肌 · Glutes',
  quadriceps: '股四头肌 · Quads',
  hamstring: '腘绳肌 · Hamstrings',
  adductors: '内收肌 · Adductors',
  calves: '小腿三头肌 · Calves',
  tibialis: '胫骨前肌 · Tibialis',
  neck: '颈部 · Neck',
};

const SLUG_TO_GROUP: Partial<Record<AnatomyMuscleSlug, ExerciseMuscleGroup>> = {
  chest: 'chest',
  'upper-back': 'back',
  'lower-back': 'back',
  trapezius: 'back',
  quadriceps: 'legs',
  hamstring: 'legs',
  gluteal: 'legs',
  adductors: 'legs',
  calves: 'legs',
  tibialis: 'legs',
  deltoids: 'shoulders',
  biceps: 'arms',
  triceps: 'arms',
  forearm: 'arms',
  abs: 'core',
  obliques: 'core',
};

function extractSlugsFromText(text: string): AnatomyMuscleSlug[] {
  const out = new Set<AnatomyMuscleSlug>();
  if (/胸/.test(text)) out.add('chest');
  if (/背阔|菱形|大圆|中背|上背|中下斜方/.test(text)) out.add('upper-back');
  if (/竖脊|下背/.test(text)) out.add('lower-back');
  if (/斜方/.test(text)) out.add('trapezius');
  if (/三角|肩/.test(text)) out.add('deltoids');
  if (/肱二头|肱肌|二头/.test(text)) out.add('biceps');
  if (/肱三头|三头/.test(text)) out.add('triceps');
  if (/前臂|肱桡|握力/.test(text)) out.add('forearm');
  if (/股四头|大腿前/.test(text)) out.add('quadriceps');
  if (/腘绳|大腿后|后链/.test(text)) out.add('hamstring');
  if (/臀/.test(text)) out.add('gluteal');
  if (/内收/.test(text)) out.add('adductors');
  if (/小腿|腓肠|比目鱼/.test(text)) out.add('calves');
  if (/腹直|腹横|核心/.test(text)) out.add('abs');
  if (/腹斜|侧腹|前锯/.test(text)) out.add('obliques');
  return Array.from(out);
}

function fallbackPrimaryByGroup(group?: ExerciseMuscleGroup): AnatomyMuscleSlug[] {
  switch (group) {
    case 'chest':
      return ['chest'];
    case 'back':
      return ['upper-back', 'trapezius'];
    case 'legs':
      return ['quadriceps', 'gluteal'];
    case 'shoulders':
      return ['deltoids'];
    case 'arms':
      return ['biceps', 'triceps'];
    case 'core':
      return ['abs', 'obliques'];
    default:
      return ['chest'];
  }
}

export function resolveExerciseAnatomySlugs(
  spec: ExerciseSpec | null,
  fallbackGroup?: ExerciseMuscleGroup,
): {
  primary: Set<AnatomyMuscleSlug>;
  secondary: Set<AnatomyMuscleSlug>;
} {
  if (!spec) {
    return {
      primary: new Set(fallbackPrimaryByGroup(fallbackGroup)),
      secondary: new Set(),
    };
  }

  const primaryList = extractSlugsFromText(spec.primaryMuscle);
  const primary = new Set<AnatomyMuscleSlug>(
    primaryList.length > 0 ? primaryList : fallbackPrimaryByGroup(spec.muscleGroup),
  );
  const secondary = new Set<AnatomyMuscleSlug>();
  for (const slug of extractSlugsFromText(spec.secondaryMuscles)) {
    if (!primary.has(slug)) {
      secondary.add(slug);
    }
  }
  return { primary, secondary };
}

interface MuscleAnatomySvgProps {
  exerciseSpec: ExerciseSpec | null;
  fallbackGroup?: ExerciseMuscleGroup;
  compact?: boolean;
  onSelectMuscleGroup?: (group: ExerciseMuscleGroup) => void;
  palette?: 'legacy' | 'v2';
}

export const MuscleAnatomySvg = memo(function MuscleAnatomySvg({
  exerciseSpec,
  fallbackGroup,
  compact = false,
  onSelectMuscleGroup,
  palette = 'legacy',
}: MuscleAnatomySvgProps) {
  const isV2 = palette === 'v2';
  const uid = useId().replace(/:/g, '');
  const priGradId = `muscle-pri-${uid}`;
  const secGradId = `muscle-sec-${uid}`;

  const [hoveredSlug, setHoveredSlug] = useState<AnatomyMuscleSlug | null>(null);

  const { primary, secondary } = useMemo(
    () => resolveExerciseAnatomySlugs(exerciseSpec, fallbackGroup),
    [exerciseSpec, fallbackGroup],
  );

  const getPathStyle = (slug: AnatomyMuscleSlug, kind: 'base' | 'face' | 'hair') => {
    if (isV2) {
      if (kind === 'face') {
        return { fill: 'var(--v2-surface)', stroke: 'none', opacity: 1 };
      }
      if (kind === 'hair') {
        return { fill: 'var(--v2-well)', stroke: 'none', opacity: 0.9 };
      }
      if (primary.has(slug)) {
        return {
          fill: 'var(--v2-accent)',
          stroke: 'var(--v2-surface)',
          opacity: 1,
        };
      }
      if (secondary.has(slug)) {
        return {
          fill: 'var(--v2-heat-2)',
          stroke: 'var(--v2-surface)',
          opacity: 0.9,
        };
      }
      if (hoveredSlug === slug) {
        return {
          fill: 'var(--v2-heat-3)',
          stroke: 'var(--v2-line-strong)',
          opacity: 0.85,
        };
      }
      return {
        fill: 'var(--v2-well)',
        stroke: 'var(--v2-line-strong)',
        opacity: 1,
      };
    }

    if (kind === 'face') {
      return { fill: 'var(--bg-elevated-card)', stroke: 'none', opacity: 1 };
    }
    if (kind === 'hair') {
      return { fill: 'var(--scrollbar-thumb)', stroke: 'none', opacity: 0.9 };
    }
    if (primary.has(slug)) {
      return {
        fill: `url(#${priGradId})`,
        stroke: 'rgba(255, 224, 224, 0.28)',
        opacity: 1,
      };
    }
    if (secondary.has(slug)) {
      return {
        fill: `url(#${secGradId})`,
        stroke: 'rgba(255, 236, 185, 0.22)',
        opacity: 0.88,
      };
    }
    if (hoveredSlug === slug) {
      return {
        fill: '#5E8BB5',
        stroke: 'var(--border-strong)',
        opacity: 0.72,
      };
    }
    return {
      fill: 'var(--scrollbar-thumb)',
      stroke: 'var(--border-subtle)',
      opacity: 0.9,
    };
  };

  const handleMuscleClick = (slug: AnatomyMuscleSlug) => {
    const group = SLUG_TO_GROUP[slug];
    if (group && onSelectMuscleGroup) {
      onSelectMuscleGroup(group);
    }
  };

  const renderFigure = (
    parts: typeof ANATOMY_FRONT_PARTS,
    outline: string,
    viewBox: string,
    label: string,
  ) => (
    <div className="flex flex-col items-center gap-0.5">
      <span className={isV2 ? 'text-[10px] font-medium text-v2-ink-3' : 'text-[10px] font-medium text-ink-muted'}>
        {label}
      </span>
      <svg
        viewBox={viewBox}
        className={
          compact
            ? 'h-[80px] w-[40px] select-none sm:h-[80px] sm:w-[40px] wide:h-[92px] wide:w-[46px]'
            : 'h-[144px] w-[72px] select-none sm:h-[142px] sm:w-[71px] wide:h-[164px] wide:w-[82px]'
        }
        aria-label={label === '正面' ? '人体正面肌群解剖图' : '人体背面肌群解剖图'}
      >
        <path
          d={outline}
          fill="none"
          stroke={isV2 ? 'var(--v2-line-strong)' : 'rgba(196, 203, 224, 0.18)'}
          strokeWidth={1.35}
          vectorEffect="non-scaling-stroke"
        />
        {parts.map((group) => {
          const interactive = group.kind === 'base' && Boolean(SLUG_TO_GROUP[group.slug]);
          const style = getPathStyle(group.slug, group.kind);
          return (
            <g
              key={`${label}-${group.slug}`}
              className={interactive ? 'cursor-pointer' : undefined}
              onMouseEnter={() => {
                if (group.kind === 'base') setHoveredSlug(group.slug);
              }}
              onMouseLeave={() => setHoveredSlug(null)}
              onClick={() => {
                if (interactive) handleMuscleClick(group.slug);
              }}
            >
              {group.paths.map((d, idx) => (
                <path
                  key={idx}
                  d={d}
                  fill={style.fill}
                  stroke={style.stroke}
                  strokeWidth={2.2}
                  opacity={style.opacity}
                  className="transition-[fill,opacity] duration-200"
                />
              ))}
            </g>
          );
        })}
      </svg>
    </div>
  );

  return (
    <div className="flex flex-col items-center justify-between gap-1.5 wide:gap-2">
      {/* Shared SVG gradients for cross-browser (Safari/iOS/Chromium) safety */}
      {!isV2 && (
        <svg
          width="0"
          height="0"
          className="pointer-events-none absolute overflow-hidden"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={priGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#E07A5F" />
              <stop offset="100%" stopColor="#C96045" />
            </linearGradient>
            <linearGradient id={secGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#F0BC68" />
              <stop offset="100%" stopColor="#D99B38" />
            </linearGradient>
          </defs>
        </svg>
      )}

      <div className="grid w-full grid-cols-2 items-center gap-1.5">
        {renderFigure(ANATOMY_FRONT_PARTS, ANATOMY_FRONT_OUTLINE, '42 96 640 1264', '正面')}
        {renderFigure(ANATOMY_BACK_PARTS, ANATOMY_BACK_OUTLINE, '766 96 640 1264', '背面')}
      </div>

      {!compact && (
        <div
          className={
            isV2
              ? 'w-full truncate rounded-lg bg-v2-well px-2 py-1 text-center text-[11px] text-v2-ink-2'
              : 'w-full truncate rounded-lg bg-surface px-2 py-1 text-center font-mono text-[10.5px] text-ink-2'
          }
        >
          {hoveredSlug ? MUSCLE_LABEL_CN[hoveredSlug] ?? hoveredSlug : '点击小人肌块直切肌群'}
        </div>
      )}
    </div>
  );
});
