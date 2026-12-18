/**
 * CompoundOS V1.0 MVP — 前后端共享契约定义
 *
 * 本文件作为后端 Agent 与前端 Agent 并行开发的唯一类型真相源（Single Source of Truth）。
 * 所有 API 路由入参/出参、Gemini 结账协议 JSON 结构、数据库记录模型及同步状态均严格遵循此契约。
 */

// ============================================================================
// 1. 核心领域枚举与常量
// ============================================================================

/**
 * 知识与成长五大支柱类型：
 * - english / coding / reading / fitness：四大每日固定支柱（默认目标：各 60 分钟/天，健身 60m+）
 * - thinking：归入推文与思维卡片标签，用于记录碎片思考与推文提纯战利品
 */
export type Pillar = 'english' | 'coding' | 'reading' | 'thinking' | 'fitness';

/** 每日固定追踪目标的四大核心支柱 */
export type DailyCorePillar = 'english' | 'coding' | 'reading' | 'fitness';

export const ALL_PILLARS: readonly Pillar[] = [
  'english',
  'coding',
  'reading',
  'thinking',
  'fitness',
] as const;

export const DAILY_CORE_PILLARS: readonly DailyCorePillar[] = [
  'english',
  'coding',
  'reading',
  'fitness',
] as const;

/** 每日核心支柱目标时长配置（单位：分钟） */
export type DailyTargets = Record<DailyCorePillar, number>;

export const DEFAULT_DAILY_TARGETS: DailyTargets = {
  english: 60,
  coding: 60,
  reading: 60,
  fitness: 60,
};

/** 结账内容来源类型 */
export type CheckoutSourceType =
  | 'english'
  | 'coding'
  | 'reading'
  | 'tweet'
  | 'fitness'
  | 'quick_loot'
  | 'other';

export const CHECKOUT_SOURCE_TYPES: readonly CheckoutSourceType[] = [
  'english',
  'coding',
  'reading',
  'tweet',
  'fitness',
  'quick_loot',
  'other',
] as const;

/** 提示词模板标识 */
export type PromptTemplateId =
  | 'english'
  | 'coding'
  | 'reading'
  | 'tweet'
  | 'checkout_only';

// ============================================================================
// 2. Gemini 结账协议标准 JSON 结构
// ============================================================================

/**
 * 当用户向 Gemini 发送「结账」指令时，Gemini 必须仅输出的纯 JSON 对象结构。
 * 同时也是 `POST /api/checkout` 标准化落库与四路同步的核心载荷。
 */
export interface CheckoutPayload {
  /** 本次学习/复利卡片的精炼标题（建议 8~40 字） */
  title: string;
  /** 所属支柱 */
  pillar: Pillar;
  /** 核心收获/反直觉洞察列表（建议 3~5 条，每条一句硬核结论） */
  takeaways: string[];
  /** 具体可迁移的行动或应用场景（何时何地怎么用） */
  action_scenario: string;
  /** 用于 1/3/7/14/30 天后盲盒抽检的主动回忆测试题（禁止给答案） */
  review_question: string;
  /** 一句话战利品小票摘要（用于今日战利品流展示，建议 <= 80 字） */
  loot_summary: string;
  /** 检索标签（建议 2~5 个简短关键词） */
  tags: string[];
  /** 来源模式 */
  source_type: CheckoutSourceType;
  /** 完整复盘笔记（Markdown 格式，包含纠错对比、根因剖析、反例边界等） */
  full_notes: string;
}

// ============================================================================
// 3. 四路同步状态模型（Notion / Google Sheets / Google Docs / n8n）
// ============================================================================

export type SyncChannel = 'notion' | 'sheets' | 'docs' | 'n8n';

export type SyncChannelState = 'ok' | 'skipped' | 'error';

export interface SyncChannelResult {
  /** 通道执行状态：成功 / 因未配置跳过 / 失败 */
  status: SyncChannelState;
  /** 当 status === 'error' 或 'skipped' 时的简短可读摘要 */
  error?: string | null;
  /** 可选外部引用（如 Notion 页面 URL、Google Doc URL 或 Sheet 行号） */
  ref?: string | null;
}

