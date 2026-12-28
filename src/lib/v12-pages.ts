import {
  VALID_SUBTABS,
  type CodingSubTab,
  type EnglishSubTab,
  type FitnessSubTab,
  type ReadingSubTab,
  type VaultSubTab,
} from '@/lib/subtab-memory';
import type { BadgeTone } from '@/lib/v10-discoverability';
import {
  V13_ALL_ASSET_PATHS,
  V13_ASSETS,
  type MetricIconKey,
  type V13AssetKey,
  type V13AssetPath,
} from '@/lib/v13-craft';

export {
  V13_ALL_ASSET_PATHS,
  V13_ASSETS,
  type MetricIconKey,
  type V13AssetKey,
  type V13AssetPath,
};

// ============================================================================
// CompoundOS V12 — All-Pages Editorial Hero, Metric Rings & Pastel Bento Registry
// Pure module (zero React/DOM imports) for deterministic unit testing.
// ============================================================================

export const V12_ASSETS = {
  heroEnglish: '/images/v12/hero-english.webp',
  heroCoding: '/images/v12/hero-coding.webp',
  heroReading: '/images/v12/hero-reading.webp',
  heroFitness: '/images/v12/hero-fitness.webp',
  heroVault: '/images/v12/hero-vault.webp',
  heroVaultSage: '/images/v12/alt-hero-vault-sage.webp',
  iconLabFlask: '/images/v12/icon-lab-flask.webp',
  iconPitfallShield: '/images/v12/icon-pitfall-shield.webp',
  iconReadingSpark: '/images/v12/icon-reading-spark.webp',
  iconTrophyPr: '/images/v12/icon-trophy-pr.webp',
  iconVaultBox: '/images/v12/icon-vault-box.webp',
} as const;

export type V12AssetKey = keyof typeof V12_ASSETS;
export type V12AssetPath = (typeof V12_ASSETS)[V12AssetKey];

export const V12_ALL_ASSET_PATHS: readonly V12AssetPath[] = [
  V12_ASSETS.heroEnglish,
  V12_ASSETS.heroCoding,
  V12_ASSETS.heroReading,
  V12_ASSETS.heroFitness,
  V12_ASSETS.heroVault,
  V12_ASSETS.heroVaultSage,
  V12_ASSETS.iconLabFlask,
  V12_ASSETS.iconPitfallShield,
  V12_ASSETS.iconReadingSpark,
  V12_ASSETS.iconTrophyPr,
  V12_ASSETS.iconVaultBox,
] as const;

// ============================================================================
// Page Hero Themes (Left Seamless Gradient Scrim + Right 3D Studio Artwork)
// ============================================================================

export type V12HeroThemeId =
  | 'english'
  | 'coding'
  | 'reading'
  | 'fitness'
  | 'vault'
  | 'vault-sage';

export interface V12HeroThemeSpec {
  id: V12HeroThemeId;
  bgSrc: V12AssetPath;
  /** Primary dark background hex matching artwork shadow base */
  baseBgHex: string;
  /** CSS custom property defined in globals.css */
  cssVarName: string;
  /** Desktop horizontal directional gradient scrim (left opaque -> right clear) */
  desktopScrimCss: string;
  /** Narrow mobile scrim (covers slightly further right to guarantee >=7:1 legibility) */
  mobileScrimCss: string;
  /** Tailwind object-position class tuned to each 3D composition's bottom-right focal subject */
  objectPositionClass: string;
  /** Accent highlight hex for goal pill / progress bar inside Hero */
  accentHex: string;
  /** Goal badge Tailwind classes on dark hero */
  badgeClass: string;
  /** Progress fill gradient CSS */
  progressGradientCss: string;
}

