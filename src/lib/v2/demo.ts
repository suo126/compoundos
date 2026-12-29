'use client';

// ============================================================================
// v2 演示数据（仅 NEXT_PUBLIC_COMPOUND_DEMO=1 时被动态加载；生产构建不会走到这里）
// 用于没有 Supabase / AI 密钥时在本地跑起来与截图。
// URL 参数：?demo_ai=fail 模拟 AI 不可用；?demo_empty=1 模拟空知识库。
// ============================================================================

import type { CreateWorkoutLogRequest, WorkoutLog } from '@/types/compound';
import type {
  CreateWorkoutLogExtendedResponse,
  ExerciseHistorySummary,
  FitnessOverviewData,
} from '@/lib/fitness-meta';
import type { ApiResult, ReviewRating } from './client';
import {
  addDays,
  buildFallbackCard,
  computeOutputStats,
  type AnalyzeRequest,
  type AnalyzeResult,
  type CardsResponse,
  type CreateCardInput,
  type KnowledgeCard,
  type RecallRequest,
  type RecallResult,
  type UpdateCardInput,
} from './output';

function todayStr(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function param(name: string): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get(name);
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let seq = 0;
function uid(): string {
  seq += 1;
  return `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`;
}

type Seed = Omit<KnowledgeCard, 'id' | 'date' | 'created_at' | 'srs' | 'legacy'> & {
  daysAgo: number;
  due?: boolean;
};

const SEEDS: Seed[] = [
  {
    daysAgo: 1,
    due: true,
    title: '护城河的本质',
    core: '护城河是让竞争对手即使看清了也复制不了的结构性优势，而不是一时的好产品。',
    original: '巴菲特说的护城河就是公司有别人抄不走的东西，比如品牌、网络效应、转换成本。好产品不算，因为会被抄。',
    correction: '补充：规模成本优势也是常见护城河；判断时看它是否能长期维持高资本回报率。',
    review_question: '为什么「产品好」本身不能算护城河？举一个真正的护城河例子。',
    tags: ['投资', '芒格'],
    source: 'book',
    ref: '穷查理宝典',
    minutes: 35,
    minutes_from_timer: true,
    verdict: null,
    followup: null,
    ai_status: 'done',
  },
  {
    daysAgo: 2,
    due: true,
    title: 'RAG 检索增强',
    core: 'RAG 先从知识库检索相关片段，再把片段连同问题交给模型生成，降低幻觉、让答案可溯源。',
    original: 'RAG 就是先搜资料再让模型回答，这样模型就不会乱编了。',
    correction: '「不会乱编」说得太满：RAG 降低幻觉但不消除；检索质量差时模型照样会编。',
    review_question: 'RAG 的两个阶段分别是什么？它为什么不能完全消除幻觉？',
    tags: ['AI', 'LLM'],
    source: 'gemini',
    ref: null,
    minutes: 0,
    minutes_from_timer: false,
    verdict: null,
    followup: null,
    ai_status: 'done',
  },
  {
    daysAgo: 3,
    due: true,
    title: 'useEffect 依赖数组',
    core: '依赖数组决定 effect 何时重跑：空数组只在挂载时跑，漏写依赖会读到旧值。',
    original: 'useEffect 第二个参数是依赖，空的话只执行一次。',
    correction: '严格模式下开发环境会挂载两次，所以「只执行一次」要写成可重复执行的清理逻辑。',
    review_question: '漏写依赖会出现什么 bug？严格模式下空依赖为什么会执行两次？',
    tags: ['React'],
    source: 'coding',
    ref: null,
    minutes: 50,
    minutes_from_timer: true,
    verdict: null,
    followup: null,
    ai_status: 'done',
  },
  {
    daysAgo: 4,
    title: 'compound 的两种用法',
    core: 'compound 作动词是「使恶化、加剧」，作名词或形容词才是「复合」。',
    original: 'compound interest 是复利，compound 还能当动词，意思是让问题变得更糟。',
    correction: '',
    review_question: '「The delay compounded the problem.」里 compound 是什么意思？',
    tags: ['英语', '词汇'],
    source: 'english',
    ref: null,
    minutes: 20,
    minutes_from_timer: true,
    verdict: null,
    followup: null,
    ai_status: 'done',
  },
  {
    daysAgo: 5,
    title: '逆向思考',
    core: '想知道怎样成功，先列出确定会失败的做法，然后避开它们。',
    original: '芒格说反过来想，总是反过来想。先想怎么会失败。',
    correction: '原话出自数学家雅可比，芒格借用并推广。',
    review_question: '用逆向思考分析：怎样确保一年后英语没有进步？',
    tags: ['思维模型', '芒格'],
    source: 'x',
    ref: null,
    minutes: 0,
    minutes_from_timer: false,
    verdict: null,
    followup: null,
    ai_status: 'done',
  },
  {
    daysAgo: 6,
    title: 'Prompt 里的示例',
    core: '少样本示例决定输出格式与风格，比堆砌形容词描述更可靠。',
    original: '给模型两三个例子，它就知道你要什么格式，比写一大段要求好用。',
    correction: '',
    review_question: '为什么少样本示例往往比文字描述更能控制输出格式？',
    tags: ['AI', 'Prompt'],
    source: 'gemini',
    ref: null,
    minutes: 0,
    minutes_from_timer: false,
    verdict: null,
    followup: null,
    ai_status: 'done',
  },
  {
    daysAgo: 6,
    title: 'Git rebase 与 merge',
    core: 'rebase 把提交挪到新基点上形成直线历史；merge 保留分叉并产生合并提交。',
    original: 'rebase 会改写历史，所以公共分支不要 rebase。',
    correction: '',
    review_question: '什么时候用 rebase，什么时候用 merge？为什么公共分支别 rebase？',
    tags: ['Git'],
    source: 'coding',
    ref: null,
    minutes: 25,
    minutes_from_timer: true,
    verdict: null,
    followup: null,
    ai_status: 'done',
  },
  {
    daysAgo: 9,
    title: '能力圈',
    core: '知道自己懂什么、不懂什么，比能力圈有多大更重要。',
    original: '只投自己看得懂的公司，看不懂的就放进太难的那一堆。',
    correction: '',
    review_question: '能力圈的边界为什么比大小更重要？',
    tags: ['投资'],
    source: 'book',
    ref: '穷查理宝典',
    minutes: 40,
    minutes_from_timer: true,
    verdict: null,
    followup: null,
    ai_status: 'done',
  },
  {
    daysAgo: 12,
    title: '向量数据库',
    core: '向量数据库按语义相似度检索：把文本变成向量，用近邻搜索找最接近的片段。',
    original: '向量数据库存的是 embedding，查的时候算距离，最近的就是最相关的。',
    correction: '',
    review_question: '向量检索里「距离近」代表什么？常用哪种距离？',
    tags: ['AI'],
    source: 'x',
    ref: null,
    minutes: 0,
    minutes_from_timer: false,
    verdict: null,
    followup: null,
    ai_status: 'done',
  },
  {
    daysAgo: 0,
    title: '间隔重复为什么有效',
    core: '在快要忘记时回忆，提取难度越高，记忆巩固越强。',
    original: '间隔重复就是在快忘的时候复习，这样记得更牢，比一口气背十遍有用。',
    correction: '',
    review_question: '为什么「快忘时」复习比连续重复效果更好？',
    tags: ['学习方法'],
    source: 'other',
    ref: null,
    minutes: 0,
    minutes_from_timer: false,
    verdict: null,
    followup: null,
    ai_status: 'pending',
  },
];

/** 热力图用的历史输出日期（仅演示） */
function historyDates(today: string): string[] {
  const out: string[] = [];
  for (let i = 13; i < 120; i += 1) {
    const r = (i * 37) % 11;
    if (r < 4) continue;
    const times = r > 8 ? 3 : r > 6 ? 2 : 1;
    for (let t = 0; t < times; t += 1) out.push(addDays(today, -i));
  }
  return out;
}

interface DemoState {
  cards: KnowledgeCard[];
  history: string[];
  sessions: Array<{ date: string; minutes: number }>;
  logs: WorkoutLog[];
}

let state: DemoState | null = null;

function getState(): DemoState {
  if (state) return state;
  const today = todayStr();
  const empty = param('demo_empty') === '1';
  const cards: KnowledgeCard[] = empty
    ? []
    : SEEDS.filter((s) => s.daysAgo > 0 || param('demo_today') === '1').map((s) => {
        const date = addDays(today, -s.daysAgo);
        const { daysAgo, due, ...rest } = s;
        void daysAgo;
        return {
          ...rest,
          id: uid(),
          date,
          created_at: `${date}T12:00:00.000Z`,
          legacy: false,
          srs: {
            stage: due ? 1 : 2,
            next_review_date: due ? today : addDays(today, 3),
            review_count: due ? 1 : 2,
            is_due: Boolean(due),
          },
        };
      });
  // 一张待补 AI 的卡片放进知识库（今天之前）
  const pending = SEEDS.find((s) => s.ai_status === 'pending');
  if (!empty && pending && !cards.some((c) => c.ai_status === 'pending')) {
    const date = addDays(today, -8);
    const { daysAgo, due, ...rest } = pending;
    void daysAgo;
    void due;
    cards.push({
      ...rest,
      id: uid(),
      date,
      created_at: `${date}T09:00:00.000Z`,
      legacy: false,
      srs: { stage: 0, next_review_date: addDays(today, 2), review_count: 0, is_due: false },
    });
  }
  cards.sort((a, b) => b.created_at.localeCompare(a.created_at));
  const sessions = empty
    ? []
    : [0, 1, 2, 3, 4, 5, 6].flatMap((d) => [
        { date: addDays(today, -d), minutes: 25 + ((d * 13) % 30) },
        { date: addDays(today, -d), minutes: 20 },
      ]);
  state = {
    cards,
    history: empty ? [] : historyDates(today),
    sessions,
    logs: empty ? [] : demoTodayLogs(today),
  };
  return state;
}

function buildResponse(): CardsResponse {
  const s = getState();
  const today = todayStr();
  return {
    ok: true,
    today,
    cards: s.cards,
    stats: computeOutputStats({
      today,
      outputDates: [
        ...s.cards.map((c) => ({ date: c.date, minutes: c.minutes, minutes_from_timer: c.minutes_from_timer })),
        ...s.history.map((date) => ({ date })),
      ],
      focusSessions: s.sessions,
      dueCount: s.cards.filter((c) => c.srs.is_due).length,
    }),
    configured: true,
    warning: null,
  };
}

export async function demoFetchCards(): Promise<ApiResult<CardsResponse>> {
  await wait(120);
  return { ok: true, data: buildResponse() };
}

const ATTENTION_RESULT: AnalyzeResult = {
  verdict: {
    right: ['抓住了核心：每个词按相关度，把其它词的信息加权混进来', '并行计算、比 RNN 快，这点对'],
    gaps: [
      '「相关度」不是直接比词本身，而是用 Query 和 Key 的点积打分，再经 softmax 归一化',
      '漏了位置编码：注意力本身不知道词序，顺序信息要额外加进去',
    ],
  },
  followup: '既然注意力不看顺序，模型怎么区分「狗咬人」和「人咬狗」？',
  card: {
    title: '自注意力机制',
    core: '每个词用 Query 与所有词的 Key 打分，softmax 后对 Value 加权求和，从而并行融合上下文。',
    correction: '相关度来自 Q·K 点积（再除以 √d 缩放）而不是词本身的比较；词序靠位置编码补上。',
    review_question: '自注意力里 Q、K、V 各起什么作用？为什么还需要位置编码？',
    tags: ['AI', 'Transformer'],
  },
};

export async function demoAnalyze(input: AnalyzeRequest): Promise<ApiResult<AnalyzeResult>> {
  await wait(900);
  if (param('demo_ai') === 'fail') {
    return { ok: false, error: 'AI 暂时连不上', code: 'AI_UPSTREAM_ERROR', status: 502 };
  }
  const isAttention = /注意力|attention|transformer/i.test(input.text);
  if (isAttention) {
    if (input.followup) {
      return {
        ok: true,
        data: {
          ...ATTENTION_RESULT,
          verdict: {
            right: [...ATTENTION_RESULT.verdict.right, '补答对了：位置编码把词序信息加进输入'],
            gaps: [ATTENTION_RESULT.verdict.gaps[0]!],
          },
          followup: null,
        },
      };
    }
    return { ok: true, data: ATTENTION_RESULT };
  }
  const card = buildFallbackCard(input.text);
  return {
    ok: true,
    data: {
      verdict: { right: ['主线清楚，是用自己的话讲的'], gaps: ['缺一个具体例子来检验这个说法'] },
      followup: input.followup ? null : '能举一个你自己遇到过的例子吗？',
      card: { ...card, tags: ['演示'] },
    },
  };
}

export async function demoSaveCard(input: CreateCardInput): Promise<ApiResult<KnowledgeCard>> {
  await wait(300);
  const s = getState();
  const today = todayStr();
  const card: KnowledgeCard = {
    id: uid(),
    date: today,
    created_at: new Date().toISOString(),
    title: input.title,
    core: input.core,
    original: input.original,
    correction: input.correction ?? '',
    review_question: input.review_question,
    tags: input.tags ?? [],
    source: input.source,
    ref: input.ref ?? null,
    minutes: input.minutes ?? 0,
    minutes_from_timer: input.minutes_from_timer === true,
    verdict: input.verdict ?? null,
    followup: input.followup ?? null,
    ai_status: input.ai_status,
    legacy: false,
    srs: { stage: 0, next_review_date: addDays(today, 1), review_count: 0, is_due: false },
  };
  s.cards = [card, ...s.cards];
  return { ok: true, data: card };
}

export async function demoUpdateCard(input: UpdateCardInput): Promise<ApiResult<KnowledgeCard>> {
  await wait(200);
  const s = getState();
  const idx = s.cards.findIndex((c) => c.id === input.id);
  if (idx < 0) return { ok: false, error: '卡片不存在', status: 404 };
  const prev = s.cards[idx]!;
  const next: KnowledgeCard = {
    ...prev,
    ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)),
    id: prev.id,
  } as KnowledgeCard;
  s.cards[idx] = next;
  return { ok: true, data: next };
}

