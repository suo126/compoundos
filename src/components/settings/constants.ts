import { Database, Link2, Target, Timer } from 'lucide-react';
import type {
  DailyCorePillar,
  DailyTargets,
  SettingsSectionTab,
  SyncChannel,
} from '@/types/compound';

export const SECTION_TABS: ReadonlyArray<{
  id: SettingsSectionTab;
  label: string;
  shortLabel: string;
  desc: string;
  icon: typeof Target;
}> = [
  {
    id: 'targets',
    label: '目标与规则',
    shortLabel: '目标规则',
    desc: '每日四支柱时长配比、健身分化与英语默认参数',
    icon: Target,
  },
  {
    id: 'focus',
    label: '专注与外链',
    shortLabel: '专注外链',
    desc: '各支柱番茄钟时长、和弦铃声震动与工作台快捷外链',
    icon: Timer,
  },
  {
    id: 'integrations',
    label: '同步与连接',
    shortLabel: '同步诊断',
    desc: 'Supabase / Notion / Google / n8n 连通诊断与变量速查',
    icon: Link2,
  },
  {
    id: 'data',
    label: '数据与安全',
    shortLabel: '数据安全',
    desc: 'JSON 全量快照备份、Anki 导出、缓存维护与 PIN 会话锁',
    icon: Database,
  },
] as const;

export const TARGET_TEMPLATES: ReadonlyArray<{
  id: string;
  label: string;
  subtitle: string;
  targets: DailyTargets;
}> = [
  {
    id: 'light',
    label: '轻量维持 · 2h/天',
    subtitle: '各 30m',
    targets: { english: 30, coding: 30, reading: 30, fitness: 30 },
  },
  {
    id: 'balanced',
    label: '标准复利 · 4h/天',
    subtitle: '各 60m',
    targets: { english: 60, coding: 60, reading: 60, fitness: 60 },
  },
  {
    id: 'builder',
    label: '工程冲刺 · 4.5h/天',
    subtitle: '编程 90m',
    targets: { english: 45, coding: 90, reading: 45, fitness: 90 },
  },
];

export const REST_SECOND_PRESETS = [60, 90, 120, 180] as const;
export const WEEKLY_MUSCLE_SETS_PRESETS = [8, 12, 16] as const;
export const DRAW_COUNT_PRESETS: ReadonlyArray<4 | 6 | 8> = [4, 6, 8];

export const PILLAR_BAR_COLORS: Record<DailyCorePillar, string> = {
  english: 'bg-sky-accent',
  coding: 'bg-violet-accent',
  reading: 'bg-amber-accent',
  fitness: 'bg-mint-accent',
};

export interface IntegrationChannelMeta {
  id: 'supabase' | SyncChannel;
  name: string;
  envKeys: string;
  desc: string;
}

export const INTEGRATION_CHANNELS: readonly IntegrationChannelMeta[] = [
  {
    id: 'supabase',
    name: 'Supabase 核心数据库',
    envKeys: 'SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY',
    desc: '持久化四大支柱专注记录、战利品流水、分池词卡、路线图、书架与力量训练日志。',
  },
  {
    id: 'notion',
    name: 'Notion 知识卡片与盲盒库',
    envKeys: 'NOTION_TOKEN + NOTION_DATABASE_ID',
    desc: '结账卡片自动写入数据库，并按 1/3/7/14/30 天间隔驱动首页「3 分钟旧知盲盒」。',
  },
  {
    id: 'sheets',
    name: 'Google Sheets 双表流水账',
    envKeys: 'GOOGLE_CLIENT_EMAIL + GOOGLE_PRIVATE_KEY + GOOGLE_SHEET_ID',
    desc: '每次结账并发追加至 Daily_Logs 流水表与 Knowledge_Index 镜像索引表。',
  },
  {
    id: 'docs',
    name: 'Google Docs 月度冷存档',
    envKeys: 'GOOGLE_DOCS_FOLDER_ID',
    desc: '按月自动创建或追加至「CompoundOS_冷存档_YYYY-MM」文档，归档完整 Markdown 笔记。',
  },
  {
    id: 'n8n',
    name: 'n8n 自动化 Webhook',
    envKeys: 'N8N_WEBHOOK_URL',
    desc: '结账完成后异步推送标准 JSON 载荷，可串联 Telegram / 飞书 / 邮件推送工作流。',
  },
];

export interface ChannelBadge {
  label: string;
  tone: 'ok' | 'warn' | 'err' | 'muted';
  detail?: string | null;
}

export interface RestorePreviewState {
  fileName: string;
  totalRows: number;
  counts: Record<string, number>;
  rawData: Record<string, unknown>;
  clientPreferences?: unknown;
  clientDailyTargets?: DailyTargets;
  clientEnglishSiteUrl?: string;
}

export function normalizeOptionalUrlForCheck(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (
    /^[a-zA-Z][a-zA-Z\d+\-.]*:(?!\d+(?:[/?#]|$))/.test(trimmed) &&
    !/^https?:\/\//i.test(trimmed)
  ) {
    return trimmed;
  }
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export function clampTargetMinutes(raw: string, fallback: number): number {
  const num = Number(raw);
  if (!raw.trim() || !Number.isFinite(num)) return fallback;
  return Math.max(5, Math.min(300, Math.round(num)));
}

export function clampFocusMinutes(raw: string, fallback: number): number {
  const num = Number(raw);
  if (!raw.trim() || !Number.isFinite(num)) return fallback;
  return Math.max(5, Math.min(240, Math.round(num)));
}

export function clampQuickWords(raw: string, fallback: number): number {
  const num = Number(raw);
  if (!raw.trim() || !Number.isFinite(num)) return fallback;
  return Math.max(5, Math.min(5000, Math.round(num)));
}

export function clampQuickMinutes(raw: string, fallback: number): number {
  const num = Number(raw);
  if (!raw.trim() || !Number.isFinite(num)) return fallback;
  return Math.max(5, Math.min(300, Math.round(num)));
}