export const V12_HERO_THEMES: Readonly<Record<V12HeroThemeId, V12HeroThemeSpec>> =
  {
    english: {
      id: 'english',
      bgSrc: V12_ASSETS.heroEnglish,
      baseBgHex: '#1F3B4D',
      cssVarName: '--v12-english-bg',
      desktopScrimCss:
        'linear-gradient(90deg, #172B38 0%, rgba(25, 48, 63, 0.94) 46%, rgba(31, 59, 77, 0.62) 70%, rgba(31, 59, 77, 0.06) 100%)',
      mobileScrimCss:
        'linear-gradient(90deg, #172B38 0%, rgba(25, 48, 63, 0.95) 56%, rgba(31, 59, 77, 0.76) 78%, rgba(31, 59, 77, 0.16) 100%)',
      objectPositionClass: 'object-right sm:object-[right_74%]',
      accentHex: '#8CC4F0',
      badgeClass:
        'border-[#8CC4F0]/40 bg-[#5E8BB5]/28 text-[#DCEEFF]',
      progressGradientCss: 'linear-gradient(90deg, #5E8BB5 0%, #9FD0FA 100%)',
    },
    coding: {
      id: 'coding',
      bgSrc: V12_ASSETS.heroCoding,
      baseBgHex: '#1A3B36',
      cssVarName: '--v12-coding-bg',
      desktopScrimCss:
        'linear-gradient(90deg, #142D29 0%, rgba(22, 50, 46, 0.94) 46%, rgba(26, 59, 54, 0.60) 70%, rgba(26, 59, 54, 0.05) 100%)',
      mobileScrimCss:
        'linear-gradient(90deg, #142D29 0%, rgba(22, 50, 46, 0.95) 56%, rgba(26, 59, 54, 0.76) 78%, rgba(26, 59, 54, 0.16) 100%)',
      objectPositionClass: 'object-right sm:object-[right_76%]',
      accentHex: '#74D8B3',
      badgeClass:
        'border-[#74D8B3]/38 bg-[#4B8B73]/30 text-[#D4F7E8]',
      progressGradientCss: 'linear-gradient(90deg, #4B8B73 0%, #86E5C1 100%)',
    },
    reading: {
      id: 'reading',
      bgSrc: V12_ASSETS.heroReading,
      baseBgHex: '#382B22',
      cssVarName: '--v12-reading-bg',
      desktopScrimCss:
        'linear-gradient(90deg, #271E17 0%, rgba(46, 35, 27, 0.94) 46%, rgba(56, 43, 34, 0.60) 70%, rgba(56, 43, 34, 0.05) 100%)',
      mobileScrimCss:
        'linear-gradient(90deg, #271E17 0%, rgba(46, 35, 27, 0.95) 56%, rgba(56, 43, 34, 0.76) 78%, rgba(56, 43, 34, 0.16) 100%)',
      objectPositionClass: 'object-right sm:object-[right_74%]',
      accentHex: '#E6A94D',
      badgeClass:
        'border-[#E6A94D]/45 bg-[#E6A94D]/22 text-[#FCE1A6]',
      progressGradientCss: 'linear-gradient(90deg, #E6A94D 0%, #F7D48C 100%)',
    },
    fitness: {
      id: 'fitness',
      bgSrc: V12_ASSETS.heroFitness,
      baseBgHex: '#3B2825',
      cssVarName: '--v12-fitness-bg',
      desktopScrimCss:
        'linear-gradient(90deg, #2B1D1A 0%, rgba(49, 33, 30, 0.94) 46%, rgba(59, 40, 37, 0.60) 70%, rgba(59, 40, 37, 0.05) 100%)',
      mobileScrimCss:
        'linear-gradient(90deg, #2B1D1A 0%, rgba(49, 33, 30, 0.95) 56%, rgba(59, 40, 37, 0.76) 78%, rgba(59, 40, 37, 0.16) 100%)',
      objectPositionClass: 'object-right sm:object-[right_72%]',
      accentHex: '#F2A08A',
      badgeClass:
        'border-[#E07A5F]/45 bg-[#E07A5F]/24 text-[#FFD7CC]',
      progressGradientCss: 'linear-gradient(90deg, #E07A5F 0%, #F7B49F 100%)',
    },
    vault: {
      id: 'vault',
      bgSrc: V12_ASSETS.heroVault,
      baseBgHex: '#232C3D',
      cssVarName: '--v12-vault-bg',
      desktopScrimCss:
        'linear-gradient(90deg, #18202D 0%, rgba(29, 38, 53, 0.94) 46%, rgba(35, 44, 61, 0.60) 70%, rgba(35, 44, 61, 0.05) 100%)',
      mobileScrimCss:
        'linear-gradient(90deg, #18202D 0%, rgba(29, 38, 53, 0.95) 56%, rgba(35, 44, 61, 0.76) 78%, rgba(35, 44, 61, 0.16) 100%)',
      objectPositionClass: 'object-right sm:object-[right_74%]',
      accentHex: '#E6A94D',
      badgeClass:
        'border-[#E6A94D]/45 bg-[#E6A94D]/22 text-[#FCE1A6]',
      progressGradientCss: 'linear-gradient(90deg, #8DA6D6 0%, #E6A94D 100%)',
    },
    'vault-sage': {
      id: 'vault-sage',
      bgSrc: V12_ASSETS.heroVaultSage,
      baseBgHex: '#243832',
      cssVarName: '--v12-vault-sage-bg',
      desktopScrimCss:
        'linear-gradient(90deg, #192923 0%, rgba(30, 48, 42, 0.94) 46%, rgba(36, 56, 50, 0.60) 70%, rgba(36, 56, 50, 0.05) 100%)',
      mobileScrimCss:
        'linear-gradient(90deg, #192923 0%, rgba(30, 48, 42, 0.95) 56%, rgba(36, 56, 50, 0.76) 78%, rgba(36, 56, 50, 0.16) 100%)',
      objectPositionClass: 'object-right sm:object-[right_74%]',
      accentHex: '#74D8B3',
      badgeClass:
        'border-[#74D8B3]/42 bg-[#4B8B73]/30 text-[#D4F7E8]',
      progressGradientCss: 'linear-gradient(90deg, #4B8B73 0%, #E6A94D 100%)',
    },
  };

/**
 * Pure selector for Vault hero background asset:
 * - 'due' | 'archive' -> Indigo Slate hero-vault.webp (#232C3D)
 * - 'weekly'          -> Sage Olive alt-hero-vault-sage.webp (#243832)
 */
export function vaultHeroAsset(view: VaultSubTab): V12AssetPath {
  return view === 'weekly'
    ? V12_ASSETS.heroVaultSage
    : V12_ASSETS.heroVault;
}

export function vaultHeroTheme(view: VaultSubTab): V12HeroThemeSpec {
  return view === 'weekly'
    ? V12_HERO_THEMES['vault-sage']
    : V12_HERO_THEMES.vault;
}

// ============================================================================
// Pastel Bento Card Color Tones (Light Exact Pastels + Dark Translucent Slate)
// ============================================================================

export type PastelBentoTone = 'sky' | 'sage' | 'cream' | 'peach' | 'indigo';

