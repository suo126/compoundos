'use client';

import type {
  ApiErrorResponse,
  CheckoutResponse,
  CreateBookRequest,
  CreateBookResponse,
  CreateCodingMilestoneRequest,
  CreateCodingMilestoneResponse,
  CreateVocabCardInput,
  CreateVocabCardsResponse,
  CreateWorkoutLogRequest,
  DashboardResponse,
  DeleteBookResponse,
  DeleteCodingMilestoneResponse,
  DeleteReadingInboxResponse,
  DeleteVocabCardResponse,
  GetBooksResponse,
  GetCodingMilestonesResponse,
  GetSettingsResponse,
  GetVaultResponse,
  LearningLoopPayload,
  PatchBookRequest,
  PatchBookResponse,
  PatchCodingMilestoneRequest,
  PatchCodingMilestoneResponse,
  PatchReadingInboxResponse,
  PatchSettingsRequest,
  PatchSettingsResponse,
  Pillar,
  ReadingInboxSourceType,
  UpsertFitnessDailyResponse,
  VocabDeckKey,
  WeeklyInsightsResponse,
  WorkoutLog,
} from '@/types/compound';
import type {
  AssistRequest,
  CodingBreakdownResult,
  CodingDebugResult,
  ReadingPromptsResult,
  VaultPolishResult,
} from '@/lib/ai-assist';
import type { HistoricalImportResponse } from '@/lib/coding-utils';
import type {
  CreateWorkoutLogExtendedResponse,
  FitnessOverviewData,
} from '@/lib/fitness-meta';
import type { LearningLoopPatchBody } from '@/lib/learning-loop-sync';
import type { InterrogationPillar } from '@/lib/prompts';
import type {
  CreateReadingInboxExtendedResponse,
  GetReadingInboxExtendedResponse,
  ReadingOverviewResponse,
} from '@/lib/reading-domain';
import type {
  GetVocabDecksResponse,
  PatchVocabReviewResponse,
  VocabReviewRating,
} from '@/lib/vocab-utils';
import {
  filterCommitmentsByWeek,
  getCommitmentWeekContext,
} from '@/lib/weekly-commitments';
import type { V2AiUsageErrorCode } from './extended';
import type { CardLink } from './card-echo';
import type {
  AnalyzeRequest,
  AnalyzeResult,
  CardsResponse,
  CreateCardInput,
  KnowledgeCard,
  RecallRequest,
  RecallResult,
  UpdateCardInput,
} from './output';
import {
  LOCAL_COMMITMENTS_STORAGE_KEY,
  applyLocalCommitmentMutation,
  sanitizeLocalCommitmentsList,
  type InterrogatorMessage,
  type WeeklyCommitmentRecord,
} from './v22';

// ============================================================================
// v2 客户端数据层。所有页面只通过这里取数。
// 演示模式（NEXT_PUBLIC_COMPOUND_DEMO=1，仅本地开发/截图用）走内存假数据，不发任何请求。
// ============================================================================

export const DEMO_MODE = process.env.NEXT_PUBLIC_COMPOUND_DEMO === '1';

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string; status: number };

export const UNAUTHORIZED_EVENT = 'compoundos:v2-unauthorized';

export interface AiUsageSnapshot {
  remaining: number | null;
  daily_limit: number | null;
  used: number | null;
  rpm_limit: number | null;
  reset_at: string | null;
  today_requests: number | null;
  today_tokens: number | null;
}

export interface AiStatusResponse {
  ok: true;
  configured: boolean;
  provider_label: string;
  model_fast: string;
  model_reasoning: string;
  fallback_models: string[];
  usage: AiUsageSnapshot | null;
  usage_error: V2AiUsageErrorCode | null;
}

export interface SyncOutboxItemView {
  id: string;
  channel: 'notion' | 'sheets' | 'docs';
  daily_log_id: string | null;
  title: string;
  log_date: string;
  last_error: string | null;
  attempts: number;
  status: 'pending' | 'processing' | 'abandoned';
  created_at: string;
  updated_at: string;
}