export interface SyncStatus {
  notion: SyncChannelResult;
  sheets: SyncChannelResult;
  docs: SyncChannelResult;
  n8n: SyncChannelResult;
}

// ============================================================================
// 4. 数据库表记录模型（与 supabase/schema.sql 严格一一对应）
// ============================================================================

export interface FocusSessionRecord {
  id: string;
  pillar: Pillar;
  duration_minutes: number;
  xp_earned: number;
  /** ISO-8601 UTC 时间戳 */
  created_at: string;
}

export interface DailyLogRecord {
  id: string;
  /** YYYY-MM-DD 格式日期 */
  log_date: string;
  pillar: Pillar;
  title: string;
  loot_summary: string;
  xp_earned: number;
  notion_url: string | null;
  doc_ref: string | null;
  raw_payload: CheckoutPayload | Record<string, unknown> | null;
  /** ISO-8601 UTC 时间戳 */
  created_at: string;
}

export interface VocabQueueRecord {
  id: string;
  word: string;
  note: string | null;
  practiced: boolean;
  /** ISO-8601 UTC 时间戳 */
  created_at: string;
}

export interface AppSettingRecord {
  key: string;
  value: string;
  updated_at: string;
}

export interface UserStatsRecord {
  id: number;
  total_xp: number;
  current_streak: number;
  best_streak: number;
  shield_remaining: number;
  /** YYYY-MM-DD 格式日期，最近一次达成全支柱完美日 */
  last_perfect_date: string | null;
  updated_at: string;
}

// ============================================================================
// 5. 通用 API 错误响应结构
// ============================================================================

export interface ApiErrorResponse {
  ok: false;
  error: string;
  /** 可选机器可读错误码，例如 'UNAUTHORIZED' | 'VALIDATION_ERROR' | 'INTERNAL_ERROR' */
  code?: string;
  /** 可选字段级校验错误详情（如 Zod flatten 结果） */
  details?: unknown;
}

// ============================================================================
// 6. GET /api/dashboard
// ============================================================================

export interface PillarDailyProgress {
  pillar: DailyCorePillar;
  /** 今日累计专注分钟数 */
  focused_minutes: number;
  /** 今日目标分钟数（来自 app_settings.daily_targets_json） */
  target_minutes: number;
  /** 完成度百分比（0~100，封顶 100 用于进度条显示） */
  completion_percent: number;
  /** 是否达到今日目标（focused_minutes >= target_minutes） */
  completed: boolean;
  /** 今日该支柱产生的战利品/结账条数 */
  logs_count: number;
}

export interface DashboardUserStats {
  total_xp: number;
  level: number;
  /** 当前等级内已积累的 XP */
  current_level_xp: number;
  /** 升至下一级所需 XP 总量 */
  next_level_xp: number;
  current_streak: number;
  best_streak: number;
  /** 剩余连胜护盾数量 */
  shield_remaining: number;
  /** 是否持有可用护盾（shield_remaining > 0） */
  shield_active: boolean;
  /** 最近一次全支柱达标日期（YYYY-MM-DD） */
  last_perfect_date: string | null;
}

export interface TodayLootReceipt {
  id: string;
  log_date: string;
  pillar: Pillar;
  title: string;
  loot_summary: string;
  xp_earned: number;
  notion_url: string | null;
  doc_ref: string | null;
  created_at: string;
}

export interface HeatmapDay {
  /** YYYY-MM-DD */
  date: string;
  total_minutes: number;
  xp_earned: number;
  logs_count: number;
  /** 热力等级：0=无活动，1=轻度，2=中度，3=高强度，4=完美日 */
  level: 0 | 1 | 2 | 3 | 4;
}

export interface WeeklyPillarDay {
  /** YYYY-MM-DD */
  date: string;
  english: number;
  coding: number;
  reading: number;
  thinking: number;
  fitness: number;
  total_minutes: number;
}