export interface PastelToneSpec {
  id: PastelBentoTone;
  lightBgHex: string;
  darkBgHex: string;
  cardClass: string;
  /** Light-mode semantic soft tint + translucent border for active 4-ring item (dark keeps existing frosted highlight) */
  ringActiveClass: string;
  /** Background color behind the seamless 3D icon so edges blend with zero seam */
  iconWellLightBgHex: string;
  iconWellClass: string;
  accentTextClass: string;
}

export const V12_PASTEL_TONES: Readonly<Record<PastelBentoTone, PastelToneSpec>> =
  {
    sky: {
      id: 'sky',
      lightBgHex: '#EEF4F9',
      darkBgHex: '#192334',
      cardClass:
        'bg-[#EEF4F9] border-[#5E8BB5]/22 dark:bg-[#192334] dark:border-[#62b3ff]/24',
      ringActiveClass:
        'bg-[#EEF4F9] ring-1 ring-inset ring-[#5E8BB5]/24 dark:bg-white/[0.06] dark:ring-white/[0.14]',
      iconWellLightBgHex: '#EEF4F9',
      iconWellClass: 'bg-[#EEF4F9] dark:bg-[#E4ECF1]',
      accentTextClass: 'text-[#28547D] dark:text-[#9FD0FF]',
    },
    sage: {
      id: 'sage',
      lightBgHex: '#EDF4F0',
      darkBgHex: '#172824',
      cardClass:
        'bg-[#EDF4F0] border-[#4B8B73]/22 dark:bg-[#172824] dark:border-[#4B8B73]/30',
      ringActiveClass:
        'bg-[#EDF4F0] ring-1 ring-inset ring-[#4B8B73]/24 dark:bg-white/[0.06] dark:ring-white/[0.14]',
      iconWellLightBgHex: '#EDF4F0',
      iconWellClass: 'bg-[#EDF4F0] dark:bg-[#EAEFE9]',
      accentTextClass: 'text-[#235A45] dark:text-[#7BF2D5]',
    },
    cream: {
      id: 'cream',
      lightBgHex: '#FAF4E8',
      darkBgHex: '#272219',
      cardClass:
        'bg-[#FAF4E8] border-[#C98E2E]/24 dark:bg-[#272219] dark:border-[#ffb627]/26',
      ringActiveClass:
        'bg-[#FAF4E8] ring-1 ring-inset ring-[#C98E2E]/24 dark:bg-white/[0.06] dark:ring-white/[0.14]',
      iconWellLightBgHex: '#FAF4E8',
      iconWellClass: 'bg-[#FAF4E8] dark:bg-[#F9F1E6]',
      accentTextClass: 'text-[#734B0B] dark:text-[#FFD57E]',
    },
    peach: {
      id: 'peach',
      lightBgHex: '#F9EFEA',
      darkBgHex: '#2A1D1B',
      cardClass:
        'bg-[#F9EFEA] border-[#C96045]/22 dark:bg-[#2A1D1B] dark:border-[#E07A5F]/28',
      ringActiveClass:
        'bg-[#F9EFEA] ring-1 ring-inset ring-[#C96045]/22 dark:bg-white/[0.06] dark:ring-white/[0.14]',
      iconWellLightBgHex: '#F9EFEA',
      iconWellClass: 'bg-[#F9EFEA] dark:bg-[#F8EDE8]',
      accentTextClass: 'text-[#983921] dark:text-[#FFB5A0]',
    },
    indigo: {
      id: 'indigo',
      lightBgHex: '#EFF1F5',
      darkBgHex: '#1D2232',
      cardClass:
        'bg-[#EFF1F5] border-[#4B5E82]/22 dark:bg-[#1D2232] dark:border-[#8FA4D4]/28',
      ringActiveClass:
        'bg-[#EFF1F5] ring-1 ring-inset ring-[#4B5E82]/24 dark:bg-white/[0.06] dark:ring-white/[0.14]',
      iconWellLightBgHex: '#EFF1F5',
      iconWellClass: 'bg-[#EFF1F5] dark:bg-[#EBEFF3]',
      accentTextClass: 'text-[#324568] dark:text-[#BDD0F7]',
    },
  };

// ============================================================================
// Pure Metric Ring Math & Per-Page 4-Ring Builders
// ============================================================================

export interface PillarRingMetricSpec {
  id: string;
  label: string;
  shortLabel: string;
  /** Semantic inline SVG icon key rendered beneath/beside the ring */
  icon: MetricIconKey;
  /** Short center readout inside the 44px SVG ring (e.g., "35m", "12", "53%", "✓") */
  centerText: string;
  /** Compact sub-readout shown beside label on >= sm */
  subText: string;
  /** Clamped 0–100 arc fill percentage */
  percent: number;
  strokeHex: string;
  trackLightHex: string;
  trackDarkCss: string;
  /** True renders crisp checkmark icon if desired */
  completed?: boolean;
  /** Target sub-tab for active state highlighting */
  targetSubTab?: string;
  ariaLabel: string;
}

export function clampRingPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function computeRatioRingPercent(
  current: number,
  target: number,
  completed = false,
): number {
  if (completed) return 100;
  if (!Number.isFinite(current) || current <= 0) return 0;
  if (!Number.isFinite(target) || target <= 0) return 100;
  return clampRingPercent((current / target) * 100);
}