export async function demoDeleteCard(id: string): Promise<ApiResult<{ id: string }>> {
  const s = getState();
  s.cards = s.cards.filter((c) => c.id !== id);
  return { ok: true, data: { id } };
}

export async function demoRecall(input: RecallRequest): Promise<ApiResult<RecallResult>> {
  await wait(700);
  if (param('demo_ai') === 'fail') {
    return { ok: false, error: 'AI 暂时连不上', status: 502 };
  }
  const long = input.answer.length > 24;
  return {
    ok: true,
    data: long
      ? { comment: '核心说对了：抄不走才算。例子也对，但漏了规模成本优势这一类。', suggested: 'hard' }
      : { comment: '太短了，关键机制没说出来，再看一遍卡片。', suggested: 'forgot' },
  };
}

export async function demoRate(id: string, rating: ReviewRating): Promise<ApiResult<{ next_review_date: string }>> {
  await wait(150);
  const s = getState();
  const today = todayStr();
  const days = rating === 'forgot' ? 1 : rating === 'hard' ? 3 : 7;
  const next = addDays(today, days);
  s.cards = s.cards.map((c) =>
    c.id === id ? { ...c, srs: { ...c.srs, is_due: false, next_review_date: next, review_count: c.srs.review_count + 1 } } : c,
  );
  return { ok: true, data: { next_review_date: next } };
}

