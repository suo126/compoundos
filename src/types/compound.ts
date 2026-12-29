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
  /** 真实专注时长完成度百分比（0~100，按 focused_minutes / target_minutes 封顶 100） */
  completion_percent: number;
  /** 是否达成今日破冰或时长目标（logs_count >= 1 || time_goal_completed，用于连胜与全满贯判定） */
  completed: boolean;
  /** 今日是否已通过至少 1 条复利产出日志完成破冰（logs_count >= 1） */
  icebreaker_completed?: boolean;
  /** 今日是否已通过专注时长达到目标时长（focused_minutes >= target_minutes） */
  time_goal_completed?: boolean;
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
  /** 每日各支柱非计时日志条数（如健身记组、单词快刷、Quick Loot） */
  logs_by_pillar?: Partial<Record<Pillar, number>>;
  /** 当日已达标的核心支柱列表 */
  completed_pillars?: DailyCorePillar[];
  /** 当日健身训练有效组数（可选） */
  fitness_sets?: number;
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
  /** 服务端生效的应用时区（IANA 标识，如 Asia/Singapore / America/Los_Angeles） */
  timezone?: string;
  /** V5 工作台偏好快照（随首屏仪表盘合并下发，免去额外 /api/settings 请求） */
  preferences?: WorkbenchPreferences;
}

// ============================================================================
// 6.5 通用通知语义与三大激励反馈契约（Sprint 1）
// ============================================================================

export type ToastTone = 'success' | 'info' | 'warning' | 'error';

export interface MilestoneFeedbackPayload {
  grand_slam_triggered?: boolean;
  shield_consumed?: boolean;
  shield_remaining?: number;
  level_up?: boolean;
  previous_level?: number;
  level?: number;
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
  grand_slam_triggered?: boolean;
  shield_consumed?: boolean;
  shield_remaining?: number;
  level_up?: boolean;
  previous_level?: number;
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
  /** 可选：显式跳过自动时长提取与 focus_sessions 写入（番茄钟刚结算 / 20 分钟防重窗口） */
  skip_focus_session?: boolean;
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
  /** 可选：显式跳过 focus_sessions 写入（番茄钟刚结算 / 20 分钟防重窗口） */
  skip_focus_session?: boolean;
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
  grand_slam_triggered?: boolean;
  shield_consumed?: boolean;
  shield_remaining?: number;
  level_up?: boolean;
  previous_level?: number;
}

// ============================================================================
// 9. GET /api/reviews & PATCH /api/reviews
// ============================================================================

export type ReviewAction = 'remembered' | 'hard' | 'forgot';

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
  /** 今日到期旧知盲盒卡片列表（截断至 limit） */
  cards: ReviewCard[];
  due_count: number;
  /** 未截断的合并到期总数 */
  total_due_count?: number;
  source: ReviewCardSource | 'empty';
  /** Notion 外部知识库是否已配置（与 local SRS 独立解耦） */
  notion_configured?: boolean;
  /** 仅属于 Notion 通道的异常警告（避免本地数据库报错误归咎于 Notion） */
  notion_warning?: string | null;
  /** 本地可参与 SRS 抽检的知识卡片总数 */
  local_pool_count?: number;
  /** 未来 3 日内将到期的本地卡片数 */
  upcoming_3d_count?: number;
  /** 若外部源未配置或降级时的提示信息 */
  warning?: string | null;
}

export interface PatchReviewRequest {
  /** 待回写的卡片 ID */
  card_id: string;
  /** 用户的自测结果：记住了（推进间隔）/ 忘了（重置间隔）/ enqueue_today（本地卡片立刻排入今日盲盒） */
  action: ReviewAction | 'enqueue_today';
  /** 卡片来源（默认 'notion'） */
  source?: ReviewCardSource;
  /** 可选：卡片当前阶段，辅助计算下一复习节点 */
  current_stage?: number;
}