const RING_PALETTE = {
  english: {
    stroke: '#5E8BB5',
    trackLight: '#D7E5F2',
    trackDark: 'rgba(94, 139, 181, 0.24)',
  },
  coding: {
    stroke: '#4B8B73',
    trackLight: '#D3E6DC',
    trackDark: 'rgba(75, 139, 115, 0.28)',
  },
  reading: {
    stroke: '#E6A94D',
    trackLight: '#EFE3C8',
    trackDark: 'rgba(230, 169, 77, 0.24)',
  },
  fitness: {
    stroke: '#E07A5F',
    trackLight: '#EED8CF',
    trackDark: 'rgba(224, 122, 95, 0.24)',
  },
} as const;

export function computeEnglishRings(input: {
  focusedMinutes: number;
  targetMinutes: number;
  focusCompleted: boolean;
  dueCount: number;
  totalVocabCount: number;
  masteredCount: number;
  hasLabUrl: boolean;
  hasLocalAuth: boolean;
}): [
  PillarRingMetricSpec,
  PillarRingMetricSpec,
  PillarRingMetricSpec,
  PillarRingMetricSpec,
] {
  const focused = Math.max(0, Math.round(input.focusedMinutes || 0));
  const target = Math.max(1, Math.round(input.targetMinutes || 60));
  const focusPct = computeRatioRingPercent(focused, target, input.focusCompleted);

  const due = Math.max(0, Math.round(input.dueCount || 0));
  const total = Math.max(0, Math.round(input.totalVocabCount || 0));
  const mastered = Math.max(0, Math.round(input.masteredCount || 0));
  const reviewPct =
    total === 0
      ? 0
      : due === 0
        ? 100
        : clampRingPercent(((total - due) / total) * 100);
  const masteryPct = total > 0 ? computeRatioRingPercent(mastered, total) : 0;

  const labPct = input.hasLabUrl
    ? input.hasLocalAuth
      ? 100
      : 68
    : 20;
  const labCenter = input.hasLabUrl
    ? input.hasLocalAuth
      ? '就绪'
      : '直达'
    : '待配';

  return [
    {
      id: 'english-ring-focus',
      label: '今日专注',
      shortLabel: '专注',
      icon: 'flame',
      centerText: `${focused}m`,
      subText: `${focused}/${target}m`,
      percent: focusPct,
      strokeHex: RING_PALETTE.english.stroke,
      trackLightHex: RING_PALETTE.english.trackLight,
      trackDarkCss: RING_PALETTE.english.trackDark,
      completed: input.focusCompleted,
      targetSubTab: 'warmup',
      ariaLabel: `今日专注 ${focused}/${target} 分钟（${focusPct}%），点击开始英语专注`,
    },
    {
      id: 'english-ring-review',
      label: '词库复习',
      shortLabel: '复习',
      icon: 'cards',
      centerText: due > 0 ? `${due}` : total > 0 ? '清' : '0',
      subText: due > 0 ? `${due} 词待刷` : total > 0 ? '今日已清' : '0 词库',
      percent: reviewPct,
      strokeHex: due > 0 ? RING_PALETTE.fitness.stroke : RING_PALETTE.coding.stroke,
      trackLightHex:
        due > 0
          ? RING_PALETTE.fitness.trackLight
          : RING_PALETTE.coding.trackLight,
      trackDarkCss:
        due > 0 ? RING_PALETTE.fitness.trackDark : RING_PALETTE.coding.trackDark,
      completed: total > 0 && due === 0,
      ariaLabel: `词库复习：待复习 ${due} 词 / 共 ${total} 词，点击进入复习`,
    },
    {
      id: 'english-ring-mining',
      label: '语境挖句',
      shortLabel: '挖句',
      icon: 'dice',
      centerText: `${total}`,
      subText: total > 0 ? `掌握 ${masteryPct}%` : '载入词包',
      percent: total > 0 ? Math.max(12, masteryPct) : 0,
      strokeHex: RING_PALETTE.coding.stroke,
      trackLightHex: RING_PALETTE.coding.trackLight,
      trackDarkCss: RING_PALETTE.coding.trackDark,
      targetSubTab: 'mining',
      ariaLabel: `语境挖句词库：共 ${total} 词、掌握 ${mastered} 词，点击进入语境挖句`,
    },
    {
      id: 'english-ring-lab',
      label: 'CET-4 Lab',
      shortLabel: 'Lab',
      icon: 'flask',
      centerText: labCenter,
      subText: input.hasLocalAuth ? '自动解锁' : input.hasLabUrl ? '外链直达' : '去配置',
      percent: labPct,
      strokeHex: RING_PALETTE.reading.stroke,
      trackLightHex: RING_PALETTE.reading.trackLight,
      trackDarkCss: RING_PALETTE.reading.trackDark,
      targetSubTab: 'lab',
      ariaLabel: `CET-4 Lab 实验精学区：${labCenter}，点击直达 Lab 子标签`,
    },
  ];
}

