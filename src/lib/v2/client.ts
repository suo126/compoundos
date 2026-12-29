'use client';

import type {
  ApiErrorResponse,
  CreateWorkoutLogRequest,
  WorkoutLog,
} from '@/types/compound';
import type {
  CreateWorkoutLogExtendedResponse,
  FitnessOverviewData,
} from '@/lib/fitness-meta';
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

export type { WorkoutLog };

export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