export interface SyncOutboxResponse {
  ok: true;
  configured: boolean;
  pending_count: number;
  abandoned_count: number;
  migration_pending?: boolean;
  items: SyncOutboxItemView[];
}

export interface RetrySyncOutboxResponse {
  ok: true;
  processed: number;
  resolved: number;
  skipped: number;
  failed: number;
  abandoned: number;
  locked_skipped?: number;
}

export interface SettingsBackupResponse {
  ok: true;
  version: string;
  exported_at: string;
  date: string;
  configured: boolean;
  warning?: string | null;
  counts?: Record<string, number>;
  data?: Record<string, unknown>;
}

async function demo() {
  return import('./demo');
}

async function request<T>(url: string, init?: RequestInit): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
      cache: 'no-store',
    });
    const body = (await res.json().catch(() => null)) as (T & { ok?: boolean }) | ApiErrorResponse | null;
    if (res.status === 401) {
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    }
    if (!res.ok || !body || (body as { ok?: boolean }).ok === false) {
      const err = body as ApiErrorResponse | null;
      return {
        ok: false,
        error: err?.error ?? `请求失败（HTTP ${res.status}）`,
        code: err?.code,
        status: res.status,
      };
    }
    return { ok: true, data: body as T };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { ok: false, error: '请求超时，请重试', code: 'TIMEOUT', status: 408 };
    }
    return { ok: false, error: '网络不通，稍后再试', code: 'NETWORK', status: 0 };
  }
}

export async function checkAuth(): Promise<{ authenticated: boolean; pinRequired: boolean }> {
  if (DEMO_MODE) return { authenticated: true, pinRequired: false };
  const res = await request<{ authenticated: boolean; pin_required: boolean }>('/api/auth');
  if (!res.ok) return { authenticated: false, pinRequired: true };
  return { authenticated: res.data.authenticated, pinRequired: res.data.pin_required };
}

export async function submitPin(pin: string): Promise<ApiResult<{ authenticated: boolean }>> {
  return request('/api/auth', { method: 'POST', body: JSON.stringify({ pin }) });
}

export async function fetchCards(): Promise<ApiResult<CardsResponse>> {
  if (DEMO_MODE) return (await demo()).demoFetchCards();
  return request<CardsResponse>('/api/output/cards');
}

export async function analyzeOutput(
  input: AnalyzeRequest,
  signal?: AbortSignal,
): Promise<ApiResult<AnalyzeResult>> {
  if (DEMO_MODE) return (await demo()).demoAnalyze(input);
  const res = await request<{ result: AnalyzeResult }>('/api/output/analyze', {
    method: 'POST',
    body: JSON.stringify(input),
    signal,
  });
  return res.ok ? { ok: true, data: res.data.result } : res;
}