export function computeCodingRings(input: {
  focusedMinutes: number;
  targetMinutes: number;
  focusCompleted: boolean;
  microNotesCount: number;
  roadmapDone: number;
  roadmapTotal: number;
  pitfallCardsCount: number;
}): [
  PillarRingMetricSpec,
  PillarRingMetricSpec,
  PillarRingMetricSpec,
  PillarRingMetricSpec,
] {
  const focused = Math.max(0, Math.round(input.focusedMinutes || 0));
  const target = Math.max(1, Math.round(input.targetMinutes || 60));
  const focusPct = computeRatioRingPercent(focused, target, input.focusCompleted);

  const notes = Math.max(0, Math.round(input.microNotesCount || 0));
  const notesPct = notes > 0 ? computeRatioRingPercent(notes, 5) : 0;

  const done = Math.max(0, Math.round(input.roadmapDone || 0));
  const total = Math.max(0, Math.round(input.roadmapTotal || 0));
  const roadmapPct = total > 0 ? computeRatioRingPercent(done, total) : 0;

  const pitfalls = Math.max(0, Math.round(input.pitfallCardsCount || 0));
  const pitfallsPct = pitfalls > 0 ? computeRatioRingPercent(pitfalls, 20) : 0;

  return [
    {
      id: 'coding-ring-focus',
      label: '今日专注',
      shortLabel: '专注',
      icon: 'code',
      centerText: `${focused}m`,
      subText: `${focused}/${target}m`,
      percent: focusPct,
      strokeHex: RING_PALETTE.coding.stroke,
      trackLightHex: RING_PALETTE.coding.trackLight,
      trackDarkCss: RING_PALETTE.coding.trackDark,
      completed: input.focusCompleted,
      targetSubTab: 'companion',
      ariaLabel: `今日编程专注 ${focused}/${target} 分钟（${focusPct}%），点击进入伴学开工`,
    },
    {
      id: 'coding-ring-notes',
      label: '微笔记',
      shortLabel: '笔记',
      icon: 'note',
      centerText: `${notes}`,
      subText: notes > 0 ? `${notes} 条待打包` : '随手记卡点',
      percent: notesPct,
      strokeHex: RING_PALETTE.reading.stroke,
      trackLightHex: RING_PALETTE.reading.trackLight,
      trackDarkCss: RING_PALETTE.reading.trackDark,
      targetSubTab: 'notes',
      ariaLabel: `微笔记 ${notes} 条，点击进入微笔记流`,
    },
    {
      id: 'coding-ring-roadmap',
      label: '路线图节点',
      shortLabel: '路线图',
      icon: 'compass',
      centerText: total > 0 ? `${done}/${total}` : '0',
      subText: total > 0 ? `通关 ${roadmapPct}%` : '去规划路线',
      percent: roadmapPct,
      strokeHex: RING_PALETTE.english.stroke,
      trackLightHex: RING_PALETTE.english.trackLight,
      trackDarkCss: RING_PALETTE.english.trackDark,
      completed: total > 0 && done === total,
      targetSubTab: 'roadmap',
      ariaLabel: `编程路线图：已通关 ${done}/${total} 个节点（${roadmapPct}%），点击进入路线图`,
    },
    {
      id: 'coding-ring-museum',
      label: '踩坑图鉴',
      shortLabel: '图鉴',
      icon: 'bug',
      centerText: `${pitfalls}`,
      subText: pitfalls > 0 ? `${pitfalls} 张排雷卡` : '待沉淀',
      percent: pitfallsPct,
      strokeHex: RING_PALETTE.fitness.stroke,
      trackLightHex: RING_PALETTE.fitness.trackLight,
      trackDarkCss: RING_PALETTE.fitness.trackDark,
      targetSubTab: 'museum',
      ariaLabel: `踩坑图鉴：共 ${pitfalls} 条记录，点击直达踩坑图鉴`,
    },
  ];
}

export function computeReadingRings(input: {
  focusedMinutes: number;
  targetMinutes: number;
  focusCompleted: boolean;
  activeBookPercent: number;
  readingBooksCount: number;
  inboxCount: number;
  modelsCount: number;
}): [
  PillarRingMetricSpec,
  PillarRingMetricSpec,
  PillarRingMetricSpec,
  PillarRingMetricSpec,
] {
  const focused = Math.max(0, Math.round(input.focusedMinutes || 0));
  const target = Math.max(1, Math.round(input.targetMinutes || 60));
  const focusPct = computeRatioRingPercent(focused, target, input.focusCompleted);

  const bookPct = clampRingPercent(input.activeBookPercent || 0);
  const readingCount = Math.max(0, Math.round(input.readingBooksCount || 0));
  const inbox = Math.max(0, Math.round(input.inboxCount || 0));
  const models = Math.max(0, Math.round(input.modelsCount || 0));

  return [
    {
      id: 'reading-ring-focus',
      label: '今日专注',
      shortLabel: '专注',
      icon: 'book',
      centerText: `${focused}m`,
      subText: `${focused}/${target}m`,
      percent: focusPct,
      strokeHex: RING_PALETTE.reading.stroke,
      trackLightHex: RING_PALETTE.reading.trackLight,
      trackDarkCss: RING_PALETTE.reading.trackDark,
      completed: input.focusCompleted,
      targetSubTab: 'today',
      ariaLabel: `今日阅读专注 ${focused}/${target} 分钟（${focusPct}%），点击进入今日推进`,
    },
    {
      id: 'reading-ring-book',
      label: '在读书籍',
      shortLabel: '在读',
      icon: 'shelf',
      centerText: readingCount > 0 ? `${bookPct}%` : '0',
      subText: readingCount > 0 ? `${readingCount} 本在读` : '添第 1 本书',
      percent: readingCount > 0 ? Math.max(10, bookPct) : 0,
      strokeHex: RING_PALETTE.fitness.stroke,
      trackLightHex: RING_PALETTE.fitness.trackLight,
      trackDarkCss: RING_PALETTE.fitness.trackDark,
      completed: readingCount > 0 && bookPct >= 100,
      targetSubTab: 'toc',
      ariaLabel: `在读书籍 ${readingCount} 本，当前进度 ${bookPct}%，点击进入目录伴读`,
    },
    {
      id: 'reading-ring-inbox',
      label: '闪记金句',
      shortLabel: '闪记',
      icon: 'spark',
      centerText: `${inbox}`,
      subText: inbox > 0 ? `${inbox} 条待深挖` : '灵感清空',
      percent: inbox > 0 ? computeRatioRingPercent(inbox, 8) : 0,
      strokeHex: RING_PALETTE.english.stroke,
      trackLightHex: RING_PALETTE.english.trackLight,
      trackDarkCss: RING_PALETTE.english.trackDark,
      targetSubTab: 'shelf',
      ariaLabel: `闪记金句箱：${inbox} 条待挖，点击进入闪记箱`,
    },
    {
      id: 'reading-ring-models',
      label: '思维模型',
      shortLabel: '模型',
      icon: 'prism',
      centerText: `${models}`,
      subText: models > 0 ? `已沉淀 ${models} 枚` : '待提纯',
      percent: models > 0 ? computeRatioRingPercent(models, 12) : 0,
      strokeHex: RING_PALETTE.coding.stroke,
      trackLightHex: RING_PALETTE.coding.trackLight,
      trackDarkCss: RING_PALETTE.coding.trackDark,
      targetSubTab: 'shelf',
      ariaLabel: `思维模型墙：已沉淀 ${models} 枚模型，点击直达思维模型墙`,
    },
  ];
}

