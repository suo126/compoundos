'use client';

import type {
  ApiErrorResponse,
  CreateBookRequest,
  CreateBookResponse,
  CreateCodingMilestoneRequest,
  CreateCodingMilestoneResponse,
  CreateVocabCardsResponse,
  CreateWorkoutLogRequest,
  DeleteBookResponse,
  DeleteCodingMilestoneResponse,
  GetBooksResponse,
  GetCodingMilestonesResponse,
  GetSettingsResponse,
  LearningLoopPayload,
  PatchBookRequest,
  PatchBookResponse,
  PatchCodingMilestoneRequest,
  PatchCodingMilestoneResponse,
  PatchSettingsRequest,
  PatchSettingsResponse,
  UpsertFitnessDailyResponse,
  VocabDeckKey,
  WeeklyInsightsResponse,
  WorkoutLog,
} from '@/types/compound';
import type {
  CreateWorkoutLogExtendedResponse,
  FitnessOverviewData,
} from '@/lib/fitness-meta';
import type {
  GetVocabDecksResponse,
  PatchVocabReviewResponse,
  VocabReviewRating,
} from '@/lib/vocab-utils';
import type { V2AiUsageErrorCode } from './extended';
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
  } catch {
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

export async function analyzeOutput(input: AnalyzeRequest): Promise<ApiResult<AnalyzeResult>> {
  if (DEMO_MODE) return (await demo()).demoAnalyze(input);
  const res = await request<{ result: AnalyzeResult }>('/api/output/analyze', {
    method: 'POST',
    body: JSON.stringify(input),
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

export type { WorkoutLog };

export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