export interface DashboardResponse {
  ok: true;
  /** 今日日期（YYYY-MM-DD） */
  date: string;
  /** 今日四大固定支柱完成度与专注分钟 */
  pillars: Record<DailyCorePillar, PillarDailyProgress>;
  /** 今日总进度百分比（0~100，四大支柱完成度加权/均值） */
  overall_progress_percent: number;
  /** 用户总 XP、等级、连胜天数与护盾状态 */
  stats: DashboardUserStats;
  /** 今日战利品小票数组（按时间倒序） */
  today_loot: TodayLootReceipt[];
  /** 近 90 天热力图数据（按日期升序，共 90 项） */
  heatmap_90d: HeatmapDay[];
  /** 近 7 天每日各支柱专注分钟分布（按日期升序，共 7 项） */
  weekly_pillar_distribution: WeeklyPillarDay[];
  /** 近 7 天各支柱累计专注分钟汇总 */
  weekly_pillar_totals: Record<Pillar, number>;
  /** 当前配置的英语学习网站 URL */
  english_site_url: string;
  /** 待练生词队列数量（practiced = false） */
  pending_vocab_count: number;
}

// ============================================================================
// 7. POST /api/pomodoro
// ============================================================================

export interface PomodoroRequest {
  pillar: Pillar;
  /** 专注时长（分钟，正整数，建议范围 1~240） */
  duration_minutes: number;
  /** 番茄钟开始时间（ISO-8601 字符串） */
  started_at: string;
  /** 番茄钟完成时间（ISO-8601 字符串） */
  completed_at: string;
}

export interface PomodoroResponse {
  ok: true;
  session: FocusSessionRecord;
  xp_earned: number;
  total_xp: number;
  level: number;
  /** 本次提交后该支柱今日累计专注分钟 */
  pillar_today_minutes: number;
}

// ============================================================================
// 8. POST /api/checkout
// ============================================================================

/**
 * Gemini 结账模式入参：
 * 前端可直接传原始文本 `raw_json`（允许带 ```json 代码块围栏），
 * 或传前端已预解析的 `payload`。二者至少提供其一；若同时提供则优先使用 `payload`。
 */
export interface GeminiJsonCheckoutRequest {
  mode: 'gemini_json';
  /** Gemini 原始输出字符串（后端会自动剥离 Markdown 代码块并校验） */
  raw_json?: string;
  /** 已解析的结构化 CheckoutPayload */
  payload?: CheckoutPayload;
  /** 可选：附带计入的专注时长（分钟） */
  duration_minutes?: number;
  /** 可选：指定记账日期（YYYY-MM-DD，默认当天） */
  log_date?: string;
  /** 可选：本次英语学习已练完的生词 ID 列表，后端将自动标记 practiced = true */
  practiced_vocab_ids?: string[];
}

/**
 * 手机极速打卡模式入参（无需走 Gemini，适合健身/碎片灵感秒记）
 */
export interface QuickLootCheckoutRequest {
  mode: 'quick_loot';
  pillar: Pillar;
  title: string;
  loot_summary: string;
  /** 可选：顺带记录的专注/运动时长（分钟，如健身 60 分钟） */
  duration_minutes?: number;
  /** 可选标签 */
  tags?: string[];
  /** 可选补充笔记 */
  notes?: string;
  /** 可选：指定记账日期（YYYY-MM-DD，默认当天） */
  log_date?: string;
}

export type CheckoutRequest =
  | GeminiJsonCheckoutRequest
  | QuickLootCheckoutRequest;

export interface CheckoutResponse {
  ok: true;
  /** 写入 Supabase daily_logs 的完整记录 */
  log: DailyLogRecord;
  /** 标准化后的结账载荷 */
  payload: CheckoutPayload;
  xp_earned: number;
  total_xp: number;
  level: number;
  current_streak: number;
  /** Notion / Google Sheets / Google Docs / n8n 四路同步结果 */
  sync_status: SyncStatus;
}