export function computeFitnessRings(input: {
  todaySets: number;
  targetSets?: number;
  exerciseLibraryCount: number;
  prCount: number;
  supplementsTaken: number;
}): [
  PillarRingMetricSpec,
  PillarRingMetricSpec,
  PillarRingMetricSpec,
  PillarRingMetricSpec,
] {
  const sets = Math.max(0, Math.round(input.todaySets || 0));
  const targetSets = Math.max(1, Math.round(input.targetSets || 12));
  const setsPct = computeRatioRingPercent(sets, targetSets);

  const libCount = Math.max(1, Math.round(input.exerciseLibraryCount || 50));
  const prCount = Math.max(0, Math.round(input.prCount || 0));
  const supps = Math.max(0, Math.min(2, Math.round(input.supplementsTaken || 0)));
  const suppsPct = computeRatioRingPercent(supps, 2, supps >= 2);

  return [
    {
      id: 'fitness-ring-sets',
      label: '今日组数',
      shortLabel: '今日组',
      icon: 'dumbbell',
      centerText: `${sets}`,
      subText: sets > 0 ? `${sets}/${targetSets} 组` : '记1组达标',
      percent: setsPct,
      strokeHex: RING_PALETTE.fitness.stroke,
      trackLightHex: RING_PALETTE.fitness.trackLight,
      trackDarkCss: RING_PALETTE.fitness.trackDark,
      completed: sets >= targetSets,
      targetSubTab: 'workout',
      ariaLabel: `今日训练组数 ${sets} 组（目标 ${targetSets} 组），点击回到今日开练`,
    },
    {
      id: 'fitness-ring-library',
      label: '动作百科',
      shortLabel: '百科',
      icon: 'muscle',
      centerText: `${libCount}`,
      subText: '6 肌群解剖',
      percent: 100,
      strokeHex: RING_PALETTE.english.stroke,
      trackLightHex: RING_PALETTE.english.trackLight,
      trackDarkCss: RING_PALETTE.english.trackDark,
      targetSubTab: 'library',
      ariaLabel: `动作百科：收录 ${libCount} 个标准动作，点击进入动作百科`,
    },
    {
      id: 'fitness-ring-pr',
      label: 'PR 纪录',
      shortLabel: 'PR',
      icon: 'trophy',
      centerText: `${prCount}`,
      subText: prCount > 0 ? `${prCount} 项 1RM` : '待破纪录',
      percent: prCount > 0 ? computeRatioRingPercent(prCount, 8) : 0,
      strokeHex: RING_PALETTE.reading.stroke,
      trackLightHex: RING_PALETTE.reading.trackLight,
      trackDarkCss: RING_PALETTE.reading.trackDark,
      targetSubTab: 'report',
      ariaLabel: `力量 PR 纪录 ${prCount} 项，点击直达训练战报`,
    },
    {
      id: 'fitness-ring-supps',
      label: '补剂打卡',
      shortLabel: '补剂',
      icon: 'bottle',
      centerText: `${supps}/2`,
      subText: supps >= 2 ? '双补剂达成' : '蛋白/肌酸',
      percent: suppsPct,
      strokeHex: RING_PALETTE.coding.stroke,
      trackLightHex: RING_PALETTE.coding.trackLight,
      trackDarkCss: RING_PALETTE.coding.trackDark,
      completed: supps >= 2,
      ariaLabel: `补剂打卡 ${supps}/2（蛋白粉与肌酸），点击快捷打卡`,
    },
  ];
}