// ---------------------------------------------------------------------------
// 健身
// ---------------------------------------------------------------------------

function demoTodayLogs(today: string): WorkoutLog[] {
  const mk = (name: string, w: number, r: number, minAgo: number, pr = false): WorkoutLog => ({
    id: uid(),
    log_date: today,
    split_type: 'chest',
    exercise_name: name,
    weight_kg: w,
    reps: r,
    sets: 1,
    is_pr: pr,
    notes: null,
    created_at: new Date(Date.now() - minAgo * 60_000).toISOString(),
  });
  return [
    mk('上斜哑铃卧推', 22.5, 10, 4),
    mk('平板卧推', 62.5, 6, 12, true),
    mk('平板卧推', 60, 8, 16),
    mk('平板卧推', 60, 8, 20),
  ];
}

function snap(name: string, w: number, r: number, date: string) {
  return {
    log_id: `${name}-${date}-${w}`,
    log_date: date,
    weight_kg: w,
    reps: r,
    sets: 1,
    estimated_1rm: Math.round(w * (1 + r / 30) * 10) / 10,
    created_at: `${date}T10:00:00.000Z`,
  };
}

export async function demoFitnessOverview(): Promise<ApiResult<FitnessOverviewData>> {
  await wait(100);
  const s = getState();
  const today = todayStr();
  const last = addDays(today, -4);
  const history: Record<string, ExerciseHistorySummary> = {
    平板卧推: {
      exercise_name: '平板卧推',
      normalized_key: '平板卧推',
      last: snap('平板卧推', 62.5, 6, today),
      previous_session: snap('平板卧推', 60, 8, last),
      best_pr: snap('平板卧推', 62.5, 6, today),
      max_weight: snap('平板卧推', 62.5, 6, today),
      total_entries: 18,
    },
    上斜哑铃卧推: {
      exercise_name: '上斜哑铃卧推',
      normalized_key: '上斜哑铃卧推',
      last: snap('上斜哑铃卧推', 22.5, 10, today),
      previous_session: snap('上斜哑铃卧推', 20, 12, last),
      best_pr: snap('上斜哑铃卧推', 24, 8, addDays(today, -11)),
      max_weight: snap('上斜哑铃卧推', 24, 8, addDays(today, -11)),
      total_entries: 9,
    },
  };
  const data = {
    ok: true as const,
    date: today,
    daily: null,
    recent_daily: [],
    today_logs: s.logs,
    recent_logs: s.logs,
    pr_records: [],
    exerciseHistoryMap: history,
    bodyweight_trend_30d: [],
    recent_splits_7d: [],
    latest_bodyweight_kg: null,
    bodyweight_delta_30d: null,
    configured: true,
  } as unknown as FitnessOverviewData;
  return { ok: true, data };
}

export async function demoLogSet(
  input: CreateWorkoutLogRequest,
): Promise<ApiResult<CreateWorkoutLogExtendedResponse>> {
  await wait(150);
  const s = getState();
  const log: WorkoutLog = {
    id: uid(),
    log_date: todayStr(),
    split_type: input.split_type,
    exercise_name: input.exercise_name,
    weight_kg: input.weight_kg,
    reps: input.reps,
    sets: input.sets ?? 1,
    is_pr: false,
    notes: input.notes ?? null,
    created_at: new Date().toISOString(),
  };
  s.logs = [log, ...s.logs];
  return {
    ok: true,
    data: {
      ok: true,
      log,
      is_pr: false,
      xp_earned: 0,
      total_xp: 0,
      estimated_1rm: Math.round(input.weight_kg * (1 + input.reps / 30) * 10) / 10,
      previous_best_1rm: null,
      previous_max_weight: null,
    },
  };
}

export async function demoDeleteSet(id: string): Promise<ApiResult<{ id: string }>> {
  const s = getState();
  s.logs = s.logs.filter((l) => l.id !== id);
  return { ok: true, data: { id } };
}