export async function saveCard(input: CreateCardInput): Promise<ApiResult<KnowledgeCard>> {
  if (DEMO_MODE) return (await demo()).demoSaveCard(input);
  const res = await request<{ card: KnowledgeCard }>('/api/output/cards', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.ok ? { ok: true, data: res.data.card } : res;
}

export async function updateCard(input: UpdateCardInput): Promise<ApiResult<KnowledgeCard>> {
  if (DEMO_MODE) return (await demo()).demoUpdateCard(input);
  const res = await request<{ card: KnowledgeCard }>('/api/output/cards', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
  return res.ok ? { ok: true, data: res.data.card } : res;
}

export async function deleteCard(id: string): Promise<ApiResult<{ id: string }>> {
  if (DEMO_MODE) return (await demo()).demoDeleteCard(id);
  return request(`/api/output/cards?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function fetchCardLinks(): Promise<
  ApiResult<{ ok: true; links: CardLink[]; configured?: boolean; warning?: string }>
> {
  if (DEMO_MODE) return (await demo()).demoFetchCardLinks();
  return request<{ ok: true; links: CardLink[]; configured?: boolean; warning?: string }>(
    '/api/output/links',
  );
}

export async function saveCardLinks(
  links: CardLink[],
): Promise<ApiResult<{ ok: true; links: CardLink[] }>> {
  if (DEMO_MODE) return (await demo()).demoSaveCardLinks(links);
  return request<{ ok: true; links: CardLink[] }>('/api/output/links', {
    method: 'PUT',
    body: JSON.stringify({ links }),
  });
}

export async function recallFeedback(input: RecallRequest): Promise<ApiResult<RecallResult>> {
  if (DEMO_MODE) return (await demo()).demoRecall(input);
  const res = await request<{ result: RecallResult }>('/api/output/recall', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.ok ? { ok: true, data: res.data.result } : res;
}

export type ReviewRating = 'remembered' | 'hard' | 'forgot';

/** 打分复用 PATCH /api/reviews（daily_logs.raw_payload._srs + FSRS） */
export async function rateCard(
  id: string,
  rating: ReviewRating,
): Promise<ApiResult<{ next_review_date: string }>> {
  if (DEMO_MODE) return (await demo()).demoRate(id, rating);
  return request('/api/reviews', {
    method: 'PATCH',
    body: JSON.stringify({ card_id: id, action: rating, source: 'local' }),
  });
}

// ---------------------------------------------------------------------------
// 书架（/api/reading/books）
// ---------------------------------------------------------------------------

export async function fetchBooks(): Promise<ApiResult<GetBooksResponse>> {
  if (DEMO_MODE) return (await demo()).demoFetchBooks();
  return request<GetBooksResponse>('/api/reading/books');
}

export async function createBook(input: CreateBookRequest): Promise<ApiResult<CreateBookResponse>> {
  if (DEMO_MODE) return (await demo()).demoCreateBook(input);
  return request<CreateBookResponse>('/api/reading/books', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateBook(input: PatchBookRequest): Promise<ApiResult<PatchBookResponse>> {
  if (DEMO_MODE) return (await demo()).demoUpdateBook(input);
  return request<PatchBookResponse>('/api/reading/books', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function deleteBook(id: string): Promise<ApiResult<DeleteBookResponse>> {
  if (DEMO_MODE) return (await demo()).demoDeleteBook(id);
  return request<DeleteBookResponse>(`/api/reading/books?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// ---------------------------------------------------------------------------
// 编程路线图（/api/coding/roadmap）与学习闭环（/api/learning-loop）
// ---------------------------------------------------------------------------

export async function fetchCodingRoadmap(): Promise<ApiResult<GetCodingMilestonesResponse>> {
  if (DEMO_MODE) return (await demo()).demoFetchCodingRoadmap();
  return request<GetCodingMilestonesResponse>('/api/coding/roadmap');
}

export async function createMilestone(
  input: CreateCodingMilestoneRequest,
): Promise<ApiResult<CreateCodingMilestoneResponse>> {
  if (DEMO_MODE) return (await demo()).demoCreateMilestone(input);
  return request<CreateCodingMilestoneResponse>('/api/coding/roadmap', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateMilestone(
  input: PatchCodingMilestoneRequest,
): Promise<ApiResult<PatchCodingMilestoneResponse>> {
  if (DEMO_MODE) return (await demo()).demoUpdateMilestone(input);
  return request<PatchCodingMilestoneResponse>('/api/coding/roadmap', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function deleteMilestone(id: string): Promise<ApiResult<DeleteCodingMilestoneResponse>> {
  if (DEMO_MODE) return (await demo()).demoDeleteMilestone(id);
  return request<DeleteCodingMilestoneResponse>(`/api/coding/roadmap?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function fetchLearningLoop(): Promise<ApiResult<LearningLoopPayload>> {
  if (DEMO_MODE) return (await demo()).demoFetchLearningLoop();
  return request<LearningLoopPayload>('/api/learning-loop');
}

export async function patchLearningLoop(
  patch: LearningLoopPatchBody,
): Promise<ApiResult<LearningLoopPayload>> {
  if (DEMO_MODE) return (await demo()).demoPatchLearningLoop(patch);
  return request<LearningLoopPayload>('/api/learning-loop', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

// ---------------------------------------------------------------------------
// 英语词库（/api/vocab/cards, /api/vocab/review, /api/vocab/export）
// ---------------------------------------------------------------------------

export async function fetchVocabDecks(params?: {
  deck?: VocabDeckKey | 'all';
  dueOnly?: boolean;
  limit?: number;
}): Promise<ApiResult<GetVocabDecksResponse>> {
  if (DEMO_MODE) return (await demo()).demoFetchVocabDecks(params);
  const qs = new URLSearchParams();
  if (params?.deck) qs.set('deck', params.deck);
  if (params?.dueOnly) qs.set('dueOnly', 'true');
  if (params?.limit !== undefined) qs.set('limit', String(params.limit));
  const query = qs.toString();
  return request<GetVocabDecksResponse>(`/api/vocab/cards${query ? `?${query}` : ''}`);
}

export async function reviewVocab(
  id: string,
  rating: VocabReviewRating,
): Promise<ApiResult<PatchVocabReviewResponse>> {
  if (DEMO_MODE) return (await demo()).demoReviewVocab(id, rating);
  return request<PatchVocabReviewResponse>('/api/vocab/review', {
    method: 'PATCH',
    body: JSON.stringify({ id, rating }),
  });
}

export async function importVocab(
  deck: VocabDeckKey,
  rawText: string,
): Promise<ApiResult<CreateVocabCardsResponse>> {
  if (DEMO_MODE) return (await demo()).demoImportVocab(deck, rawText);
  return request<CreateVocabCardsResponse>('/api/vocab/cards', {
    method: 'POST',
    body: JSON.stringify({ deck, raw_text: rawText }),
  });
}

export function vocabExportUrl(deck: VocabDeckKey | 'all'): string {
  return `/api/vocab/export?deck=${encodeURIComponent(deck)}`;
}

export async function importVocabCards(
  deck: VocabDeckKey,
  cards: CreateVocabCardInput[],
): Promise<ApiResult<CreateVocabCardsResponse>> {
  if (DEMO_MODE) return (await demo()).demoImportVocabCards(deck, cards);
  return request<CreateVocabCardsResponse>('/api/vocab/cards', {
    method: 'POST',
    body: JSON.stringify({ deck, cards }),
  });
}

export async function deleteVocabCard(id: string): Promise<ApiResult<DeleteVocabCardResponse>> {
  if (DEMO_MODE) return (await demo()).demoDeleteVocabCard(id);
  return request<DeleteVocabCardResponse>(`/api/vocab/cards?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// ---------------------------------------------------------------------------
// 阅读总览与灵感收件箱（/api/reading/overview, /api/reading/inbox）
// ---------------------------------------------------------------------------

export async function fetchReadingOverview(): Promise<ApiResult<ReadingOverviewResponse>> {
  if (DEMO_MODE) return (await demo()).demoFetchReadingOverview();
  return request<ReadingOverviewResponse>('/api/reading/overview');
}

export async function fetchReadingInbox(
  processed: 'false' | 'true' | 'all' = 'all',
): Promise<ApiResult<GetReadingInboxExtendedResponse & { configured?: boolean; warning?: string }>> {
  if (DEMO_MODE) return (await demo()).demoFetchReadingInbox(processed);
  return request<GetReadingInboxExtendedResponse & { configured?: boolean; warning?: string }>(
    `/api/reading/inbox?processed=${encodeURIComponent(processed)}`,
  );
}

export async function createReadingInbox(input: {
  source_type?: ReadingInboxSourceType;
  source_title?: string | null;
  content: string;
}): Promise<ApiResult<CreateReadingInboxExtendedResponse>> {
  if (DEMO_MODE) return (await demo()).demoCreateReadingInbox(input);
  return request<CreateReadingInboxExtendedResponse>('/api/reading/inbox', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function setReadingInboxProcessed(input: {
  ids?: string[];
  id?: string;
  processed: boolean;
}): Promise<ApiResult<PatchReadingInboxResponse>> {
  if (DEMO_MODE) return (await demo()).demoSetReadingInboxProcessed(input);
  return request<PatchReadingInboxResponse>('/api/reading/inbox', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function deleteReadingInbox(
  id: string,
): Promise<ApiResult<DeleteReadingInboxResponse>> {
  if (DEMO_MODE) return (await demo()).demoDeleteReadingInbox(id);
  return request<DeleteReadingInboxResponse>(`/api/reading/inbox?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// ---------------------------------------------------------------------------
// 编程历史记录批量导入（/api/coding/import-history）
// ---------------------------------------------------------------------------

export interface ImportCodingHistoryInput {
  items?: unknown[];
  raw_json?: string;
  log_date?: string;
  sync_to_roadmap?: boolean;
  roadmap_phase?: string;
}

export async function importCodingHistory(
  input: ImportCodingHistoryInput,
): Promise<ApiResult<HistoricalImportResponse>> {
  if (DEMO_MODE) return (await demo()).demoImportCodingHistory(input);
  return request<HistoricalImportResponse>('/api/coding/import-history', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

// ---------------------------------------------------------------------------
// 本周 If-Then 承诺（/api/commitments，支持 localStorage 降级）
// ---------------------------------------------------------------------------

export interface GetCommitmentsResponse {
  ok: true;
  week_key: string;
  current_week_key: string;
  next_week_key: string;
  prev_week_key: string;
  recommended_week_key: string;
  is_weekend: boolean;
  commitments: WeeklyCommitmentRecord[];
  carryover_candidates: WeeklyCommitmentRecord[];
  configured: boolean;
  storage?: string;
  local?: boolean;
}

export interface CreateCommitmentInput {
  week_key?: string;
  pillar?: Pillar | null;
  trigger_if: string;
  action_then: string;
}

export interface UpdateCommitmentInput {
  id: string;
  completed?: boolean;
  trigger_if?: string;
  action_then?: string;
  week_key?: string;
}

function todaySgtIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function readLocalCommitments(): WeeklyCommitmentRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_COMMITMENTS_STORAGE_KEY);
    if (!raw) return [];
    const cleaned = sanitizeLocalCommitmentsList(JSON.parse(raw));
    return cleaned;
  } catch {
    return [];
  }
}

function writeLocalCommitments(items: WeeklyCommitmentRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      LOCAL_COMMITMENTS_STORAGE_KEY,
      JSON.stringify(items.slice(0, 40)),
    );
  } catch {
    // ignore storage quota errors
  }
}

function buildLocalCommitmentsResponse(week?: string): GetCommitmentsResponse {
  const ctx = getCommitmentWeekContext(todaySgtIso());
  const targetWeek = week || ctx.currentWeekKey;
  const all = readLocalCommitments();
  return {
    ok: true,
    week_key: targetWeek,
    current_week_key: ctx.currentWeekKey,
    next_week_key: ctx.nextWeekKey,
    prev_week_key: ctx.prevWeekKey,
    recommended_week_key: ctx.recommendedWeekKey,
    is_weekend: ctx.isWeekend,
    commitments: filterCommitmentsByWeek(all, targetWeek),
    carryover_candidates:
      targetWeek === ctx.currentWeekKey
        ? filterCommitmentsByWeek(all, ctx.prevWeekKey).filter((c) => !c.completed)
        : [],
    configured: false,
    storage: 'local',
    local: true,
  };
}

export async function fetchCommitments(
  week?: string,
): Promise<ApiResult<GetCommitmentsResponse>> {
  if (DEMO_MODE) return (await demo()).demoFetchCommitments(week);
  const qs = week ? `?week=${encodeURIComponent(week)}` : '';
  const res = await request<GetCommitmentsResponse>(`/api/commitments${qs}`);
  if (res.ok) {
    if (res.data.configured === false) {
      return { ok: true, data: buildLocalCommitmentsResponse(week ?? res.data.week_key) };
    }
    return res;
  }
  if (res.status === 401) return res;
  return { ok: true, data: buildLocalCommitmentsResponse(week) };
}

export async function createCommitment(
  input: CreateCommitmentInput,
  opts?: { forceLocal?: boolean },
): Promise<ApiResult<{ ok: true; commitment: WeeklyCommitmentRecord; local?: boolean }>> {
  if (DEMO_MODE) return (await demo()).demoCreateCommitment(input);
  const createLocally = (): ApiResult<{
    ok: true;
    commitment: WeeklyCommitmentRecord;
    local: true;
  }> => {
    const ctx = getCommitmentWeekContext(todaySgtIso());
    const item: WeeklyCommitmentRecord = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      week_key: input.week_key || ctx.currentWeekKey,
      pillar: input.pillar ?? null,
      trigger_if: input.trigger_if.trim(),
      action_then: input.action_then.trim(),
      completed: false,
      completed_at: null,
      created_at: new Date().toISOString(),
    };
    const next = applyLocalCommitmentMutation(readLocalCommitments(), { type: 'create', item });
    writeLocalCommitments(next);
    return { ok: true, data: { ok: true, commitment: item, local: true } };
  };

  if (opts?.forceLocal) return createLocally();
  const res = await request<{ ok: true; commitment: WeeklyCommitmentRecord }>('/api/commitments', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  if (res.ok || res.status === 401 || res.status === 400) return res;
  return createLocally();
}

export async function updateCommitment(
  input: UpdateCommitmentInput,
  opts?: { forceLocal?: boolean },
): Promise<ApiResult<{ ok: true; commitment: WeeklyCommitmentRecord; local?: boolean }>> {
  if (DEMO_MODE) return (await demo()).demoUpdateCommitment(input);
  const updateLocally = (): ApiResult<{
    ok: true;
    commitment: WeeklyCommitmentRecord;
    local: true;
  }> => {
    const current = readLocalCommitments();
    const next = applyLocalCommitmentMutation(current, {
      type: 'update',
      id: input.id,
      patch: {
        completed: input.completed,
        trigger_if: input.trigger_if,
        action_then: input.action_then,
        week_key: input.week_key,
      },
    });
    const found = next.find((i) => i.id === input.id);
    if (!found) return { ok: false, error: '未找到该条承诺', status: 404 };
    writeLocalCommitments(next);
    return { ok: true, data: { ok: true, commitment: found, local: true } };
  };

  if (opts?.forceLocal || input.id.startsWith('local-')) return updateLocally();
  const res = await request<{ ok: true; commitment: WeeklyCommitmentRecord }>('/api/commitments', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
  if (res.ok || res.status === 401 || res.status === 400 || res.status === 404) return res;
  return updateLocally();
}

export async function deleteCommitment(
  id: string,
  opts?: { forceLocal?: boolean },
): Promise<ApiResult<{ ok: true; id: string; local?: boolean }>> {
  if (DEMO_MODE) return (await demo()).demoDeleteCommitment(id);
  const deleteLocally = (): ApiResult<{ ok: true; id: string; local: true }> => {
    const next = applyLocalCommitmentMutation(readLocalCommitments(), { type: 'delete', id });
    writeLocalCommitments(next);
    return { ok: true, data: { ok: true, id, local: true } };
  };

  if (opts?.forceLocal || id.startsWith('local-')) return deleteLocally();
  const res = await request<{ ok: true; id: string }>(
    `/api/commitments?id=${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
  if (res.ok || res.status === 401 || res.status === 400) return res;
  return deleteLocally();
}

// ---------------------------------------------------------------------------
// 贴 JSON 结账（/api/checkout）
// ---------------------------------------------------------------------------

export interface CheckoutJsonInput {
  raw_json?: string;
  payload?: unknown;
  duration_minutes?: number;
  log_date?: string;
}

export async function checkoutJson(
  input: CheckoutJsonInput,
): Promise<ApiResult<CheckoutResponse>> {
  if (DEMO_MODE) return (await demo()).demoCheckoutJson(input);
  return request<CheckoutResponse>('/api/checkout', {
    method: 'POST',
    body: JSON.stringify({ mode: 'gemini_json', ...input }),
  });
}

// ---------------------------------------------------------------------------
// 多轮 AI 拷问（/api/ai/interrogate）
// ---------------------------------------------------------------------------

export interface InterrogateStatusResponse {
  ok: true;
  server_gemini_configured: boolean;
  ai_gateway_configured: boolean;
  model_fast: string;
  model_reasoning: string;
  fallback_models: string[];
}

export interface InterrogateChatInput {
  pillar: InterrogationPillar;
  action: 'chat';
  mode?: 'fast' | 'reasoning';
  messages: InterrogatorMessage[];
  system_prompt_override?: string;
}

export interface InterrogateChatResponse {
  ok: true;
  action: 'chat';
  reply: string;
  model_used: string | null;
  fallback_from: string | null;
}

export async function fetchInterrogateStatus(): Promise<ApiResult<InterrogateStatusResponse>> {
  if (DEMO_MODE) return (await demo()).demoFetchInterrogateStatus();
  return request<InterrogateStatusResponse>('/api/ai/interrogate');
}

export async function interrogate(
  input: InterrogateChatInput,
  signal?: AbortSignal,
): Promise<ApiResult<InterrogateChatResponse>> {
  if (DEMO_MODE) return (await demo()).demoInterrogate(input);
  return request<InterrogateChatResponse>('/api/ai/interrogate', {
    method: 'POST',
    body: JSON.stringify(input),
    signal,
  });
}

// ---------------------------------------------------------------------------
// 周复盘（/api/insights/weekly）
// ---------------------------------------------------------------------------

export async function fetchWeeklyInsights(): Promise<ApiResult<WeeklyInsightsResponse>> {
  if (DEMO_MODE) return (await demo()).demoFetchWeeklyInsights();
  return request<WeeklyInsightsResponse>('/api/insights/weekly');
}

// ---------------------------------------------------------------------------
// 健身（/api/fitness/overview, /api/fitness/log, /api/fitness/daily）
// ---------------------------------------------------------------------------

export async function fetchFitnessOverview(): Promise<ApiResult<FitnessOverviewData>> {
  if (DEMO_MODE) return (await demo()).demoFitnessOverview();
  return request<FitnessOverviewData>('/api/fitness/overview');
}

export async function logWorkoutSet(
  input: CreateWorkoutLogRequest,
): Promise<ApiResult<CreateWorkoutLogExtendedResponse>> {
  if (DEMO_MODE) return (await demo()).demoLogSet(input);
  return request<CreateWorkoutLogExtendedResponse>('/api/fitness/log', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function deleteWorkoutSet(id: string): Promise<ApiResult<{ id: string }>> {
  if (DEMO_MODE) return (await demo()).demoDeleteSet(id);
  return request(`/api/fitness/log?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function updateFitnessDaily(patch: {
  bodyweight_kg?: number | null;
  protein_taken?: boolean;
  creatine_taken?: boolean;
}): Promise<ApiResult<UpsertFitnessDailyResponse>> {
  if (DEMO_MODE) return (await demo()).demoUpdateFitnessDaily(patch);
  return request<UpsertFitnessDailyResponse>('/api/fitness/daily', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

// ---------------------------------------------------------------------------
// 运维与设置（/api/ai/status, /api/sync-outbox, /api/settings, /api/settings/backup）
// ---------------------------------------------------------------------------

export async function fetchAiStatus(): Promise<ApiResult<AiStatusResponse>> {
  if (DEMO_MODE) return (await demo()).demoFetchAiStatus();
  return request<AiStatusResponse>('/api/ai/status');
}

export async function fetchSyncOutbox(): Promise<ApiResult<SyncOutboxResponse>> {
  if (DEMO_MODE) return (await demo()).demoFetchSyncOutbox();
  return request<SyncOutboxResponse>('/api/sync-outbox');
}

export async function retrySyncOutbox(opts?: {
  include_abandoned?: boolean;
}): Promise<ApiResult<RetrySyncOutboxResponse>> {
  if (DEMO_MODE) return (await demo()).demoRetrySyncOutbox(opts);
  return request<RetrySyncOutboxResponse>('/api/sync-outbox', {
    method: 'POST',
    body: JSON.stringify(opts?.include_abandoned ? { include_abandoned: true } : {}),
  });
}

export async function fetchSettings(): Promise<ApiResult<GetSettingsResponse>> {
  if (DEMO_MODE) return (await demo()).demoFetchSettings();
  return request<GetSettingsResponse>('/api/settings');
}

export async function patchSettings(
  input: PatchSettingsRequest,
): Promise<ApiResult<PatchSettingsResponse>> {
  if (DEMO_MODE) return (await demo()).demoPatchSettings(input);
  return request<PatchSettingsResponse>('/api/settings', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function fetchSettingsBackup(): Promise<ApiResult<SettingsBackupResponse>> {
  if (DEMO_MODE) return (await demo()).demoFetchSettingsBackup();
  return request<SettingsBackupResponse>('/api/settings/backup');
}

// ---------------------------------------------------------------------------
// v2.3 仪表盘 / 按日期回看 / AI 辅助（/api/dashboard, /api/vault, /api/ai/assist）
// ---------------------------------------------------------------------------

export async function fetchDashboard(): Promise<ApiResult<DashboardResponse>> {
  if (DEMO_MODE) return (await demo()).demoFetchDashboard();
  return request<DashboardResponse>('/api/dashboard');
}

export async function fetchVaultDay(date: string): Promise<ApiResult<GetVaultResponse>> {
  if (DEMO_MODE) return (await demo()).demoFetchVaultDay(date);
  return request<GetVaultResponse>(
    `/api/vault?date=${encodeURIComponent(date)}&include_micro=true&limit=100`,
  );
}

export type AiAssistResponse =
  | {
      ok: true;
      task: 'reading_prompts';
      result: ReadingPromptsResult;
      model_used: string | null;
      fallback_from: string | null;
    }
  | {
      ok: true;
      task: 'vault_polish';
      result: VaultPolishResult;
      model_used: string | null;
      fallback_from: string | null;
    }
  | {
      ok: true;
      task: 'coding_breakdown';
      result: CodingBreakdownResult;
      model_used: string | null;
      fallback_from: string | null;
    }
  | {
      ok: true;
      task: 'coding_debug';
      result: CodingDebugResult;
      model_used: string | null;
      fallback_from: string | null;
    };

export async function aiAssist(
  input: AssistRequest,
  signal?: AbortSignal,
): Promise<ApiResult<AiAssistResponse>> {
  if (DEMO_MODE) return (await demo()).demoAiAssist(input);
  return request<AiAssistResponse>('/api/ai/assist', {
    method: 'POST',
    body: JSON.stringify(input),
    signal,
  });
}

export type { WorkoutLog };

export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