export function computeVaultRings(input: {
  dueCount: number;
  archiveTotal: number;
  weeklyAddedCount: number;
  weeklyFocusMinutes: number;
}): [
  PillarRingMetricSpec,
  PillarRingMetricSpec,
  PillarRingMetricSpec,
  PillarRingMetricSpec,
] {
  const due = Math.max(0, Math.round(input.dueCount || 0));
  const total = Math.max(0, Math.round(input.archiveTotal || 0));
  const added = Math.max(0, Math.round(input.weeklyAddedCount || 0));
  const weeklyMins = Math.max(0, Math.round(input.weeklyFocusMinutes || 0));

  const duePct =
    due > 0
      ? clampRingPercent(Math.min(100, Math.max(18, (due / Math.max(due, 10)) * 100)))
      : total > 0
        ? 100
        : 0;
  const weeklyHoursText =
    weeklyMins >= 60
      ? `${(Math.round((weeklyMins / 60) * 10) / 10).toFixed(1)}h`
      : `${weeklyMins}m`;

  return [
    {
      id: 'vault-ring-due',
      label: '今日待复习',
      shortLabel: '待复习',
      icon: 'due',
      centerText: `${due}`,
      subText: due > 0 ? `${due} 张到期` : '今日已清',
      percent: duePct,
      strokeHex: due > 0 ? RING_PALETTE.fitness.stroke : RING_PALETTE.coding.stroke,
      trackLightHex:
        due > 0
          ? RING_PALETTE.fitness.trackLight
          : RING_PALETTE.coding.trackLight,
      trackDarkCss:
        due > 0 ? RING_PALETTE.fitness.trackDark : RING_PALETTE.coding.trackDark,
      completed: total > 0 && due === 0,
      targetSubTab: 'due',
      ariaLabel: `今日待复习 ${due} 张卡片，点击回到待复习视图`,
    },
    {
      id: 'vault-ring-archive',
      label: '档案总数',
      shortLabel: '总档案',
      icon: 'archive',
      centerText: `${total}`,
      subText: total > 0 ? '全站可检索' : '暂未入库',
      percent: total > 0 ? computeRatioRingPercent(total, 50) : 0,
      strokeHex: RING_PALETTE.english.stroke,
      trackLightHex: RING_PALETTE.english.trackLight,
      trackDarkCss: RING_PALETTE.english.trackDark,
      targetSubTab: 'archive',
      ariaLabel: `复利档案总数 ${total} 条，点击进入全部档案检索`,
    },
    {
      id: 'vault-ring-weekly-added',
      label: '本周新增',
      shortLabel: '本周新',
      icon: 'quill',
      centerText: `${added}`,
      subText: added > 0 ? `近7天 +${added}` : '记一条沉淀',
      percent: added > 0 ? computeRatioRingPercent(added, 7) : 0,
      strokeHex: RING_PALETTE.coding.stroke,
      trackLightHex: RING_PALETTE.coding.trackLight,
      trackDarkCss: RING_PALETTE.coding.trackDark,
      targetSubTab: 'archive',
      ariaLabel: `本周新增 ${added} 条复利档案，点击查看全部档案`,
    },
    {
      id: 'vault-ring-weekly',
      label: '周复盘透视',
      shortLabel: '周复盘',
      icon: 'chart',
      centerText: weeklyHoursText,
      subText: '14日环比',
      percent: weeklyMins > 0 ? computeRatioRingPercent(weeklyMins, 600) : 15,
      strokeHex: RING_PALETTE.reading.stroke,
      trackLightHex: RING_PALETTE.reading.trackLight,
      trackDarkCss: RING_PALETTE.reading.trackDark,
      targetSubTab: 'weekly',
      ariaLabel: `14 日周复盘透视：本周专注 ${weeklyHoursText}，点击切到周复盘视图`,
    },
  ];
}

// ============================================================================
// Declarative Bento Card Blueprints for All 5 Inner Pages
// ============================================================================

export type InnerPageKey = 'english' | 'coding' | 'reading' | 'fitness' | 'vault';

export interface V12BentoBlueprint<TSubTab extends string = string> {
  id: string;
  title: string;
  defaultSubtitle: string;
  tone: PastelBentoTone;
  iconSrc: string;
  targetSubTab: TSubTab;
  defaultBadgeTone?: BadgeTone;
}