export interface PatchReviewResponse {
  ok: true;
  card_id: string;
  action: ReviewAction | 'enqueue_today';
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
// 11. GET /api/settings & PATCH /api/settings & Workbench Preferences (V5)
// ============================================================================

export type AiProviderId = 'gemini' | 'chatgpt' | 'claude' | 'deepseek';

export const AI_PROVIDER_IDS: readonly AiProviderId[] = [
  'gemini',
  'chatgpt',
  'claude',
  'deepseek',
] as const;

export type AtomicCueMap = Record<DailyCorePillar, string>;

export type FocusDefaultsByPillar = Record<Pillar, number>;

export type FitnessDefaultScheme = 'bro4' | 'ppl';

export type SettingsSectionTab = 'targets' | 'focus' | 'integrations' | 'data';

export interface WorkbenchPreferences {
  /** 各支柱默认番茄钟专注分钟数 */
  focus_defaults: FocusDefaultsByPillar;
  /** 计时器提示音总开关 */
  timer_sound_enabled: boolean;
  /** 移动端计时结束震动开关 */
  timer_vibration_enabled: boolean;
  /** 健身默认分化体系（四分化 bro4 / 推拉腿 ppl） */
  fitness_default_scheme: FitnessDefaultScheme;
  /** 健身默认组间休息秒数（15~600） */
  fitness_default_rest_seconds: number;
  /** 记完一组自动开启组间休息倒计时 */
  fitness_auto_rest: boolean;
  /** 每周单肌群目标有效组数基准（用于近 7 天肌群负荷热力进度条，如 8/12/16） */
  fitness_weekly_muscle_target_sets: number;
  /** 英语「不背单词」3 秒速记默认词数 */
  english_quick_words: number;
  /** 英语「不背单词」3 秒速记默认分钟数 */
  english_quick_minutes: number;
  /** 英语跨词库抽词造句机默认抽词数（4 / 6 / 8） */
  english_draw_count: 4 | 6 | 8;
  /** 编程快捷学习外链（选填，如 LeetCode / GitHub / Roadmap.sh） */
  coding_site_url: string;
  /** 阅读快捷外链（选填，如微信读书网页版 / Readwise） */
  reading_site_url: string;
  /** V8 多 AI 直达栏排序 */
  ai_providers_order: AiProviderId[];
  /** V8 多 AI 直达栏启用列表 */
  ai_providers_enabled: AiProviderId[];
  /** V8 英语实验精学区（CET-4 Lab）直达 URL（留空则自动派生 ${english_site_url}/lab） */
  english_lab_url: string;
  /** V8 英语实验精学区说明备注（严禁存放认证码/密钥） */
  english_lab_note: string;
  /** V8《原子习惯》四大支柱 If-Then 实施意图线索 */
  atomic_cues: AtomicCueMap;
}

export const DEFAULT_WORKBENCH_PREFERENCES: WorkbenchPreferences = {
  focus_defaults: {
    english: 25,
    coding: 45,
    reading: 30,
    fitness: 60,
    thinking: 25,
  },
  timer_sound_enabled: true,
  timer_vibration_enabled: true,
  fitness_default_scheme: 'bro4',
  fitness_default_rest_seconds: 90,
  fitness_auto_rest: false,
  fitness_weekly_muscle_target_sets: 12,
  english_quick_words: 30,
  english_quick_minutes: 20,
  english_draw_count: 6,
  coding_site_url: '',
  reading_site_url: '',
  ai_providers_order: ['gemini', 'chatgpt', 'claude', 'deepseek'],
  ai_providers_enabled: ['gemini', 'chatgpt', 'claude', 'deepseek'],
  english_lab_url: '',
  english_lab_note: '',
  atomic_cues: {
    english: '',
    coding: '',
    reading: '',
    fitness: '',
  },
};

export interface SystemDiagnostics {
  supabase_configured: boolean;
  notion_configured: boolean;
  google_sheets_configured: boolean;
  google_docs_configured: boolean;
  n8n_configured: boolean;
  pin_enabled: boolean;
  server_timezone: string;
  display_timezone: string;
}

export interface AppSettings {
  english_site_url: string;
  daily_targets: DailyTargets;
  preferences?: WorkbenchPreferences;
}

export interface GetSettingsResponse {
  ok: true;
  settings: AppSettings;
  diagnostics?: SystemDiagnostics;
  configured?: boolean;
  warning?: string;
}

export interface PatchSettingsRequest {
  english_site_url?: string;
  daily_targets?: Partial<DailyTargets>;
  preferences?: Partial<WorkbenchPreferences>;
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

// ============================================================================
// 13. CompoundOS V2.0 — 导航契约与栏目公共 Props
// ============================================================================

/** V2.0 / V7 一级栏目 Tab */
export type NavTab =
  | 'today'
  | 'english'
  | 'coding'
  | 'reading'
  | 'fitness'
  | 'vault';

export const NAV_TABS: readonly NavTab[] = [
  'today',
  'english',
  'coding',
  'reading',
  'fitness',
  'vault',
] as const;

/** DashboardResponse 语义别名，供 V2 栏目组件消费 */
export type DashboardData = DashboardResponse;

/** 4 个垂直切片 Tab 组件（英语/编程/阅读/健身）统一接收的顶层注入契约 */
export interface StartFocusOptions {
  /** 是否在启动后立刻展开番茄钟弹窗（2 分钟破冰默认 true，可显式设 false 保留当前工作区视野） */
  openModal?: boolean;
  /** 覆盖默认启动成功吐司文案（避免调用方与顶层重复弹 2 条吐司） */
  toastMessage?: string;
}

export type AiQuickDrawerTask =
  | 'vault_polish'
  | 'reading_prompts'
  | 'coding_breakdown'
  | 'coding_debug';

export interface AiQuickDrawerContext {
  pillar?: Pillar;
  rawText?: string;
  titleHint?: string;
  bookTitle?: string;
  progressMode?: 'page' | 'chapter';
  fromPage?: string;
  toPage?: string;
  chapterLabel?: string;
  readingNote?: string;
  codingGoal?: string;
  codingContext?: string;
  errorLog?: string;
}

export interface TabCommonProps {
  dashboard: DashboardData | null;
  onRefresh: () => Promise<void> | void;
  onStartFocus: (
    pillar: Pillar,
    minutes?: number,
    options?: StartFocusOptions,
  ) => void;
  onOpenCheckout: (
    pillar: Pillar,
    presetText?: string,
    preferredTab?: 'quick_loot' | 'gemini_json',
  ) => void;
  onOpenAiQuickDrawer?: (
    task: AiQuickDrawerTask,
    context?: AiQuickDrawerContext,
  ) => void;
  onOpenSettings?: (section?: SettingsSectionTab, focusEnglishUrl?: boolean) => void;
  onToast: (msg: string, xp?: number, tone?: ToastTone) => void;
}

// ============================================================================
// 14. CompoundOS V2.0 — 领域实体模型（对应 supabase/migration_v2.sql）
// ============================================================================

/** 英语多词库分组键 */
export type VocabDeckKey = 'cet4' | 'coding' | 'tweet' | 'daily';

export const VOCAB_DECK_KEYS: readonly VocabDeckKey[] = [
  'cet4',
  'coding',
  'tweet',
  'daily',
] as const;

export interface VocabCard {
  id: string;
  deck: VocabDeckKey;
  word: string;
  phonetic: string | null;
  meaning: string | null;
  example: string | null;
  /** 间隔重复复习阶段（0 起步） */
  stage: number;
  /** 下次计划复习日期（YYYY-MM-DD） */
  next_review_date: string;
  /** ISO-8601 UTC 时间戳 */
  created_at: string;
}

/** 编程路线图里程碑状态 */
export type CodingMilestoneStatus = 'todo' | 'in_progress' | 'done';

export const CODING_MILESTONE_STATUSES: readonly CodingMilestoneStatus[] = [
  'todo',
  'in_progress',
  'done',
] as const;

export interface CodingMilestone {
  id: string;
  sort_order: number;
  phase: string;
  title: string;
  description: string | null;
  status: CodingMilestoneStatus;
  completed_at: string | null;
  key_takeaway: string | null;
  notion_url: string | null;
}

/** 阅读书架状态 */
export type BookStatus = 'reading' | 'finished' | 'wishlist';

export const BOOK_STATUSES: readonly BookStatus[] = [
  'reading',
  'finished',
  'wishlist',
] as const;

export interface BookItem {
  id: string;
  title: string;
  author: string | null;
  category: string | null;
  total_pages: number;
  current_page: number;
  status: BookStatus;
  updated_at: string;
  created_at: string;
}

/** 闪记箱来源类型 */
export type ReadingInboxSourceType = 'book' | 'tweet' | 'idea';

export const READING_INBOX_SOURCE_TYPES: readonly ReadingInboxSourceType[] = [
  'book',
  'tweet',
  'idea',
] as const;

export interface ReadingInboxItem {
  id: string;
  source_type: ReadingInboxSourceType;
  source_title: string | null;
  content: string;
  processed: boolean;
  created_at: string;
}

/** 健身训练分化部位类型 */
export type WorkoutSplitType =
  | 'chest'
  | 'back'
  | 'legs'
  | 'shoulders_arms'
  | 'push'
  | 'pull'
  | 'full';

export const WORKOUT_SPLIT_TYPES: readonly WorkoutSplitType[] = [
  'chest',
  'back',
  'legs',
  'shoulders_arms',
  'push',
  'pull',
  'full',
] as const;

export interface WorkoutLog {
  id: string;
  /** YYYY-MM-DD */
  log_date: string;
  split_type: WorkoutSplitType;
  exercise_name: string;
  weight_kg: number;
  reps: number;
  sets: number;
  is_pr: boolean;
  notes: string | null;
  created_at: string;
}

export interface FitnessDaily {
  /** YYYY-MM-DD 主键 */
  log_date: string;
  bodyweight_kg: number | null;
  protein_taken: boolean;
  creatine_taken: boolean;
  split_type: string | null;
  updated_at: string;
}

// ============================================================================
// 15. CompoundOS V2.0 — 各垂直切片 API Request / Response 契约
// ============================================================================

// --- 15.1 英语多词库 API（vocab_cards） ---

export interface VocabDeckStats {
  total: number;
  due: number;
}

export interface GetVocabCardsResponse {
  ok: true;
  cards: VocabCard[];
  due_count: number;
  total_count: number;
  deck_stats: Record<VocabDeckKey, VocabDeckStats>;
}

export interface CreateVocabCardInput {
  word: string;
  phonetic?: string | null;
  meaning?: string | null;
  example?: string | null;
  deck?: VocabDeckKey;
}

export interface CreateVocabCardsRequest {
  deck: VocabDeckKey;
  cards?: CreateVocabCardInput[];
  /** 支持按行批量粘贴导入（如 `word - meaning` 或 `word /phonetic/ meaning`） */
  raw_text?: string;
}

export interface CreateVocabCardsResponse {
  ok: true;
  inserted_count: number;
  skipped_count: number;
  cards: VocabCard[];
}

export interface PatchVocabCardRequest {
  id: string;
  /** SRS 复习反馈：remembered 推进阶段，forgot 重置阶段 */
  action?: ReviewAction;
  deck?: VocabDeckKey;
  word?: string;
  phonetic?: string | null;
  meaning?: string | null;
  example?: string | null;
  stage?: number;
  next_review_date?: string;
}

export interface PatchVocabCardResponse {
  ok: true;
  card: VocabCard;
  xp_earned?: number;
  total_xp?: number;
  level?: number;
  grand_slam_triggered?: boolean;
  shield_consumed?: boolean;
  shield_remaining?: number;
  level_up?: boolean;
  previous_level?: number;
}

export interface DeleteVocabCardResponse {
  ok: true;
  id: string;
}

// --- 15.2 编程路线图 & 历史对话批量补录 API（coding_milestones） ---

export interface CodingMilestonesSummary {
  total: number;
  done: number;
  in_progress: number;
  todo: number;
  completion_percent: number;
}

export interface GetCodingMilestonesResponse {
  ok: true;
  milestones: CodingMilestone[];
  summary: CodingMilestonesSummary;
}

export interface CreateCodingMilestoneRequest {
  phase: string;
  title: string;
  description?: string | null;
  sort_order?: number;
  status?: CodingMilestoneStatus;
  key_takeaway?: string | null;
  notion_url?: string | null;
}

export interface CreateCodingMilestoneResponse {
  ok: true;
  milestone: CodingMilestone;
}

export interface PatchCodingMilestoneRequest {
  id: string;
  status?: CodingMilestoneStatus;
  phase?: string;
  title?: string;
  description?: string | null;
  sort_order?: number;
  key_takeaway?: string | null;
  notion_url?: string | null;
}

export interface PatchCodingMilestoneResponse {
  ok: true;
  milestone: CodingMilestone;
  xp_earned?: number;
  total_xp?: number;
  level?: number;
  grand_slam_triggered?: boolean;
  shield_consumed?: boolean;
  shield_remaining?: number;
  level_up?: boolean;
  previous_level?: number;
}

export interface DeleteCodingMilestoneResponse {
  ok: true;
  id: string;
}

/** 历史编程聊天记录批量提纯单项结构（对应 HISTORICAL_CODING_EXTRACT_PROMPT 输出） */
export interface HistoricalCodingExtractItem {
  lesson_title: string;
  pillar: '编程' | 'coding';
  takeaways: string[];
  action_scenario: string;
  review_question: string;
  loot_summary: string;
  tags: string[];
  full_notes: string;
}

export interface BatchCodingImportRequest {
  /** 直接粘贴 AI 返回的 JSON 数组文本（允许带 ```json 围栏） */
  raw_json?: string;
  /** 已解析的批量补录数组 */
  items?: HistoricalCodingExtractItem[];
  /** 可选指定记账日期（YYYY-MM-DD，默认当天） */
  log_date?: string;
}

export interface BatchCodingImportItemResult {
  lesson_title: string;
  ok: boolean;
  log_id?: string;
  notion_url?: string | null;
  error?: string;
}

export interface BatchCodingImportResponse {
  ok: true;
  imported_count: number;
  failed_count: number;
  xp_earned: number;
  total_xp: number;
  level?: number;
  grand_slam_triggered?: boolean;
  shield_consumed?: boolean;
  shield_remaining?: number;
  level_up?: boolean;
  previous_level?: number;
  results: BatchCodingImportItemResult[];
}

// --- 15.3 阅读书架 & 闪记箱 API（books / reading_inbox） ---

export interface GetBooksResponse {
  ok: true;
  books: BookItem[];
}

export interface CreateBookRequest {
  title: string;
  author?: string | null;
  category?: string | null;
  total_pages?: number;
  current_page?: number;
  status?: BookStatus;
}

export interface CreateBookResponse {
  ok: true;
  book: BookItem;
}

export interface PatchBookRequest {
  id: string;
  title?: string;
  author?: string | null;
  category?: string | null;
  total_pages?: number;
  current_page?: number;
  status?: BookStatus;
  /** 可选：推进页码时同步计入的专注阅读分钟数 */
  focus_minutes?: number;
}

export interface PatchBookResponse {
  ok: true;
  book: BookItem;
  xp_earned?: number;
  total_xp?: number;
  level?: number;
  grand_slam_triggered?: boolean;
  shield_consumed?: boolean;
  shield_remaining?: number;
  level_up?: boolean;
  previous_level?: number;
}

export interface DeleteBookResponse {
  ok: true;
  id: string;
}

export interface GetReadingInboxResponse {
  ok: true;
  items: ReadingInboxItem[];
  unprocessed_count: number;
}

export interface CreateReadingInboxRequest {
  source_type: ReadingInboxSourceType;
  source_title?: string | null;
  content: string;
}

export interface CreateReadingInboxResponse {
  ok: true;
  item: ReadingInboxItem;
}

export interface PatchReadingInboxRequest {
  ids: string[];
  processed: boolean;
}

export interface PatchReadingInboxResponse {
  ok: true;
  updated_count: number;
}

export interface DeleteReadingInboxResponse {
  ok: true;
  id: string;
}

// --- 15.4 健身训练 & 每日状态 API（workout_logs / fitness_daily） ---

export interface GetFitnessOverviewResponse {
  ok: true;
  date: string;
  daily: FitnessDaily | null;
  recent_daily: FitnessDaily[];
  today_logs: WorkoutLog[];
  recent_logs: WorkoutLog[];
  pr_records: WorkoutLog[];
}

export interface CreateWorkoutLogRequest {
  log_date?: string;
  split_type: WorkoutSplitType;
  exercise_name: string;
  weight_kg: number;
  reps: number;
  sets?: number;
  notes?: string | null;
  /** 可选：计入今日健身专注分钟数 */
  focus_minutes?: number;
}

export interface CreateWorkoutLogResponse {
  ok: true;
  log: WorkoutLog;
  is_pr: boolean;
  xp_earned: number;
  total_xp: number;
  level?: number;
  grand_slam_triggered?: boolean;
  shield_consumed?: boolean;
  shield_remaining?: number;
  level_up?: boolean;
  previous_level?: number;
}

export interface DeleteWorkoutLogResponse {
  ok: true;
  id: string;
}

export interface UpsertFitnessDailyRequest {
  log_date?: string;
  bodyweight_kg?: number | null;
  protein_taken?: boolean;
  creatine_taken?: boolean;
  split_type?: WorkoutSplitType | string | null;
}

export interface UpsertFitnessDailyResponse {
  ok: true;
  daily: FitnessDaily;
  xp_earned?: number;
  total_xp?: number;
}

// --- 15.5 共享激励入账契约（src/lib/xp.ts） ---

export interface RecordCompoundActivityParams {
  pillar: Pillar;
  title: string;
  lootSummary: string;
  xp: number;
  focusMinutes?: number;
  notionUrl?: string;
  docRef?: string;
  /** 可选指定日期（YYYY-MM-DD，默认当天） */
  logDate?: string;
  /** 可选附加原始载荷 */
  rawPayload?: Record<string, unknown> | null;
}

export interface RecordCompoundActivityResult {
  log: DailyLogRecord;
  xpEarned: number;
  totalXp: number;
  level: number;
  previousLevel: number;
  levelUp: boolean;
  currentStreak: number;
  bestStreak: number;
  grandSlamTriggered: boolean;
  shieldConsumed: boolean;
  shieldRemaining: number;
  pillarMinutes: Record<DailyCorePillar, number>;
}

// ============================================================================
// 16. CompoundOS V3 — iOS PWA Web Push（后台定时推送）契约
// ============================================================================

export interface PushSubscriptionPayload {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export interface PushConfigResponse {
  ok: true;
  /** VAPID 公钥 + companion 调度器均已配置 */
  enabled: boolean;
  /** 客户端 pushManager.subscribe 所需的 VAPID 公钥（base64url） */
  publicKey: string | null;
  vapidConfigured: boolean;
  schedulerConfigured: boolean;
}

export interface PushSubscribeRequest {
  subscription: PushSubscriptionPayload;
  user_agent?: string;
  device_label?: string;
}

export interface PushSubscribeResponse {
  ok: true;
  id: string;
  count: number;
}

export type PushUrgency = 'very-low' | 'low' | 'normal' | 'high';

export interface PushScheduleRequest {
  /** 定时任务唯一标签（如 pomodoro / fitness-rest），同 tag 后一次会覆盖前一次 */
  tag: string;
  /** 期望触发时间（epoch 毫秒） */
  endAt: number;
  title: string;
  body: string;
  /** 点击通知后打开的站内路径或 https URL，默认 "/" */
  url?: string;
  ttl?: number;
  urgency?: PushUrgency;
  subscription_id?: string;
  /** 可选周期重武装间隔（毫秒，仅支持每日 86400000ms） */
  repeatIntervalMs?: number;
}

export interface PushScheduleResponse {
  ok: true;
  scheduled: boolean;
  tag: string;
  endAt: number;
  fireAt: number;
  pending?: number;
}

export interface PushCancelResponse {
  ok: true;
  cancelled: number;
}

export interface PushTestResponse {
  ok: true;
  delivered: boolean;
  /** 推送服务返回的 HTTP 状态码（通常 201） */
  status: number;
}

// ============================================================================
// 17. CompoundOS V7 — 复利档案库、原生本地 SRS 与周复盘引擎契约
// ============================================================================

export interface VaultSrsMeta {
  stage: number;
  /** YYYY-MM-DD */
  next_review_date: string;
  last_reviewed_at: string | null;
  review_count: number;
  is_due: boolean;
  eligible: boolean;
}

export interface VaultItem {
  id: string;
  /** YYYY-MM-DD */
  log_date: string;
  pillar: Pillar;
  title: string;
  loot_summary: string;
  xp_earned: number;
  notion_url: string | null;
  doc_ref: string | null;
  created_at: string;
  takeaways: string[];
  action_scenario: string;
  review_question: string;
  tags: string[];
  full_notes: string;
  source_type: string;
  source_name: string | null;
  chapter: string | null;
  srs: VaultSrsMeta;
  is_micro_log: boolean;
  is_workout_linked: boolean;
}

export interface VaultTagCount {
  tag: string;
  count: number;
}

export interface GetVaultResponse {
  ok: true;
  items: VaultItem[];
  total_count: number;
  due_count?: number;
  has_more: boolean;
  pillar_counts: Record<Pillar, number>;
  top_tags: VaultTagCount[];
  date_filter: string | null;
  day_sessions?: FocusSessionRecord[];
  configured?: boolean;
  warning?: string | null;
}

export interface PatchVaultRequest {
  id: string;
  title?: string;
  loot_summary?: string;
  pillar?: Pillar;
  tags?: string[];
  takeaways?: string[];
  action_scenario?: string;
  review_question?: string;
  full_notes?: string;
  enqueue_review?: boolean;
}

export interface PatchVaultResponse {
  ok: true;
  item: VaultItem;
}

export interface DeleteVaultResponse {
  ok: true;
  id: string;
  xp_reverted: number;
  total_xp: number;
}

export interface WeeklyPillarComparison {
  pillar: Pillar;
  current_minutes: number;
  prev_minutes: number;
  delta_minutes: number;
  delta_pct: number | null;
  current_logs: number;
  prev_logs: number;
  weekly_target_minutes: number;
  target_completion_pct: number;
}

export interface WeeklyHighlightItem {
  id: string;
  log_date: string;
  pillar: Pillar;
  title: string;
  loot_summary: string;
  takeaways: string[];
  tags: string[];
}

export interface WeeklyInsightsResponse {
  ok: true;
  generated_date: string;
  window: {
    current_start: string;
    current_end: string;
    prev_start: string;
    prev_end: string;
  };
  summary: {
    current_minutes: number;
    prev_minutes: number;
    minutes_delta_pct: number | null;
    current_xp: number;
    prev_xp: number;
    xp_delta_pct: number | null;
    current_logs: number;
    prev_logs: number;
    active_days: number;
    perfect_days: number;
    current_streak: number;
    best_streak: number;
    shield_remaining: number;
    level: number;
    total_xp: number;
  };
  pillars: WeeklyPillarComparison[];
  diagnosis: {
    strongest_pillar: DailyCorePillar | null;
    weakest_pillar: DailyCorePillar | null;
    headline: string;
    suggestion: string;
  };
  milestones: {
    fitness_sets_7d: number;
    fitness_prs_7d: number;
    fitness_top_pr: string | null;
    protein_days_7d: number;
    creatine_days_7d: number;
    latest_bodyweight_kg: number | null;
    bodyweight_delta_kg: number | null;
    vocab_total: number;
    vocab_due: number;
    vocab_mastered: number;
    coding_done: number;
    coding_total: number;
    books_reading: number;
    books_finished: number;
    inbox_pending: number;
  };
  top_tags: VaultTagCount[];
  highlights: WeeklyHighlightItem[];
  weekly_review_prompt: string;
  configured?: boolean;
  warning?: string | null;
}

// ============================================================================
// 18. CompoundOS V8 — 学习闭环 ×《原子习惯》四定律契约
// ============================================================================

export interface BookTocChapter {
  chapter: string;
  startPage: number | null;
  endPage: number | null;
  title: string;
  keywords: string[];
}

export type CodingStudyMode = 'book' | 'video' | 'project' | 'debug';

export type CodingMicroNoteTag = 'blocker' | 'error' | 'api' | 'insight';

export interface CodingMicroNote {
  id: string;
  tag: CodingMicroNoteTag;
  content: string;
  topic: string;
  mode: CodingStudyMode;
  createdAt: string;
}

export interface BookTocMetaEntry {
  /** 最近一次更新或删除的 ISO-8601 时间戳 */
  updatedAt: string;
  /** 为 true 表示该书目录已被用户显式清空/删除，防远端 hydration 复活 */
  deleted?: boolean;
}

export type BookTocMetaMap = Record<string, BookTocMetaEntry>;

export interface CodingCompanionState {
  activeMode: CodingStudyMode;
  activeTopic: string;
  activeSourceUrl: string;
  notes: CodingMicroNote[];
  milestoneSourceUrls: Record<string, string>;
  /** 最近一次本地/远端变更时间（兼容旧数据，可选） */
  updatedAt?: string;
  /** 已删除微笔记 tombstone：noteId -> deletedAt ISO 时间戳 */
  deletedNoteIds?: Record<string, string>;
  /** 已删除里程碑来源链接 tombstone：milestoneId -> deletedAt ISO 时间戳 */
  deletedMilestoneUrls?: Record<string, string>;
  /** 每条里程碑来源链接独立更新时间：milestoneId -> updatedAt ISO 时间戳（防止修改无关字段复活已删链接） */
  milestoneSourceUrlUpdatedAt?: Record<string, string>;
}

export interface LearningLoopPayload {
  ok: true;
  book_toc: Record<string, BookTocChapter[]>;
  book_toc_meta?: BookTocMetaMap;
  coding_companion: CodingCompanionState;
  configured?: boolean;
  warning?: string | null;
}