// ============================================================================
// 9. GET /api/reviews & PATCH /api/reviews
// ============================================================================

export type ReviewAction = 'remembered' | 'forgot';

export type ReviewCardSource = 'notion' | 'local';

export interface ReviewCard {
  /** 卡片唯一 ID（Notion Page ID 或 Supabase daily_logs ID） */
  id: string;
  /** 卡片数据来源 */
  source: ReviewCardSource;
  title: string;
  pillar: Pillar;
  /** 盲盒正面：主动回忆考题 */
  review_question: string;
  /** 盲盒背面：核心要点 */
  takeaways: string[];
  /** 盲盒背面：迁移行动场景 */
  action_scenario: string;
  loot_summary: string;
  tags: string[];
  /** 复习间隔阶段（0=1天, 1=3天, 2=7天, 3=14天, 4=30天+） */
  review_stage: number;
  /** 计划复习日期（YYYY-MM-DD） */
  next_review_date: string | null;
  /** 上次复习时间（ISO-8601） */
  last_reviewed_at: string | null;
  notion_url: string | null;
  created_at: string;
}

export interface GetReviewsResponse {
  ok: true;
  /** 今日到期旧知盲盒卡片列表 */
  cards: ReviewCard[];
  due_count: number;
  source: ReviewCardSource | 'empty';
  /** 若外部源未配置或降级时的提示信息 */
  warning?: string | null;
}

export interface PatchReviewRequest {
  /** 待回写的卡片 ID */
  card_id: string;
  /** 用户的自测结果：记住了（推进间隔）或忘了（重置间隔） */
  action: ReviewAction;
  /** 卡片来源（默认 'notion'） */
  source?: ReviewCardSource;
  /** 可选：卡片当前阶段，辅助计算下一复习节点 */
  current_stage?: number;
}

export interface PatchReviewResponse {
  ok: true;
  card_id: string;
  action: ReviewAction;
  new_stage: number;
  /** 更新后的下次复习日期（YYYY-MM-DD） */
  next_review_date: string;
  xp_earned: number;
  total_xp: number;
}

// ============================================================================
// 10. POST /api/vocab/import & GET /api/vocab/import
// ============================================================================

export interface VocabImportItem {
  word: string;
  note?: string | null;
}

/**
 * 生词导入入参：
 * 支持结构化 `items` 数组，或换行分隔的 `raw_text`（例如 `ubiquitous - 无处不在的`）。
 * 二者至少提供其一。
 */
export interface VocabImportRequest {
  items?: VocabImportItem[];
  raw_text?: string;
}

export interface VocabImportResponse {
  ok: true;
  inserted_count: number;
  skipped_count: number;
  items: VocabQueueRecord[];
}

export interface GetVocabQueryParams {
  /** 'false'（默认，仅待练）| 'true'（已练）| 'all'（全部） */
  practiced?: 'true' | 'false' | 'all';
  /** 返回上限，默认 20 */
  limit?: number;
}

export interface GetVocabResponse {
  ok: true;
  items: VocabQueueRecord[];
  pending_count: number;
  total_count: number;
}

// ============================================================================
// 11. GET /api/settings & PATCH /api/settings
// ============================================================================

export interface AppSettings {
  english_site_url: string;
  daily_targets: DailyTargets;
}

export interface GetSettingsResponse {
  ok: true;
  settings: AppSettings;
}

export interface PatchSettingsRequest {
  english_site_url?: string;
  daily_targets?: Partial<DailyTargets>;
}

export interface PatchSettingsResponse {
  ok: true;
  settings: AppSettings;
}

// ============================================================================
// 12. POST /api/auth
// ============================================================================

export interface AuthRequest {
  /** 用户输入的访问 PIN 码（与服务端 APP_ACCESS_PIN 比对） */
  pin: string;
}

export interface AuthResponse {
  ok: true;
  authenticated: boolean;
  /** 可选会话过期时间（ISO-8601） */
  expires_at?: string;
}