export const V12_PAGE_BENTO_BLUEPRINTS: {
  english: readonly V12BentoBlueprint<EnglishSubTab>[];
  coding: readonly V12BentoBlueprint<CodingSubTab>[];
  reading: readonly V12BentoBlueprint<ReadingSubTab>[];
  fitness: readonly V12BentoBlueprint<FitnessSubTab>[];
  vault: readonly V12BentoBlueprint<VaultSubTab>[];
} = {
  english: [
    {
      id: 'english-bento-decks',
      title: '4 主题词库 & SRS',
      defaultSubtitle: '四级 / 技术 / 地道 / 日常 5 阶遗忘阶梯',
      tone: 'sky',
      iconSrc: '/images/v11/pillar-english.webp',
      targetSubTab: 'mining',
    },
    {
      id: 'english-bento-lab',
      title: 'CET-4 Lab 精学区',
      defaultSubtitle: '听读挖词直达与实验区 JSON 词卡导入',
      tone: 'sky',
      iconSrc: V12_ASSETS.iconLabFlask,
      targetSubTab: 'lab',
    },
    {
      id: 'english-bento-builder',
      title: '跨词库抽词造句',
      defaultSubtitle: '4 池混抽高价值表达，生成 AI 语境拷问',
      tone: 'cream',
      iconSrc: V13_ASSETS.iconEngDice,
      targetSubTab: 'mining',
    },
    {
      id: 'english-bento-table',
      title: '词表管理 & Anki',
      defaultSubtitle: '按词池与记忆阶梯检索，导出 Anki CSV',
      tone: 'sage',
      iconSrc: V13_ASSETS.iconEngCards,
      targetSubTab: 'mining',
    },
  ],
  coding: [
    {
      id: 'coding-bento-roadmap',
      title: '闯关路线图',
      defaultSubtitle: '阶段课题地图、里程碑通关与 2m 开工',
      tone: 'sage',
      iconSrc: V12_ASSETS.iconPitfallShield,
      targetSubTab: 'roadmap',
    },
    {
      id: 'coding-bento-museum',
      title: '代码踩坑图鉴',
      defaultSubtitle: '按技术栈与高频标签秒查历史排雷卡',
      tone: 'sage',
      iconSrc: V13_ASSETS.iconCodeBug,
      targetSubTab: 'museum',
    },
    {
      id: 'coding-bento-notes',
      title: '3 秒微笔记 & 打包',
      defaultSubtitle: '随时记卡点与报错，收尾打包给 AI 复盘',
      tone: 'cream',
      iconSrc: '/images/v11/pillar-coding.webp',
      targetSubTab: 'notes',
    },
    {
      id: 'coding-bento-history',
      title: '历史记录补录',
      defaultSubtitle: '批量导入过往 AI 编程复盘，点亮路线图',
      tone: 'sky',
      iconSrc: V13_ASSETS.iconCodeArchive,
      targetSubTab: 'companion',
    },
  ],
  reading: [
    {
      id: 'reading-bento-toc',
      title: '目录地图 & 伴读',
      defaultSubtitle: 'AI 10 秒梳理全书目录，页码自动命中章节',
      tone: 'cream',
      iconSrc: '/images/v11/pillar-reading.webp',
      targetSubTab: 'toc',
    },
    {
      id: 'reading-bento-shelf',
      title: '在读书架',
      defaultSubtitle: '实体书脊进度条、章节速记与完读归档',
      tone: 'peach',
      iconSrc: V13_ASSETS.iconReadShelf,
      targetSubTab: 'shelf',
    },
    {
      id: 'reading-bento-inbox',
      title: '闪记金句箱',
      defaultSubtitle: '随手记金句与推文，批量打包深挖提纯',
      tone: 'cream',
      iconSrc: V12_ASSETS.iconReadingSpark,
      targetSubTab: 'shelf',
    },
    {
      id: 'reading-bento-models',
      title: '思维模型墙',
      defaultSubtitle: '沉淀核心因果机制、反例边界与迁移场景',
      tone: 'sage',
      iconSrc: V13_ASSETS.iconReadPrism,
      targetSubTab: 'shelf',
    },
  ],
  fitness: [
    {
      id: 'fitness-bento-report',
      title: 'PR 战报 & 肌群热力',
      defaultSubtitle: '今日总容量、7 日分化轮换与负荷热力舱',
      tone: 'peach',
      iconSrc: V12_ASSETS.iconTrophyPr,
      targetSubTab: 'report',
    },
    {
      id: 'fitness-bento-library',
      title: '50 动作百科',
      defaultSubtitle: '6 大肌群交互解剖图与标准动作要领',
      tone: 'cream',
      iconSrc: '/images/v11/pillar-fitness.webp',
      targetSubTab: 'library',
    },
    {
      id: 'fitness-bento-pr',
      title: 'PR 殿堂 & 体测补剂',
      defaultSubtitle: 'Epley 1RM 排行榜、30 日体重趋势与补剂',
      tone: 'sage',
      iconSrc: V13_ASSETS.iconFitBottle,
      targetSubTab: 'library',
    },
  ],
  vault: [
    {
      id: 'vault-bento-archive',
      title: '全部档案检索',
      defaultSubtitle: '按支柱、标签与日期回放全部复利卡片 (⌘J)',
      tone: 'indigo',
      iconSrc: V13_ASSETS.iconVaultSearch,
      targetSubTab: 'archive',
    },
    {
      id: 'vault-bento-weekly',
      title: '14 日周复盘透视',
      defaultSubtitle: '四支柱环比诊断、里程碑与 AI 深度复盘',
      tone: 'sage',
      iconSrc: V13_ASSETS.iconVaultChart,
      targetSubTab: 'weekly',
    },
    {
      id: 'vault-bento-new',
      title: '记一条知识卡片',
      defaultSubtitle: '3 秒直记灵感或粘贴 AI 结账 JSON 入库',
      tone: 'cream',
      iconSrc: V13_ASSETS.iconVaultQuill,
      targetSubTab: 'due',
    },
  ],
} as const;

export function validateBentoBlueprints(
  blueprints: Record<InnerPageKey, readonly V12BentoBlueprint[]> = V12_PAGE_BENTO_BLUEPRINTS,
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const pages: InnerPageKey[] = [
    'english',
    'coding',
    'reading',
    'fitness',
    'vault',
  ];
  for (const page of pages) {
    const items = blueprints[page] ?? [];
    if (items.length < 3) {
      errors.push(`${page}: expected >= 3 bento cards, got ${items.length}`);
    }
    const seenIds = new Set<string>();
    const seenIcons = new Set<string>();
    const allowed = VALID_SUBTABS[page] as readonly string[];
    for (const item of items) {
      if (seenIds.has(item.id)) {
        errors.push(`${page}: duplicate bento id ${item.id}`);
      }
      seenIds.add(item.id);
      if (!item.iconSrc || seenIcons.has(item.iconSrc)) {
        errors.push(
          `${page}: duplicate bento iconSrc "${item.iconSrc}" on ${item.id}`,
        );
      }
      seenIcons.add(item.iconSrc);
      if (!allowed.includes(item.targetSubTab)) {
        errors.push(
          `${page}: invalid targetSubTab "${item.targetSubTab}" on ${item.id}`,
        );
      }
    }
  }
  return { valid: errors.length === 0, errors };
}
