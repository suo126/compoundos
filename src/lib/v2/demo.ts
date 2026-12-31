'use client';

// ============================================================================
// v2 演示数据（仅 NEXT_PUBLIC_COMPOUND_DEMO=1 时被动态加载；生产构建不会走到这里）
// 用于没有 Supabase / AI 密钥时在本地跑起来与截图。
// URL 参数：?demo_ai=fail 模拟 AI 不可用；?demo_ai=slow 模拟 AI 响应超时；
// ?demo_net=offline 模拟断网写入失败；?demo_empty=1 模拟空知识库；
// ?demo_usage_error=timeout 模拟 AI 用量接口失败。
// ============================================================================

import {
  DEFAULT_WORKBENCH_PREFERENCES,
  type AppSettings,
  type BookItem,
  type CheckoutResponse,
  type CodingMilestone,
  type CreateBookRequest,
  type CreateBookResponse,
  type CreateCodingMilestoneRequest,
  type CreateCodingMilestoneResponse,
  type CreateVocabCardInput,
  type CreateVocabCardsResponse,
  type CreateWorkoutLogRequest,
  type DashboardResponse,
  type DeleteBookResponse,
  type DeleteCodingMilestoneResponse,
  type DeleteReadingInboxResponse,
  type DeleteVocabCardResponse,
  type FitnessDaily,
  type FocusSessionRecord,
  type GetBooksResponse,
  type GetCodingMilestonesResponse,
  type GetSettingsResponse,
  type GetVaultResponse,
  type HeatmapDay,
  type LearningLoopPayload,
  type PatchBookRequest,
  type PatchBookResponse,
  type PatchCodingMilestoneRequest,
  type PatchCodingMilestoneResponse,
  type PatchReadingInboxResponse,
  type PatchSettingsRequest,
  type PatchSettingsResponse,
  type Pillar,
  type ReadingInboxItem,
  type ReadingInboxSourceType,
  type SystemDiagnostics,
  type TodayLootReceipt,
  type UpsertFitnessDailyResponse,
  type VaultItem,
  type VocabCard,
  type VocabDeckKey,
  type WeeklyInsightsResponse,
  type WeeklyPillarDay,
  type WorkoutLog,
} from '@/types/compound';
import type { AssistRequest } from '@/lib/ai-assist';
import type {
  CreateWorkoutLogExtendedResponse,
  ExerciseHistorySummary,
  FitnessOverviewData,
} from '@/lib/fitness-meta';
import { normalizeCheckoutPayload, parseCheckoutText } from '@/lib/parser';
import type {
  CreateReadingInboxExtendedResponse,
  GetReadingInboxExtendedResponse,
  MentalModelCard,
  ReadingOverviewResponse,
} from '@/lib/reading-domain';
import {
  aggregateVocabDecksTelemetry,
  computeNextSrsStep,
  parseVocabCardsRawText,
  type GetVocabDecksResponse,
  type PatchVocabReviewResponse,
  type VocabReviewRating,
} from '@/lib/vocab-utils';
import {
  computeRoadmapSummary,
  normalizeHistoricalCodingItem,
  type HistoricalImportItemResult,
  type HistoricalImportResponse,
} from '@/lib/coding-utils';
import {
  DEFAULT_CODING_COMPANION_STATE,
  type LearningLoopPatchBody,
} from '@/lib/learning-loop-sync';
import {
  filterCommitmentsByWeek,
  getCommitmentWeekContext,
} from '@/lib/weekly-commitments';
import type {
  AiAssistResponse,
  AiStatusResponse,
  ApiResult,
  CheckoutJsonInput,
  CreateCommitmentInput,
  GetCommitmentsResponse,
  ImportCodingHistoryInput,
  InterrogateChatInput,
  InterrogateChatResponse,
  InterrogateStatusResponse,
  RetrySyncOutboxResponse,
  ReviewRating,
  SettingsBackupResponse,
  SyncOutboxItemView,
  SyncOutboxResponse,
  UpdateCommitmentInput,
} from './client';
import { CET4_SITE_URL, type V2AiUsageErrorCode } from './extended';
import {
  CARD_LINKS_STORAGE_KEY,
  normalizeCardLinks,
  type CardLink,
} from './card-echo';
import {
  addDays,
  buildFallbackCard,
  clampBookPage,
  computeOutputStats,
  pillarForSource,
  type AnalyzeRequest,
  type AnalyzeResult,
  type CardsResponse,
  type CreateCardInput,
  type KnowledgeCard,
  type RecallRequest,
  type RecallResult,
  type UpdateCardInput,
} from './output';
import { applyLocalCommitmentMutation, type WeeklyCommitmentRecord } from './v22';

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

function isDemoOffline(): boolean {
  return param('demo_net') === 'offline';
}

function demoNetworkError<T>(): ApiResult<T> {
  return { ok: false, error: '网络不通，稍后再试', code: 'NETWORK', status: 0 };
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
    verdict: { right: ['知道依赖数组控制重跑'], gaps: ['没提严格模式双执行与清理函数'] },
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

function seedBooks(today: string): BookItem[] {
  return [
    {
      id: uid(),
      title: '影响力',
      author: '罗伯特·西奥迪尼',
      category: '心理学',
      total_pages: 320,
      current_page: 86,
      status: 'reading',
      updated_at: `${today}T09:30:00.000Z`,
      created_at: `${addDays(today, -14)}T08:00:00.000Z`,
    },
    {
      id: uid(),
      title: '穷查理宝典',
      author: '彼得·考夫曼',
      category: '思维模型',
      total_pages: 480,
      current_page: 120,
      status: 'reading',
      updated_at: `${addDays(today, -2)}T18:00:00.000Z`,
      created_at: `${addDays(today, -30)}T08:00:00.000Z`,
    },
    {
      id: uid(),
      title: '原子习惯',
      author: '詹姆斯·克利尔',
      category: '习惯',
      total_pages: 260,
      current_page: 260,
      status: 'finished',
      updated_at: `${addDays(today, -10)}T20:00:00.000Z`,
      created_at: `${addDays(today, -45)}T08:00:00.000Z`,
    },
  ];
}

function seedMilestones(today: string): CodingMilestone[] {
  return [
    {
      id: uid(),
      sort_order: 1,
      phase: '第一阶段 · TypeScript 基础',
      title: '类型收窄与泛型工具类型',
      description: '掌握 discriminated union、Pick/Omit/ReturnType 与类型守卫',
      status: 'done',
      completed_at: `${addDays(today, -18)}T12:00:00.000Z`,
      key_takeaway: '尽量让非法状态无法被类型表达，减少运行时判空。',
      notion_url: null,
    },
    {
      id: uid(),
      sort_order: 2,
      phase: '第一阶段 · TypeScript 基础',
      title: 'Zod 运行时校验与前后端契约共享',
      description: '用 schema.safeParse 统一 API 入参边界校验',
      status: 'done',
      completed_at: `${addDays(today, -10)}T12:00:00.000Z`,
      key_takeaway: '类型只在编译期存在，网络边界一律过 Zod。',
      notion_url: null,
    },
    {
      id: uid(),
      sort_order: 3,
      phase: '第二阶段 · React 工程化',
      title: '自定义 Hook 与状态收敛模式',
      description: '拆分数据拉取与视图状态，避免 useEffect 级联触发',
      status: 'in_progress',
      completed_at: null,
      key_takeaway: null,
      notion_url: null,
    },
    {
      id: uid(),
      sort_order: 4,
      phase: '第二阶段 · React 工程化',
      title: 'Next.js App Router 路由缓存与动态渲染',
      description: '厘清 force-dynamic、no-store 与服务端组件边界',
      status: 'todo',
      completed_at: null,
      key_takeaway: null,
      notion_url: null,
    },
    {
      id: uid(),
      sort_order: 5,
      phase: '第三阶段 · 边缘部署与可观测性',
      title: 'Cloudflare Workers 约束与冷启动优化',
      description: '控制 bundle 体积、合理设置子请求超时与降级策略',
      status: 'todo',
      completed_at: null,
      key_takeaway: null,
      notion_url: null,
    },
  ];
}

function seedVocab(today: string): VocabCard[] {
  const mk = (
    deck: VocabDeckKey,
    word: string,
    phonetic: string | null,
    meaning: string,
    example: string | null,
    stage: number,
    dueOffset: number,
  ): VocabCard => ({
    id: uid(),
    deck,
    word,
    phonetic,
    meaning,
    example,
    stage,
    next_review_date: addDays(today, dueOffset),
    created_at: `${addDays(today, -7)}T08:00:00.000Z`,
  });

  return [
    // cet4: 8 cards (3 due)
    mk('cet4', 'ubiquitous', '/juːˈbɪk.wɪ.təs/', 'adj. 无处不在的，普遍存在的', 'Smartphones have become ubiquitous in daily life.', 1, 0),
    mk('cet4', 'inevitable', '/ɪnˈev.ɪ.tə.bəl/', 'adj. 不可避免的', 'Some delays are inevitable during peak season.', 0, 0),
    mk('cet4', 'mitigate', '/ˈmɪt.ɪ.ɡeɪt/', 'v. 缓解，减轻', 'We need steps to mitigate the risk.', 1, -1),
    mk('cet4', 'compromise', '/ˈkɒm.prə.maɪz/', 'v./n. 妥协，折中', 'Both sides reached a compromise.', 2, 3),
    mk('cet4', 'substantial', '/səbˈstæn.ʃəl/', 'adj. 大量的，实质性的', 'There has been substantial progress.', 4, 15),
    mk('cet4', 'deteriorate', '/dɪˈtɪə.ri.ə.reɪt/', 'v. 恶化，变坏', 'Air quality deteriorated rapidly.', 2, 5),
    mk('cet4', 'ambiguous', '/æmˈbɪɡ.ju.əs/', 'adj. 模棱两可的', 'The wording is deliberately ambiguous.', 4, 20),
    mk('cet4', 'plausible', '/ˈplɔː.zə.bəl/', 'adj. 貌似有理的，可信的', 'She gave a plausible explanation.', 3, 7),
    // coding: 4 cards
    mk('coding', 'idempotent', '/ˌaɪ.dɛmˈpoʊ.tənt/', 'adj. 幂等的', 'Retryable APIs should be idempotent.', 1, 0),
    mk('coding', 'deprecate', '/ˈdep.rə.keɪt/', 'v. 弃用，不推荐使用', 'This flag is deprecated in v3.', 2, 4),
    mk('coding', 'bottleneck', '/ˈbɒt.əl.nek/', 'n. 性能瓶颈', 'Database I/O became the main bottleneck.', 4, 18),
    mk('coding', 'heuristic', '/hjʊəˈrɪs.tɪk/', 'n./adj. 启发式（方法）', 'The scheduler uses a simple heuristic.', 1, 2),
    // tweet: 3 cards
    mk('tweet', 'ship fast', null, '快速上线迭代', 'Small teams ship fast and talk to users.', 2, 0),
    mk('tweet', 'skin in the game', null, '利益绑定，亲身入局', 'Listen to people with skin in the game.', 3, 6),
    mk('tweet', 'low-hanging fruit', null, '容易摘到的果子（低成本高回报项）', 'Fix the low-hanging fruit first.', 4, 14),
    // daily: 3 cards
    mk('daily', 'resilient', '/rɪˈzɪl.jənt/', 'adj. 有韧性的', 'Good sleep keeps you resilient.', 1, 0),
    mk('daily', 'figure out', null, '弄明白，想出办法', 'Let me figure out why it failed.', 4, 19),
    mk('daily', 'straightforward', '/ˌstreɪtˈfɔː.wəd/', 'adj. 直截了当的', 'The setup is pretty straightforward.', 2, 5),
  ];
}

function seedBodyweightTrend(today: string): Array<{ date: string; bodyweight_kg: number }> {
  const offsets = [-28, -25, -22, -19, -16, -14, -11, -8, -5, -3, -1, 0];
  const weights = [61.7, 61.8, 61.9, 61.8, 62.0, 62.1, 62.2, 62.1, 62.3, 62.4, 62.4, 62.5];
  return offsets.map((off, idx) => ({
    date: addDays(today, off),
    bodyweight_kg: weights[idx] ?? 62.5,
  }));
}

function seedOutbox(today: string): SyncOutboxItemView[] {
  return [
    {
      id: uid(),
      channel: 'notion',
      daily_log_id: null,
      title: '护城河的本质',
      log_date: addDays(today, -1),
      last_error: 'Notion API 超时（504），稍后可重试',
      attempts: 2,
      status: 'pending',
      created_at: `${addDays(today, -1)}T10:00:00.000Z`,
      updated_at: `${addDays(today, -1)}T10:05:00.000Z`,
    },
    {
      id: uid(),
      channel: 'sheets',
      daily_log_id: null,
      title: 'RAG 检索增强',
      log_date: addDays(today, -2),
      last_error: 'Google OAuth token 刷新失败',
      attempts: 1,
      status: 'pending',
      created_at: `${addDays(today, -2)}T14:00:00.000Z`,
      updated_at: `${addDays(today, -2)}T14:02:00.000Z`,
    },
    {
      id: uid(),
      channel: 'docs',
      daily_log_id: null,
      title: 'useEffect 依赖数组',
      log_date: addDays(today, -4),
      last_error: '目标文档权限不足（403）',
      attempts: 5,
      status: 'abandoned',
      created_at: `${addDays(today, -4)}T18:00:00.000Z`,
      updated_at: `${addDays(today, -3)}T08:00:00.000Z`,
    },
  ];
}

interface DemoState {
  cards: KnowledgeCard[];
  history: string[];
  sessions: Array<{ date: string; minutes: number }>;
  logs: WorkoutLog[];
  fitnessDaily: FitnessDaily;
  bodyweightTrend: Array<{ date: string; bodyweight_kg: number }>;
  books: BookItem[];
  inbox: ReadingInboxItem[];
  models: MentalModelCard[];
  commitments: WeeklyCommitmentRecord[];
  milestones: CodingMilestone[];
  vocab: VocabCard[];
  outbox: SyncOutboxItemView[];
  settings: AppSettings;
  diagnostics: SystemDiagnostics;
}

function seedReadingInbox(today: string): ReadingInboxItem[] {
  return [
    {
      id: uid(),
      source_type: 'book',
      source_title: '影响力',
      content: '互惠原理之所以强大，是因为社会演化对「只拿不还」的人有极强惩罚，先给一点小恩惠就会触发对方还债压力。',
      processed: false,
      created_at: `${today}T08:40:00.000Z`,
    },
    {
      id: uid(),
      source_type: 'tweet',
      source_title: '@naval',
      content: '代码和媒体是不需要别人许可的杠杆，哪怕你在睡觉，它们也在替你工作。',
      processed: false,
      created_at: `${addDays(today, -1)}T15:20:00.000Z`,
    },
    {
      id: uid(),
      source_type: 'idea',
      source_title: '复盘笔记',
      content: '写完代码不等于学会了，合上编辑器能用三句话讲清数据流向和失败边界才算。',
      processed: true,
      created_at: `${addDays(today, -3)}T21:10:00.000Z`,
    },
  ];
}

function seedMentalModels(today: string): MentalModelCard[] {
  return [
    {
      id: uid(),
      log_date: addDays(today, -2),
      pillar: 'reading',
      title: '承诺与一致效应',
      essence: '一旦人在公开场合写下或说出立场，大脑会自动合理化后续行为以维护自我一致感。',
      takeaways: [
        '小承诺会撬动大行动（登门槛效应）',
        '书面且公开的承诺约束力远高于心里默念',
        '警惕被销售用「微小免费试用」锁定身份认同',
      ],
      action_scenario: '每周复盘时把下周最难做的 1 件事写成具体 If-Then 规则，而不是空泛口号。',
      counterexample: '当外部环境发生根本变化时，盲目维护一致会演变为沉没成本谬误。',
      review_question: '什么时候「保持一致」会从自律优势变成决策陷阱？',
      tags: ['心理学', '影响力', '行为设计'],
      source_type: 'reading',
      full_notes: '来自《影响力》第 3 章。承诺一旦公开写下就会产生强烈自洽驱动力。',
      xp_earned: 0,
      notion_url: null,
      doc_ref: null,
      created_at: `${addDays(today, -2)}T11:00:00.000Z`,
    },
    {
      id: uid(),
      log_date: addDays(today, -5),
      pillar: 'reading',
      title: '能力圈边界原则',
      essence: '真正保护决策质量的不是能力圈有多大，而是你是否清楚边界画在哪里。',
      takeaways: [
        '边界内的判断靠第一性原理验证，边界外直接放进「太难」堆',
        '跨界前先用小成本实验探明隐含前提',
      ],
      action_scenario: '评估新技术选型时，先写下 3 个自己还不懂的风险点再决定是否上线。',
      counterexample: '过度保守地把自己锁死在旧能力圈里，会在范式转移时丧失适应力。',
      review_question: '如何区分「坚守能力圈」和「拒绝学习新事物」？',
      tags: ['芒格', '投资', '决策'],
      source_type: 'reading',
      full_notes: '来自《穷查理宝典》。知道自己不知道什么比聪明更值钱。',
      xp_earned: 0,
      notion_url: null,
      doc_ref: null,
      created_at: `${addDays(today, -5)}T16:30:00.000Z`,
    },
    {
      id: uid(),
      log_date: addDays(today, -8),
      pillar: 'reading',
      title: '身份驱动的习惯回路',
      essence: '长期习惯靠的不是咬牙坚持，而是用每一次微小行动给「我想成为的人」投票。',
      takeaways: [
        '把目标从结果（读完 20 本书）改成身份（每天读书的人）',
        '降低启动阻力到 2 分钟以内，先完成再优化质量',
      ],
      action_scenario: '晚上九点半把手机放客厅，书摊开放在书桌中央，只要求先读 2 页。',
      counterexample: '如果只停留在 2 分钟仪式感而从不渐进增加挑战，会陷入虚假勤奋。',
      review_question: '为什么「每天写 50 字」比「月底前写完一篇长文」更容易维持？',
      tags: ['习惯', '行为设计'],
      source_type: 'reading',
      full_notes: '来自《原子习惯》。身份认同是行为改变最深的一层。',
      xp_earned: 0,
      notion_url: null,
      doc_ref: null,
      created_at: `${addDays(today, -8)}T19:00:00.000Z`,
    },
    {
      id: uid(),
      log_date: addDays(today, -4),
      pillar: 'thinking',
      title: '逆向思维排雷法',
      essence: '与其空想怎样必然成功，不如先穷举所有会导致彻底失败的条件并逐一堵死。',
      takeaways: [
        '先问「怎样能保证这次项目必败」，往往能立刻暴露真实盲区',
        '规避愚蠢比追求天才更容易长期复利',
      ],
      action_scenario: '发版前 10 分钟列一张「最可能把线上搞挂的 3 件事」清单并逐项核验。',
      counterexample: '在从 0 到 1 探索未知创新时，仅靠避坑无法自动长出差异化价值。',
      review_question: '针对你当前最想推进的目标，列出 3 个能保证它失败的做法。',
      tags: ['思维模型', '芒格', '决策'],
      source_type: 'tweet',
      full_notes: '反过来想，总是反过来想。',
      xp_earned: 0,
      notion_url: null,
      doc_ref: null,
      created_at: `${addDays(today, -4)}T10:15:00.000Z`,
    },
    {
      id: uid(),
      log_date: addDays(today, -6),
      pillar: 'thinking',
      title: '二阶后果推演',
      essence: '一阶决策只看眼下爽不爽，高质量判断会继续追问「然后呢」与激励变形。',
      takeaways: [
        '短期降本措施如果牺牲了可维护性，二阶成本往往成倍反噬',
        '设计个人规则时要预判自己疲惫时会怎么钻空子',
      ],
      action_scenario: '引入任何新工具或流程前，先推演 1 个月后维护成本最高的一步。',
      counterexample: '在信息极度不足的小决策上过度推演二阶后果，只会导致分析瘫痪。',
      review_question: '举一个你最近做过的「一阶舒服、二阶难受」的选择。',
      tags: ['思维模型', '决策'],
      source_type: 'tweet',
      full_notes: '霍华德·马克斯称之为第二层思维。',
      xp_earned: 0,
      notion_url: null,
      doc_ref: null,
      created_at: `${addDays(today, -6)}T14:00:00.000Z`,
    },
    {
      id: uid(),
      log_date: addDays(today, -1),
      pillar: 'reading',
      title: '推进《影响力》至 p.86 (+12页)',
      essence: '推进《影响力》至 p.86 (+12页)',
      takeaways: ['推进《影响力》至 p.86 (+12页)'],
      action_scenario: '快速回想本次极速记录',
      counterexample: null,
      review_question: '复习刚才读的页码',
      tags: ['阅读进度'],
      source_type: 'quick_loot',
      full_notes: '',
      xp_earned: 0,
      notion_url: null,
      doc_ref: null,
      created_at: `${addDays(today, -1)}T22:00:00.000Z`,
    },
  ];
}

function seedCommitments(today: string): WeeklyCommitmentRecord[] {
  const ctx = getCommitmentWeekContext(today);
  return [
    {
      id: uid(),
      week_key: ctx.currentWeekKey,
      pillar: 'english',
      trigger_if: '早上打开电脑前',
      action_then: '先刷完今日到期词卡再看消息',
      completed: false,
      completed_at: null,
      created_at: `${today}T08:00:00.000Z`,
    },
    {
      id: uid(),
      week_key: ctx.currentWeekKey,
      pillar: 'reading',
      trigger_if: '晚上 21:30 洗漱完',
      action_then: '把手机放客厅，至少读 15 页《影响力》并写一条输出',
      completed: false,
      completed_at: null,
      created_at: `${today}T08:05:00.000Z`,
    },
    {
      id: uid(),
      week_key: ctx.currentWeekKey,
      pillar: 'coding',
      trigger_if: '解完一个线上或构建报错',
      action_then: '立刻用 3 句话写下根因，不急着切去下一个任务',
      completed: true,
      completed_at: `${today}T10:30:00.000Z`,
      created_at: `${addDays(today, -1)}T09:00:00.000Z`,
    },
    {
      id: uid(),
      week_key: ctx.prevWeekKey,
      pillar: 'thinking',
      trigger_if: '刷到想转发的观点推文',
      action_then: '先问它的反例是什么，再决定要不要收进灵感箱',
      completed: false,
      completed_at: null,
      created_at: `${addDays(today, -7)}T12:00:00.000Z`,
    },
  ];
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
            enrolled: true,
          },
        };
      });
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
      srs: { stage: 0, next_review_date: addDays(today, 2), review_count: 0, is_due: false, enrolled: false },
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
    fitnessDaily: {
      log_date: today,
      bodyweight_kg: 62.5,
      protein_taken: true,
      creatine_taken: false,
      split_type: 'chest',
      updated_at: `${today}T08:30:00.000Z`,
    },
    bodyweightTrend: empty ? [] : seedBodyweightTrend(today),
    books: empty ? [] : seedBooks(today),
    inbox: empty ? [] : seedReadingInbox(today),
    models: empty ? [] : seedMentalModels(today),
    commitments: empty || param('demo_commitments') === 'empty' ? [] : seedCommitments(today),
    milestones: empty ? [] : seedMilestones(today),
    vocab: empty ? [] : seedVocab(today),
    outbox: empty ? [] : seedOutbox(today),
    settings: {
      english_site_url: CET4_SITE_URL,
      daily_targets: { english: 60, coding: 60, reading: 45, fitness: 45 },
      preferences: { ...DEFAULT_WORKBENCH_PREFERENCES },
    },
    diagnostics: {
      supabase_configured: true,
      notion_configured: true,
      google_sheets_configured: false,
      google_docs_configured: false,
      n8n_configured: true,
      pin_enabled: true,
      server_timezone: 'Asia/Shanghai',
      display_timezone: 'Asia/Shanghai',
    },
  };
  return state;
}

function buildResponse(): CardsResponse {
  const s = getState();
  const today = todayStr();
  return {
    ok: true,
    today,
    cards: [...s.cards],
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
  if (param('demo_ai') === 'slow') {
    await wait(8000);
  } else {
    await wait(input.mode === 'reasoning' ? 900 : 450);
  }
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
  if (isDemoOffline()) {
    await wait(120);
    return demoNetworkError();
  }
  await wait(250);
  const s = getState();
  const today = todayStr();
  const enrolled = input.enqueue_review === true;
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
    srs: { stage: 0, next_review_date: addDays(today, 1), review_count: 0, is_due: false, enrolled },
  };
  s.cards = [card, ...s.cards];
  return { ok: true, data: card };
}

export async function demoUpdateCard(input: UpdateCardInput): Promise<ApiResult<KnowledgeCard>> {
  await wait(200);
  const s = getState();
  const today = todayStr();
  const idx = s.cards.findIndex((c) => c.id === input.id);
  if (idx < 0) return { ok: false, error: '卡片不存在', status: 404 };
  const prev = s.cards[idx]!;
  const { enqueue_review, ...rest } = input;
  const nextSrs =
    enqueue_review === undefined
      ? prev.srs
      : enqueue_review
        ? {
            ...prev.srs,
            enrolled: true,
            next_review_date: prev.srs.next_review_date || addDays(today, 1),
            is_due: (prev.srs.next_review_date || addDays(today, 1)) <= today,
          }
        : {
            ...prev.srs,
            enrolled: false,
            is_due: false,
          };
  const next: KnowledgeCard = {
    ...prev,
    ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)),
    id: prev.id,
    srs: nextSrs,
  } as KnowledgeCard;
  s.cards = s.cards.map((c, i) => (i === idx ? next : c));
  return { ok: true, data: next };
}

export async function demoDeleteCard(id: string): Promise<ApiResult<{ id: string }>> {
  const s = getState();
  s.cards = s.cards.filter((c) => c.id !== id);
  return { ok: true, data: { id } };
}

export async function demoFetchCardLinks(): Promise<
  ApiResult<{ ok: true; links: CardLink[]; configured?: boolean; warning?: string }>
> {
  await wait(80);
  if (typeof window === 'undefined') {
    return { ok: true, data: { ok: true, links: [], configured: true } };
  }
  try {
    const raw = window.localStorage.getItem(CARD_LINKS_STORAGE_KEY);
    const links = raw ? normalizeCardLinks(JSON.parse(raw)) : [];
    return { ok: true, data: { ok: true, links, configured: true } };
  } catch {
    return { ok: true, data: { ok: true, links: [], configured: true } };
  }
}

export async function demoSaveCardLinks(
  links: CardLink[],
): Promise<ApiResult<{ ok: true; links: CardLink[] }>> {
  if (isDemoOffline()) {
    await wait(120);
    return demoNetworkError();
  }
  await wait(80);
  const normalized = normalizeCardLinks(links);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CARD_LINKS_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore storage quota errors
    }
  }
  return { ok: true, data: { ok: true, links: normalized } };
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
    c.id === id
      ? { ...c, srs: { ...c.srs, enrolled: true, is_due: false, next_review_date: next, review_count: c.srs.review_count + 1 } }
      : c,
  );
  return { ok: true, data: { next_review_date: next } };
}

// ---------------------------------------------------------------------------
// 书架
// ---------------------------------------------------------------------------

export async function demoFetchBooks(): Promise<ApiResult<GetBooksResponse>> {
  await wait(80);
  const s = getState();
  return { ok: true, data: { ok: true, books: [...s.books] } };
}

export async function demoCreateBook(input: CreateBookRequest): Promise<ApiResult<CreateBookResponse>> {
  await wait(120);
  const s = getState();
  const total = Math.max(1, input.total_pages ?? 100);
  const current = clampBookPage(input.current_page ?? 0, total);
  const status = input.status ?? (current >= total ? 'finished' : 'reading');
  const now = new Date().toISOString();
  const book: BookItem = {
    id: uid(),
    title: input.title.trim(),
    author: input.author?.trim() || null,
    category: input.category?.trim() || null,
    total_pages: total,
    current_page: status === 'finished' && current === 0 ? total : current,
    status,
    updated_at: now,
    created_at: now,
  };
  s.books = [book, ...s.books];
  return { ok: true, data: { ok: true, book } };
}

export async function demoUpdateBook(input: PatchBookRequest): Promise<ApiResult<PatchBookResponse>> {
  await wait(120);
  const s = getState();
  const idx = s.books.findIndex((b) => b.id === input.id);
  if (idx < 0) return { ok: false, error: '未找到指定书籍', status: 404 };
  const prev = s.books[idx]!;
  const total = Math.max(1, input.total_pages ?? prev.total_pages);
  const current = clampBookPage(input.current_page ?? prev.current_page, total);
  const nextStatus =
    input.status ?? (current >= total && current > prev.current_page ? 'finished' : prev.status);
  const updated: BookItem = {
    ...prev,
    title: input.title?.trim() || prev.title,
    author: input.author !== undefined ? input.author?.trim() || null : prev.author,
    category: input.category !== undefined ? input.category?.trim() || null : prev.category,
    total_pages: total,
    current_page: nextStatus === 'finished' && input.status === 'finished' && input.current_page === undefined ? total : current,
    status: nextStatus,
    updated_at: new Date().toISOString(),
  };
  s.books[idx] = updated;
  return { ok: true, data: { ok: true, book: updated } };
}

export async function demoDeleteBook(id: string): Promise<ApiResult<DeleteBookResponse>> {
  await wait(100);
  const s = getState();
  s.books = s.books.filter((b) => b.id !== id);
  return { ok: true, data: { ok: true, id } };
}

// ---------------------------------------------------------------------------
// 编程路线图 & 学习闭环
// ---------------------------------------------------------------------------

export async function demoFetchCodingRoadmap(): Promise<ApiResult<GetCodingMilestonesResponse>> {
  await wait(80);
  const s = getState();
  const sorted = [...s.milestones].sort((a, b) => a.sort_order - b.sort_order);
  return {
    ok: true,
    data: { ok: true, milestones: sorted, summary: computeRoadmapSummary(sorted) },
  };
}

export async function demoCreateMilestone(
  input: CreateCodingMilestoneRequest,
): Promise<ApiResult<CreateCodingMilestoneResponse>> {
  await wait(120);
  const s = getState();
  const maxOrder = s.milestones.reduce((m, it) => Math.max(m, it.sort_order), 0);
  const milestone: CodingMilestone = {
    id: uid(),
    sort_order: input.sort_order ?? maxOrder + 1,
    phase: input.phase.trim(),
    title: input.title.trim(),
    description: input.description?.trim() || null,
    status: input.status ?? 'todo',
    completed_at: input.status === 'done' ? new Date().toISOString() : null,
    key_takeaway: input.key_takeaway?.trim() || null,
    notion_url: input.notion_url?.trim() || null,
  };
  s.milestones = [...s.milestones, milestone];
  return { ok: true, data: { ok: true, milestone } };
}

export async function demoUpdateMilestone(
  input: PatchCodingMilestoneRequest,
): Promise<ApiResult<PatchCodingMilestoneResponse>> {
  await wait(120);
  const s = getState();
  const idx = s.milestones.findIndex((m) => m.id === input.id);
  if (idx < 0) return { ok: false, error: '未找到节点', status: 404 };
  const prev = s.milestones[idx]!;
  const nextStatus = input.status ?? prev.status;
  const updated: CodingMilestone = {
    ...prev,
    phase: input.phase?.trim() || prev.phase,
    title: input.title?.trim() || prev.title,
    description: input.description !== undefined ? input.description?.trim() || null : prev.description,
    key_takeaway: input.key_takeaway !== undefined ? input.key_takeaway?.trim() || null : prev.key_takeaway,
    status: nextStatus,
    completed_at: nextStatus === 'done' ? prev.completed_at ?? new Date().toISOString() : null,
  };
  s.milestones[idx] = updated;
  return { ok: true, data: { ok: true, milestone: updated } };
}

export async function demoDeleteMilestone(id: string): Promise<ApiResult<DeleteCodingMilestoneResponse>> {
  await wait(100);
  const s = getState();
  s.milestones = s.milestones.filter((m) => m.id !== id);
  return { ok: true, data: { ok: true, id } };
}

export async function demoFetchLearningLoop(): Promise<ApiResult<LearningLoopPayload>> {
  await wait(80);
  const today = todayStr();
  return {
    ok: true,
    data: {
      ok: true,
      book_toc: {},
      coding_companion: {
        activeMode: 'project',
        activeTopic: 'React 工程化',
        activeSourceUrl: '',
        milestoneSourceUrls: {},
        notes: [
          {
            id: 'demo-note-1',
            tag: 'error',
            content: 'Next.js 路由里未加 force-dynamic 时，GET 响应在边缘可能被缓存。',
            topic: 'Next.js App Router',
            mode: 'debug',
            createdAt: `${addDays(today, -1)}T14:00:00.000Z`,
          },
          {
            id: 'demo-note-2',
            tag: 'insight',
            content: '把表单草稿与服务端回填拆开，避免每次刷新把用户输入冲掉。',
            topic: 'React 状态管理',
            mode: 'project',
            createdAt: `${addDays(today, -3)}T11:20:00.000Z`,
          },
        ],
      },
      configured: true,
    },
  };
}

export async function demoPatchLearningLoop(
  patch: LearningLoopPatchBody,
): Promise<ApiResult<LearningLoopPayload>> {
  await wait(60);
  return {
    ok: true,
    data: {
      ok: true,
      book_toc: patch.book_toc ?? {},
      book_toc_meta: patch.book_toc_meta ?? {},
      coding_companion: patch.coding_companion ?? DEFAULT_CODING_COMPANION_STATE,
      configured: true,
    },
  };
}

// ---------------------------------------------------------------------------
// 英语词库
// ---------------------------------------------------------------------------

export async function demoFetchVocabDecks(params?: {
  deck?: VocabDeckKey | 'all';
  dueOnly?: boolean;
  limit?: number;
}): Promise<ApiResult<GetVocabDecksResponse>> {
  await wait(80);
  const s = getState();
  const today = todayStr();
  const agg = aggregateVocabDecksTelemetry(s.vocab, today);
  const deckFilter = params?.deck ?? 'all';
  const filtered = s.vocab.filter((c) => {
    if (deckFilter !== 'all' && c.deck !== deckFilter) return false;
    if (params?.dueOnly && c.next_review_date > today) return false;
    return true;
  });
  const limit = params?.limit ?? 500;
  return {
    ok: true,
    data: {
      ok: true,
      today,
      ...agg,
      cards: filtered.slice(0, limit),
      filtered_count: filtered.length,
      cards_truncated: filtered.length > limit,
      configured: true,
    },
  };
}

export async function demoReviewVocab(
  id: string,
  rating: VocabReviewRating,
): Promise<ApiResult<PatchVocabReviewResponse>> {
  await wait(100);
  const s = getState();
  const today = todayStr();
  const idx = s.vocab.findIndex((c) => c.id === id);
  if (idx < 0) return { ok: false, error: '词卡不存在', status: 404 };
  const prev = s.vocab[idx]!;
  const { newStage, intervalDays } = computeNextSrsStep(rating, prev.stage);
  const nextReviewDate = addDays(today, intervalDays);
  const updated: VocabCard = { ...prev, stage: newStage, next_review_date: nextReviewDate };
  s.vocab[idx] = updated;
  return {
    ok: true,
    data: {
      ok: true,
      card: updated,
      rating,
      previous_stage: prev.stage,
      new_stage: newStage,
      interval_days: intervalDays,
      next_review_date: nextReviewDate,
      xp_earned: 5,
      total_xp: 1200,
    },
  };
}

export async function demoImportVocab(
  deck: VocabDeckKey,
  rawText: string,
): Promise<ApiResult<CreateVocabCardsResponse>> {
  await wait(120);
  const s = getState();
  const today = todayStr();
  const parsed = parseVocabCardsRawText(rawText);
  if (parsed.length === 0) {
    return { ok: false, error: '没有解析出有效词条，试试每行一个：word - 释义', status: 400 };
  }
  const existing = new Set(
    s.vocab.filter((c) => c.deck === deck).map((c) => c.word.toLowerCase()),
  );
  const inserted: VocabCard[] = [];
  let skipped = 0;
  for (const item of parsed) {
    if (existing.has(item.word.toLowerCase())) {
      skipped += 1;
      continue;
    }
    existing.add(item.word.toLowerCase());
    const card: VocabCard = {
      id: uid(),
      deck,
      word: item.word,
      phonetic: item.phonetic,
      meaning: item.meaning,
      example: item.example,
      stage: 0,
      next_review_date: today,
      created_at: new Date().toISOString(),
    };
    inserted.push(card);
  }
  s.vocab = [...inserted, ...s.vocab];
  return {
    ok: true,
    data: { ok: true, inserted_count: inserted.length, skipped_count: skipped, cards: inserted },
  };
}

// ---------------------------------------------------------------------------
// 周复盘
// ---------------------------------------------------------------------------

export async function demoFetchWeeklyInsights(): Promise<ApiResult<WeeklyInsightsResponse>> {
  await wait(100);
  const s = getState();
  const today = todayStr();
  const agg = aggregateVocabDecksTelemetry(s.vocab, today);
  const roadmap = computeRoadmapSummary(s.milestones);
  const readingCount = s.books.filter((b) => b.status === 'reading').length;
  const finishedCount = s.books.filter((b) => b.status === 'finished').length;

  const data: WeeklyInsightsResponse = {
    ok: true,
    generated_date: today,
    window: {
      current_start: addDays(today, -6),
      current_end: today,
      prev_start: addDays(today, -13),
      prev_end: addDays(today, -7),
    },
    summary: {
      current_minutes: 425,
      prev_minutes: 360,
      minutes_delta_pct: 18,
      current_xp: 680,
      prev_xp: 540,
      xp_delta_pct: 26,
      current_logs: 9,
      prev_logs: 7,
      active_days: 6,
      perfect_days: 3,
      current_streak: 6,
      best_streak: 14,
      shield_remaining: 2,
      level: 8,
      total_xp: 3420,
    },
    pillars: [
      { pillar: 'coding', current_minutes: 155, prev_minutes: 120, delta_minutes: 35, delta_pct: 29, current_logs: 3, prev_logs: 2, weekly_target_minutes: 420, target_completion_pct: 37 },
      { pillar: 'reading', current_minutes: 110, prev_minutes: 95, delta_minutes: 15, delta_pct: 16, current_logs: 2, prev_logs: 2, weekly_target_minutes: 315, target_completion_pct: 35 },
      { pillar: 'english', current_minutes: 85, prev_minutes: 90, delta_minutes: -5, delta_pct: -6, current_logs: 2, prev_logs: 2, weekly_target_minutes: 420, target_completion_pct: 20 },
      { pillar: 'fitness', current_minutes: 75, prev_minutes: 55, delta_minutes: 20, delta_pct: 36, current_logs: 2, prev_logs: 1, weekly_target_minutes: 315, target_completion_pct: 24 },
    ],
    diagnosis: {
      strongest_pillar: 'coding',
      weakest_pillar: 'english',
      headline: '本周输出节奏很稳，编程与阅读连续推进，英语略微掉队。',
      suggestion: '下周把四级错词清完，每天固定先做 15 分钟词卡再开编程任务。',
    },
    milestones: {
      fitness_sets_7d: 26,
      fitness_prs_7d: 2,
      fitness_top_pr: '平板卧推 62.5kg×6',
      protein_days_7d: 6,
      creatine_days_7d: 5,
      latest_bodyweight_kg: s.fitnessDaily.bodyweight_kg,
      bodyweight_delta_kg: 0.8,
      vocab_total: agg.total_count,
      vocab_due: agg.due_count,
      vocab_mastered: agg.mastered_count,
      coding_done: roadmap.done,
      coding_total: roadmap.total,
      books_reading: readingCount,
      books_finished: finishedCount,
      inbox_pending: 0,
    },
    top_tags: [
      { tag: 'AI', count: 3 },
      { tag: '投资', count: 2 },
      { tag: '芒格', count: 2 },
      { tag: 'React', count: 1 },
    ],
    highlights: s.cards.slice(0, 3).map((c) => ({
      id: c.id,
      log_date: c.date,
      pillar: c.source === 'book' ? 'reading' : c.source === 'coding' ? 'coding' : c.source === 'english' ? 'english' : 'thinking',
      title: c.title,
      loot_summary: c.core,
      takeaways: [c.core],
      tags: c.tags,
    })),
    weekly_review_prompt:
      '回顾这 7 天：1) 哪一条输出真正纠正了你之前的误解？2) 英语时间略低是因为入口阻力还是精力分配？3) 下周只保留一个最小必做动作是什么？',
    configured: true,
    warning: null,
  };
  return { ok: true, data };
}

// ---------------------------------------------------------------------------
// 健身
// ---------------------------------------------------------------------------

function demoTodayLogs(today: string): WorkoutLog[] {
  const mk = (
    name: string,
    split: WorkoutLog['split_type'],
    w: number,
    r: number,
    minAgo: number,
    pr = false,
  ): WorkoutLog => ({
    id: uid(),
    log_date: today,
    split_type: split,
    exercise_name: name,
    weight_kg: w,
    reps: r,
    sets: 1,
    is_pr: pr,
    notes: null,
    created_at: new Date(Date.now() - minAgo * 60_000).toISOString(),
  });
  return [
    mk('上斜哑铃卧推', 'chest', 22.5, 10, 4),
    mk('平板卧推', 'chest', 62.5, 6, 12, true),
    mk('平板卧推', 'chest', 60, 8, 16),
    mk('平板卧推', 'chest', 60, 8, 20),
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
    杠铃深蹲: {
      exercise_name: '杠铃深蹲',
      normalized_key: '杠铃深蹲',
      last: snap('杠铃深蹲', 85, 5, addDays(today, -2)),
      previous_session: snap('杠铃深蹲', 82.5, 5, addDays(today, -9)),
      best_pr: snap('杠铃深蹲', 85, 5, addDays(today, -2)),
      max_weight: snap('杠铃深蹲', 85, 5, addDays(today, -2)),
      total_entries: 12,
    },
  };
  const prRecords: WorkoutLog[] = [
    {
      id: 'demo-pr-1',
      log_date: today,
      split_type: 'chest',
      exercise_name: '平板卧推',
      weight_kg: 62.5,
      reps: 6,
      sets: 1,
      is_pr: true,
      notes: null,
      created_at: `${today}T10:00:00.000Z`,
    },
    {
      id: 'demo-pr-2',
      log_date: addDays(today, -2),
      split_type: 'legs',
      exercise_name: '杠铃深蹲',
      weight_kg: 85,
      reps: 5,
      sets: 1,
      is_pr: true,
      notes: null,
      created_at: `${addDays(today, -2)}T10:00:00.000Z`,
    },
    {
      id: 'demo-pr-3',
      log_date: addDays(today, -5),
      split_type: 'back',
      exercise_name: '高位下拉',
      weight_kg: 55,
      reps: 10,
      sets: 1,
      is_pr: true,
      notes: null,
      created_at: `${addDays(today, -5)}T10:00:00.000Z`,
    },
  ];
  const trend = s.bodyweightTrend;
  const latestBw = s.fitnessDaily.bodyweight_kg ?? (trend.length > 0 ? trend[trend.length - 1]!.bodyweight_kg : null);
  const deltaBw =
    trend.length >= 2 && latestBw !== null
      ? Math.round((latestBw - trend[0]!.bodyweight_kg) * 10) / 10
      : null;

  const data: FitnessOverviewData = {
    ok: true,
    date: today,
    daily: { ...s.fitnessDaily },
    recent_daily: [{ ...s.fitnessDaily }],
    today_logs: s.logs,
    recent_logs: s.logs,
    pr_records: prRecords,
    exerciseHistoryMap: history,
    bodyweight_trend_30d: trend,
    recent_splits_7d: [],
    muscle_load_7d: {
      sets_by_group: { chest: 10, back: 8, legs: 6, shoulders: 4, arms: 3, core: 2 },
      total_sets: 33,
      window_start: addDays(today, -6),
      window_end: today,
    },
    latest_bodyweight_kg: latestBw,
    bodyweight_delta_30d: deltaBw,
    configured: true,
  };
  return { ok: true, data };
}

export async function demoUpdateFitnessDaily(patch: {
  bodyweight_kg?: number | null;
  protein_taken?: boolean;
  creatine_taken?: boolean;
}): Promise<ApiResult<UpsertFitnessDailyResponse>> {
  await wait(100);
  const s = getState();
  const today = todayStr();
  s.fitnessDaily = {
    ...s.fitnessDaily,
    ...(patch.bodyweight_kg !== undefined ? { bodyweight_kg: patch.bodyweight_kg } : {}),
    ...(patch.protein_taken !== undefined ? { protein_taken: patch.protein_taken } : {}),
    ...(patch.creatine_taken !== undefined ? { creatine_taken: patch.creatine_taken } : {}),
    updated_at: new Date().toISOString(),
  };
  if (typeof patch.bodyweight_kg === 'number') {
    const idx = s.bodyweightTrend.findIndex((p) => p.date === today);
    if (idx >= 0) s.bodyweightTrend[idx] = { date: today, bodyweight_kg: patch.bodyweight_kg };
    else s.bodyweightTrend = [...s.bodyweightTrend, { date: today, bodyweight_kg: patch.bodyweight_kg }];
  }
  return { ok: true, data: { ok: true, daily: { ...s.fitnessDaily } } };
}

export async function demoLogSet(
  input: CreateWorkoutLogRequest,
): Promise<ApiResult<CreateWorkoutLogExtendedResponse>> {
  if (isDemoOffline()) {
    await wait(120);
    return demoNetworkError();
  }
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

// ---------------------------------------------------------------------------
// 运维与设置（AI 状态 / 同步队列 / 设置 / 备份）
// ---------------------------------------------------------------------------

export async function demoFetchAiStatus(): Promise<ApiResult<AiStatusResponse>> {
  await wait(100);
  const errParam = param('demo_usage_error');
  const validErrs: V2AiUsageErrorCode[] = [
    'timeout',
    'http_401',
    'http_403',
    'http_404',
    'http_429',
    'http_5xx',
    'bad_json',
    'network_error',
  ];
  const usageError: V2AiUsageErrorCode | null =
    errParam === '403'
      ? 'http_403'
      : errParam && (validErrs as string[]).includes(errParam)
        ? (errParam as V2AiUsageErrorCode)
        : null;

  return {
    ok: true,
    data: {
      ok: true,
      configured: true,
      provider_label: 'AMD Radeon AI 网关',
      model_fast: 'DeepSeek-V4.1-Flash',
      model_reasoning: 'DeepSeek-V4.1-Flash',
      fallback_models: ['GLM-5.3-Flash', 'DeepSeek-V4-Flash'],
      usage: usageError
        ? null
        : {
            remaining: 4.2,
            daily_limit: 5,
            used: 0.8,
            rpm_limit: 60,
            reset_at: null,
            today_requests: 14,
            today_tokens: 8200,
          },
      usage_error: usageError,
    },
  };
}

export async function demoFetchSyncOutbox(): Promise<ApiResult<SyncOutboxResponse>> {
  await wait(80);
  const s = getState();
  return {
    ok: true,
    data: {
      ok: true,
      configured: true,
      pending_count: s.outbox.filter((i) => i.status === 'pending' || i.status === 'processing').length,
      abandoned_count: s.outbox.filter((i) => i.status === 'abandoned').length,
      items: [...s.outbox],
    },
  };
}

export async function demoRetrySyncOutbox(opts?: {
  include_abandoned?: boolean;
}): Promise<ApiResult<RetrySyncOutboxResponse>> {
  await wait(180);
  const s = getState();
  const toResolve = s.outbox.filter((i) =>
    opts?.include_abandoned ? true : i.status === 'pending' || i.status === 'processing',
  );
  s.outbox = opts?.include_abandoned
    ? []
    : s.outbox.filter((i) => i.status === 'abandoned');
  return {
    ok: true,
    data: {
      ok: true,
      processed: toResolve.length,
      resolved: toResolve.length,
      skipped: 0,
      failed: 0,
      abandoned: 0,
    },
  };
}

export async function demoFetchSettings(): Promise<ApiResult<GetSettingsResponse>> {
  await wait(80);
  const s = getState();
  return {
    ok: true,
    data: {
      ok: true,
      settings: {
        ...s.settings,
        daily_targets: { ...s.settings.daily_targets },
      },
      diagnostics: { ...s.diagnostics },
      configured: true,
    },
  };
}

export async function demoPatchSettings(
  input: PatchSettingsRequest,
): Promise<ApiResult<PatchSettingsResponse>> {
  await wait(120);
  const s = getState();
  s.settings = {
    ...s.settings,
    ...(input.english_site_url !== undefined ? { english_site_url: input.english_site_url } : {}),
    daily_targets: {
      ...s.settings.daily_targets,
      ...(input.daily_targets ?? {}),
    },
  };
  return {
    ok: true,
    data: {
      ok: true,
      settings: {
        ...s.settings,
        daily_targets: { ...s.settings.daily_targets },
      },
    },
  };
}

export async function demoFetchSettingsBackup(): Promise<ApiResult<SettingsBackupResponse>> {
  await wait(100);
  const s = getState();
  const today = todayStr();
  return {
    ok: true,
    data: {
      ok: true,
      version: 'compoundos-v8-demo',
      exported_at: new Date().toISOString(),
      date: today,
      configured: true,
      counts: {
        daily_logs: s.cards.length,
        books: s.books.length,
        coding_milestones: s.milestones.length,
        vocab_cards: s.vocab.length,
        workout_logs: s.logs.length,
      },
      data: {
        cards: s.cards,
        books: s.books,
        coding_milestones: s.milestones,
        vocab_cards: s.vocab,
        workout_logs: s.logs,
      },
    },
  };
}

// ---------------------------------------------------------------------------
// v2.2 演示接口：阅读总览 / 灵感收件箱 / 词包与删词 / 编程历史导入 / 承诺 / 贴 JSON / 多轮拷问
// ---------------------------------------------------------------------------

export async function demoFetchReadingOverview(): Promise<ApiResult<ReadingOverviewResponse>> {
  await wait(90);
  const s = getState();
  const unprocessed = s.inbox.filter((i) => !i.processed);
  const processedCount = s.inbox.filter((i) => i.processed).length;
  return {
    ok: true,
    data: {
      ok: true,
      books: [...s.books],
      inbox: unprocessed,
      unprocessed_inbox_count: unprocessed.length,
      processed_inbox_count: processedCount,
      models: [...s.models],
      book_chapters: {},
      configured: true,
      warning: null,
    },
  };
}

export async function demoFetchReadingInbox(
  processed: 'false' | 'true' | 'all' = 'all',
): Promise<ApiResult<GetReadingInboxExtendedResponse & { configured?: boolean; warning?: string }>> {
  await wait(70);
  const s = getState();
  const items =
    processed === 'true'
      ? s.inbox.filter((i) => i.processed)
      : processed === 'false'
        ? s.inbox.filter((i) => !i.processed)
        : [...s.inbox];
  return {
    ok: true,
    data: {
      ok: true,
      items,
      unprocessed_count: s.inbox.filter((i) => !i.processed).length,
      processed_count: s.inbox.filter((i) => i.processed).length,
      configured: true,
    },
  };
}

export async function demoCreateReadingInbox(input: {
  source_type?: ReadingInboxSourceType;
  source_title?: string | null;
  content: string;
}): Promise<ApiResult<CreateReadingInboxExtendedResponse>> {
  if (isDemoOffline()) {
    await wait(120);
    return demoNetworkError();
  }
  await wait(90);
  const clean = input.content.trim();
  if (!clean) return { ok: false, error: '闪记内容不能为空', status: 400 };
  const s = getState();
  const item: ReadingInboxItem = {
    id: uid(),
    source_type: input.source_type ?? 'idea',
    source_title: input.source_title?.trim() || null,
    content: clean,
    processed: false,
    created_at: new Date().toISOString(),
  };
  s.inbox = [item, ...s.inbox];
  return { ok: true, data: { ok: true, item, xp_earned: 0 } };
}

export async function demoSetReadingInboxProcessed(input: {
  ids?: string[];
  id?: string;
  processed: boolean;
}): Promise<ApiResult<PatchReadingInboxResponse>> {
  await wait(80);
  const s = getState();
  const idSet = new Set([...(input.ids ?? []), ...(input.id ? [input.id] : [])]);
  let updated = 0;
  s.inbox = s.inbox.map((item) => {
    if (!idSet.has(item.id)) return item;
    updated += 1;
    return { ...item, processed: input.processed };
  });
  return { ok: true, data: { ok: true, updated_count: updated } };
}

export async function demoDeleteReadingInbox(
  id: string,
): Promise<ApiResult<DeleteReadingInboxResponse>> {
  await wait(80);
  const s = getState();
  s.inbox = s.inbox.filter((item) => item.id !== id);
  return { ok: true, data: { ok: true, id } };
}

export async function demoImportVocabCards(
  deck: VocabDeckKey,
  cards: CreateVocabCardInput[],
): Promise<ApiResult<CreateVocabCardsResponse>> {
  await wait(120);
  const s = getState();
  const today = todayStr();
  const existing = new Set(
    s.vocab.map((c) => `${c.deck}::${c.word.trim().toLowerCase()}`),
  );
  const inserted: VocabCard[] = [];
  let skipped = 0;
  for (const item of cards) {
    const cleanWord = item.word.trim();
    if (!cleanWord) continue;
    const targetDeck = item.deck ?? deck;
    const key = `${targetDeck}::${cleanWord.toLowerCase()}`;
    if (existing.has(key)) {
      skipped += 1;
      continue;
    }
    existing.add(key);
    inserted.push({
      id: uid(),
      deck: targetDeck,
      word: cleanWord,
      phonetic: item.phonetic?.trim() || null,
      meaning: item.meaning?.trim() || null,
      example: item.example?.trim() || null,
      stage: 0,
      next_review_date: today,
      created_at: new Date().toISOString(),
    });
  }
  s.vocab = [...inserted, ...s.vocab];
  return {
    ok: true,
    data: {
      ok: true,
      inserted_count: inserted.length,
      skipped_count: skipped,
      cards: inserted,
    },
  };
}

export async function demoDeleteVocabCard(
  id: string,
): Promise<ApiResult<DeleteVocabCardResponse>> {
  await wait(80);
  const s = getState();
  s.vocab = s.vocab.filter((c) => c.id !== id);
  return { ok: true, data: { ok: true, id } };
}

export async function demoImportCodingHistory(
  input: ImportCodingHistoryInput,
): Promise<ApiResult<HistoricalImportResponse>> {
  await wait(180);
  const s = getState();
  const rawList = Array.isArray(input.items) ? input.items : [];
  if (rawList.length === 0) {
    return { ok: false, error: '没有可导入的历史记录', status: 400 };
  }
  const results: HistoricalImportItemResult[] = [];
  let importedCount = 0;
  let failedCount = 0;
  let roadmapSyncedCount = 0;
  const maxOrder = s.milestones.reduce((m, it) => Math.max(m, it.sort_order), 0);
  let nextOrder = maxOrder + 1;

  for (let i = 0; i < rawList.length; i += 1) {
    const norm = normalizeHistoricalCodingItem(rawList[i], i);
    if (!norm.ok) {
      failedCount += 1;
      results.push({
        lesson_title: norm.label,
        ok: false,
        error: norm.error,
        channels: {
          supabase: { status: 'error', error: norm.error, ref: null },
          notion: { status: 'skipped', error: null, ref: null },
          sheets: { status: 'skipped', error: null, ref: null },
          docs: { status: 'skipped', error: null, ref: null },
          roadmap: { status: 'skipped', error: null, ref: null },
        },
      });
      continue;
    }

    importedCount += 1;
    let milestoneId: string | null = null;
    if (input.sync_to_roadmap) {
      roadmapSyncedCount += 1;
      const ms: CodingMilestone = {
        id: uid(),
        sort_order: nextOrder,
        phase: input.roadmap_phase?.trim() || '历史补录 · 已掌握',
        title: norm.item.lesson_title,
        description: norm.item.loot_summary,
        status: 'done',
        completed_at: new Date().toISOString(),
        key_takeaway: norm.item.takeaways.join('\n'),
        notion_url: null,
      };
      nextOrder += 1;
      milestoneId = ms.id;
      s.milestones = [...s.milestones, ms];
    }

    results.push({
      lesson_title: norm.item.lesson_title,
      ok: true,
      log_id: uid(),
      milestone_id: milestoneId,
      channels: {
        supabase: { status: 'ok', error: null, ref: null },
        notion: { status: 'ok', error: null, ref: null },
        sheets: { status: 'ok', error: null, ref: null },
        docs: { status: 'ok', error: null, ref: null },
        roadmap: input.sync_to_roadmap
          ? { status: 'ok', error: null, ref: null }
          : { status: 'skipped', error: null, ref: null },
      },
    });
  }

  return {
    ok: true,
    data: {
      ok: true,
      imported_count: importedCount,
      failed_count: failedCount,
      importedCount,
      failedCount,
      xp_earned: 0,
      total_xp: 0,
      roadmap_synced_count: roadmapSyncedCount,
      channel_summary: {
        supabase: { ok: importedCount, skipped: 0, error: failedCount },
        notion: { ok: importedCount, skipped: failedCount, error: 0 },
        sheets: { ok: importedCount, skipped: failedCount, error: 0 },
        docs: { ok: importedCount, skipped: failedCount, error: 0 },
        roadmap: input.sync_to_roadmap
          ? { ok: roadmapSyncedCount, skipped: failedCount, error: 0 }
          : { ok: 0, skipped: rawList.length, error: 0 },
      },
      results,
    },
  };
}

export async function demoFetchCommitments(
  week?: string,
): Promise<ApiResult<GetCommitmentsResponse>> {
  await wait(70);
  const s = getState();
  const ctx = getCommitmentWeekContext(todayStr());
  const targetWeek = week || ctx.currentWeekKey;
  return {
    ok: true,
    data: {
      ok: true,
      week_key: targetWeek,
      current_week_key: ctx.currentWeekKey,
      next_week_key: ctx.nextWeekKey,
      prev_week_key: ctx.prevWeekKey,
      recommended_week_key: ctx.recommendedWeekKey,
      is_weekend: ctx.isWeekend,
      commitments: filterCommitmentsByWeek(s.commitments, targetWeek),
      carryover_candidates:
        targetWeek === ctx.currentWeekKey
          ? filterCommitmentsByWeek(s.commitments, ctx.prevWeekKey).filter((c) => !c.completed)
          : [],
      configured: true,
      storage: 'demo',
    },
  };
}

export async function demoCreateCommitment(
  input: CreateCommitmentInput,
): Promise<ApiResult<{ ok: true; commitment: WeeklyCommitmentRecord }>> {
  await wait(80);
  const s = getState();
  const ctx = getCommitmentWeekContext(todayStr());
  const item: WeeklyCommitmentRecord = {
    id: uid(),
    week_key: input.week_key || ctx.currentWeekKey,
    pillar: input.pillar ?? null,
    trigger_if: input.trigger_if.trim(),
    action_then: input.action_then.trim(),
    completed: false,
    completed_at: null,
    created_at: new Date().toISOString(),
  };
  s.commitments = applyLocalCommitmentMutation(s.commitments, { type: 'create', item });
  return { ok: true, data: { ok: true, commitment: item } };
}

export async function demoUpdateCommitment(
  input: UpdateCommitmentInput,
): Promise<ApiResult<{ ok: true; commitment: WeeklyCommitmentRecord }>> {
  await wait(80);
  const s = getState();
  s.commitments = applyLocalCommitmentMutation(s.commitments, {
    type: 'update',
    id: input.id,
    patch: {
      completed: input.completed,
      trigger_if: input.trigger_if,
      action_then: input.action_then,
      week_key: input.week_key,
    },
  });
  const found = s.commitments.find((c) => c.id === input.id);
  if (!found) return { ok: false, error: '未找到该承诺记录', status: 404 };
  return { ok: true, data: { ok: true, commitment: found } };
}

export async function demoDeleteCommitment(
  id: string,
): Promise<ApiResult<{ ok: true; id: string }>> {
  await wait(80);
  const s = getState();
  s.commitments = applyLocalCommitmentMutation(s.commitments, { type: 'delete', id });
  return { ok: true, data: { ok: true, id } };
}

export async function demoCheckoutJson(
  input: CheckoutJsonInput,
): Promise<ApiResult<CheckoutResponse>> {
  if (isDemoOffline()) {
    await wait(120);
    return demoNetworkError();
  }
  await wait(160);
  const parsed =
    input.payload !== undefined
      ? normalizeCheckoutPayload(input.payload)
      : parseCheckoutText(input.raw_json ?? '');
  if (!parsed.ok) {
    return { ok: false, error: parsed.error, code: 'VALIDATION_ERROR', status: 400 };
  }
  const s = getState();
  const today = input.log_date || todayStr();
  const payload = parsed.data;
  const now = new Date().toISOString();
  const id = uid();
  const card: KnowledgeCard = {
    id,
    date: today,
    created_at: now,
    title: payload.title,
    core: payload.loot_summary,
    original: payload.full_notes,
    correction: '',
    review_question: payload.review_question,
    tags: payload.tags.slice(0, 6),
    source:
      payload.pillar === 'reading'
        ? 'book'
        : payload.pillar === 'coding'
          ? 'coding'
          : payload.pillar === 'english'
            ? 'english'
            : payload.source_type === 'tweet'
              ? 'x'
              : 'other',
    ref: parsed.extractedSourceName ?? null,
    minutes: input.duration_minutes ?? parsed.extractedDurationMinutes ?? 0,
    minutes_from_timer: false,
    verdict: null,
    followup: null,
    ai_status: 'done',
    legacy: false,
    srs: {
      stage: 0,
      next_review_date: addDays(today, 1),
      review_count: 0,
      is_due: false,
      enrolled: true,
    },
  };
  s.cards = [card, ...s.cards];

  return {
    ok: true,
    data: {
      ok: true,
      payload,
      log: {
        id,
        log_date: today,
        pillar: payload.pillar,
        title: payload.title,
        loot_summary: payload.loot_summary,
        xp_earned: 0,
        notion_url: null,
        doc_ref: null,
        raw_payload: payload,
        created_at: now,
      },
      xp_earned: 0,
      total_xp: 0,
      level: 1,
      current_streak: 1,
      sync_status: {
        notion: { status: 'ok', error: null, ref: null },
        sheets: { status: 'ok', error: null, ref: null },
        docs: { status: 'ok', error: null, ref: null },
        n8n: { status: 'skipped', error: '演示模式跳过', ref: null },
      },
    },
  };
}

export async function demoFetchInterrogateStatus(): Promise<ApiResult<InterrogateStatusResponse>> {
  await wait(60);
  if (param('demo_interrogate_error') === 'unconfigured') {
    return {
      ok: true,
      data: {
        ok: true,
        server_gemini_configured: false,
        ai_gateway_configured: false,
        model_fast: '',
        model_reasoning: '',
        fallback_models: [],
      },
    };
  }
  return {
    ok: true,
    data: {
      ok: true,
      server_gemini_configured: true,
      ai_gateway_configured: true,
      model_fast: 'DeepSeek-V4.1-Flash',
      model_reasoning: 'DeepSeek-V4.1-Flash',
      fallback_models: ['GLM-5.3-Flash'],
    },
  };
}

export async function demoInterrogate(
  input: InterrogateChatInput,
): Promise<ApiResult<InterrogateChatResponse>> {
  const errParam = param('demo_interrogate_error');
  if (errParam === 'timeout') {
    await wait(1500);
    return {
      ok: false,
      error: 'AI 想太久没回，点此重试',
      code: 'TIMEOUT',
      status: 408,
    };
  }
  if (errParam === 'error') {
    await wait(300);
    return {
      ok: false,
      error: '演示错误：AI 服务暂不可用',
      code: 'AI_UPSTREAM_ERROR',
      status: 500,
    };
  }

  await wait(input.mode === 'reasoning' ? 1200 : 350);
  const lastUser = [...input.messages].reverse().find((m) => m.role === 'user');
  const content = (lastUser?.content ?? '').trim();
  const modelUsed =
    input.mode === 'reasoning' ? 'DeepSeek-V4.1-Reasoning' : 'DeepSeek-V4.1-Flash';
  if (Array.from(content).length < 4) {
    return {
      ok: true,
      data: {
        ok: true,
        action: 'chat',
        reply: '再展开一点：你具体指的是什么？',
        model_used: modelUsed,
        fallback_from: null,
      },
    };
  }
  const keyword = Array.from(content.replace(/\s+/g, ' '))
    .slice(0, 14)
    .join('');

  if (input.pillar === 'english') {
    return {
      ok: true,
      data: {
        ok: true,
        action: 'chat',
        reply: `1. 语法与搭配：「${keyword}」意思清楚，但动词搭配和时态可以更自然。\n2. 地道改写：We should take concrete steps to mitigate the inevitable risks before shipping.\n3. 词卡顺手练：试着把 ubiquitous 或 mitigate 用进下一句。`,
        model_used: modelUsed,
        fallback_from: null,
      },
    };
  }

  if (input.pillar === 'reading') {
    return {
      ok: true,
      data: {
        ok: true,
        action: 'chat',
        reply: `关于「${keyword}」：这一段真正依赖的因果链是「激励结构决定长期选择」。\n\n反问一句：如果套到你最近的一个决定上，哪一个前提失效会让它不成立？`,
        model_used: modelUsed,
        fallback_from: null,
      },
    };
  }

  if (input.pillar === 'coding') {
    return {
      ok: true,
      data: {
        ok: true,
        action: 'chat',
        reply: `针对「${keyword}」：优先怀疑状态边界或异步竞态导致旧值覆盖新值。\n\n最小检查：在请求发出前与返回后各打一行日志，核对输入参数和返回顺序是否一致。`,
        model_used: modelUsed,
        fallback_from: null,
      },
    };
  }

  return {
    ok: true,
    data: {
      ok: true,
      action: 'chat',
      reply: `你说到「${keyword}」——它成立的隐含前提是什么？如果这个前提不成立，会怎样？`,
      model_used: modelUsed,
      fallback_from: null,
    },
  };
}

// ---------------------------------------------------------------------------
// v2.3 演示接口：Dashboard / 按日期回看 / AI Assist
// ---------------------------------------------------------------------------

export async function demoFetchDashboard(): Promise<ApiResult<DashboardResponse>> {
  await wait(90);
  const s = getState();
  const today = todayStr();
  const empty = param('demo_empty') === '1';

  const heatmap90d: HeatmapDay[] = [];
  if (empty) {
    for (let i = 89; i >= 0; i -= 1) {
      heatmap90d.push({
        date: addDays(today, -i),
        total_minutes: 0,
        xp_earned: 0,
        logs_count: 0,
        level: 0,
      });
    }
    const weeklyEmpty: WeeklyPillarDay[] = [];
    for (let i = 6; i >= 0; i -= 1) {
      weeklyEmpty.push({
        date: addDays(today, -i),
        english: 0,
        coding: 0,
        reading: 0,
        thinking: 0,
        fitness: 0,
        total_minutes: 0,
      });
    }
    return {
      ok: true,
      data: {
        ok: true,
        date: today,
        pillars: {
          english: { pillar: 'english', focused_minutes: 0, target_minutes: 60, completion_percent: 0, completed: false, icebreaker_completed: false, logs_count: 0 },
          coding: { pillar: 'coding', focused_minutes: 0, target_minutes: 60, completion_percent: 0, completed: false, icebreaker_completed: false, logs_count: 0 },
          reading: { pillar: 'reading', focused_minutes: 0, target_minutes: 45, completion_percent: 0, completed: false, icebreaker_completed: false, logs_count: 0 },
          fitness: { pillar: 'fitness', focused_minutes: 0, target_minutes: 45, completion_percent: 0, completed: false, icebreaker_completed: false, logs_count: 0 },
        },
        overall_progress_percent: 0,
        stats: {
          total_xp: 0,
          level: 1,
          current_level_xp: 0,
          next_level_xp: 200,
          current_streak: 0,
          best_streak: 0,
          shield_remaining: 0,
          shield_active: false,
          last_perfect_date: null,
        },
        today_loot: [],
        heatmap_90d: heatmap90d,
        weekly_pillar_distribution: weeklyEmpty,
        weekly_pillar_totals: { english: 0, coding: 0, reading: 0, thinking: 0, fitness: 0 },
        english_site_url: s.settings.english_site_url || CET4_SITE_URL,
        pending_vocab_count: 0,
        timezone: 'Asia/Singapore',
        preferences: s.settings.preferences ?? DEFAULT_WORKBENCH_PREFERENCES,
      },
    };
  }

  const dateCounts = new Map<string, number>();
  for (const c of s.cards) {
    dateCounts.set(c.date, (dateCounts.get(c.date) ?? 0) + 1);
  }
  for (const h of s.history) {
    dateCounts.set(h, (dateCounts.get(h) ?? 0) + 1);
  }
  const sessionMinsByDate = new Map<string, number>();
  for (const sess of s.sessions) {
    sessionMinsByDate.set(sess.date, (sessionMinsByDate.get(sess.date) ?? 0) + sess.minutes);
  }

  for (let i = 89; i >= 0; i -= 1) {
    const d = addDays(today, -i);
    const logsCount = dateCounts.get(d) ?? 0;
    const totalMinutes = sessionMinsByDate.get(d) ?? logsCount * 25;
    const xpEarned = logsCount * 35 + Math.round(totalMinutes * 0.6);
    const level: 0 | 1 | 2 | 3 | 4 =
      d === today
        ? 4
        : logsCount === 0 && totalMinutes === 0
          ? 0
          : logsCount >= 3 || totalMinutes >= 120
            ? 3
            : logsCount >= 2 || totalMinutes >= 50
              ? 2
              : 1;
    heatmap90d.push({
      date: d,
      total_minutes: totalMinutes,
      xp_earned: xpEarned,
      logs_count: logsCount,
      level,
    });
  }

  const weeklyDistribution: WeeklyPillarDay[] = [];
  const weeklyTotals: Record<Pillar, number> = {
    english: 0,
    coding: 0,
    reading: 0,
    thinking: 0,
    fitness: 0,
  };
  for (let i = 6; i >= 0; i -= 1) {
    const d = addDays(today, -i);
    const dayTotal = sessionMinsByDate.get(d) ?? 0;
    const english = i === 0 ? 35 : Math.round(dayTotal * 0.25);
    const coding = i === 0 ? 50 : Math.round(dayTotal * 0.35);
    const reading = i === 0 ? 30 : Math.round(dayTotal * 0.22);
    const fitness = i === 0 ? 0 : Math.max(0, dayTotal - english - coding - reading);
    const sum = english + coding + reading + fitness;
    weeklyTotals.english += english;
    weeklyTotals.coding += coding;
    weeklyTotals.reading += reading;
    weeklyTotals.fitness += fitness;
    weeklyDistribution.push({
      date: d,
      english,
      coding,
      reading,
      thinking: 0,
      fitness,
      total_minutes: sum,
      completed_pillars: i === 0 ? ['english', 'coding', 'reading'] : ['english', 'coding'],
    });
  }

  const todayLoot: TodayLootReceipt[] = [
    ...s.cards
      .filter((c) => c.date === today)
      .map((c) => ({
        id: c.id,
        log_date: c.date,
        pillar: pillarForSource(c.source),
        title: c.title,
        loot_summary: c.core,
        xp_earned: 40,
        notion_url: null,
        doc_ref: null,
        created_at: c.created_at,
      })),
    ...s.logs.map((l) => ({
      id: l.id,
      log_date: l.log_date,
      pillar: 'fitness' as Pillar,
      title: `${l.exercise_name} ${l.weight_kg}kg × ${l.reps}`,
      loot_summary: l.notes ?? `${l.sets} 组训练记录`,
      xp_earned: 15,
      notion_url: null,
      doc_ref: null,
      created_at: l.created_at,
    })),
  ];

  const targets = s.settings.daily_targets;
  const dueVocab = s.vocab.filter((v) => !v.next_review_date || v.next_review_date <= today).length;

  return {
    ok: true,
    data: {
      ok: true,
      date: today,
      pillars: {
        english: {
          pillar: 'english',
          focused_minutes: 35,
          target_minutes: targets.english,
          completion_percent: Math.min(100, Math.round((35 / Math.max(1, targets.english)) * 100)),
          completed: true,
          icebreaker_completed: true,
          logs_count: 1,
        },
        coding: {
          pillar: 'coding',
          focused_minutes: 50,
          target_minutes: targets.coding,
          completion_percent: Math.min(100, Math.round((50 / Math.max(1, targets.coding)) * 100)),
          completed: true,
          icebreaker_completed: true,
          logs_count: 1,
        },
        reading: {
          pillar: 'reading',
          focused_minutes: 30,
          target_minutes: targets.reading,
          completion_percent: Math.min(100, Math.round((30 / Math.max(1, targets.reading)) * 100)),
          completed: true,
          icebreaker_completed: true,
          logs_count: 1,
        },
        fitness: {
          pillar: 'fitness',
          focused_minutes: 0,
          target_minutes: targets.fitness,
          completion_percent: 0,
          completed: false,
          icebreaker_completed: false,
          logs_count: 0,
        },
      },
      overall_progress_percent: 75,
      stats: {
        total_xp: 3420,
        level: 5,
        current_level_xp: 420,
        next_level_xp: 900,
        current_streak: 6,
        best_streak: 12,
        shield_remaining: 1,
        shield_active: true,
        last_perfect_date: today,
      },
      today_loot: todayLoot,
      heatmap_90d: heatmap90d,
      weekly_pillar_distribution: weeklyDistribution,
      weekly_pillar_totals: weeklyTotals,
      english_site_url: s.settings.english_site_url || CET4_SITE_URL,
      pending_vocab_count: dueVocab,
      timezone: 'Asia/Singapore',
      preferences: s.settings.preferences ?? DEFAULT_WORKBENCH_PREFERENCES,
    },
  };
}

export async function demoFetchVaultDay(date: string): Promise<ApiResult<GetVaultResponse>> {
  await wait(80);
  const s = getState();
  const today = todayStr();

  const items: VaultItem[] = [];
  for (const c of s.cards) {
    if (c.date !== date) continue;
    items.push({
      id: c.id,
      log_date: c.date,
      pillar: pillarForSource(c.source),
      title: c.title,
      loot_summary: c.core,
      xp_earned: 40,
      notion_url: null,
      doc_ref: null,
      created_at: c.created_at,
      takeaways: [c.core],
      action_scenario: '',
      review_question: c.review_question,
      tags: c.tags,
      full_notes: c.original,
      source_type: c.source,
      source_name: c.ref,
      chapter: null,
      srs: {
        stage: c.srs.stage,
        next_review_date: c.srs.next_review_date,
        last_reviewed_at: null,
        review_count: c.srs.review_count,
        is_due: c.srs.is_due,
        eligible: c.srs.enrolled,
      },
      is_micro_log: false,
      is_workout_linked: false,
    });
  }

  if (date === today) {
    for (const l of s.logs) {
      if (l.log_date !== date) continue;
      items.push({
        id: l.id,
        log_date: l.log_date,
        pillar: 'fitness',
        title: `${l.exercise_name} ${l.weight_kg}kg × ${l.reps}`,
        loot_summary: l.notes ?? `${l.sets} 组训练记录`,
        xp_earned: 15,
        notion_url: null,
        doc_ref: null,
        created_at: l.created_at,
        takeaways: [],
        action_scenario: '',
        review_question: '',
        tags: ['健身'],
        full_notes: '',
        source_type: 'fitness',
        source_name: null,
        chapter: null,
        srs: {
          stage: 0,
          next_review_date: addDays(today, 1),
          last_reviewed_at: null,
          review_count: 0,
          is_due: false,
          eligible: false,
        },
        is_micro_log: true,
        is_workout_linked: true,
      });
    }
  }

  const historyMatches = s.history.filter((d) => d === date);
  if (items.length === 0 && historyMatches.length > 0) {
    const samplePillars: Pillar[] = ['reading', 'coding', 'english', 'thinking'];
    historyMatches.forEach((_, idx) => {
      const p = samplePillars[idx % samplePillars.length]!;
      items.push({
        id: `demo-hist-${date}-${idx}`,
        log_date: date,
        pillar: p,
        title: idx === 0 ? `复利输出回顾（${date}）` : `随手复盘笔记 #${idx + 1}`,
        loot_summary: '把当天学到的核心概念用自己的话复述了一遍，并提炼了一个反例。',
        xp_earned: 30,
        notion_url: null,
        doc_ref: null,
        created_at: `${date}T${String(10 + idx * 3).padStart(2, '0')}:20:00.000Z`,
        takeaways: ['复述暴露盲区'],
        action_scenario: '',
        review_question: '这件事的边界条件是什么？',
        tags: ['复盘'],
        full_notes: '',
        source_type: 'other',
        source_name: null,
        chapter: null,
        srs: {
          stage: 1,
          next_review_date: addDays(today, 5),
          last_reviewed_at: null,
          review_count: 1,
          is_due: false,
          eligible: true,
        },
        is_micro_log: false,
        is_workout_linked: false,
      });
    });
  }

  items.sort((a, b) => b.created_at.localeCompare(a.created_at));

  const pillarCounts: Record<Pillar, number> = {
    english: 0,
    coding: 0,
    reading: 0,
    thinking: 0,
    fitness: 0,
  };
  for (const it of items) {
    pillarCounts[it.pillar] += 1;
  }

  const sessionPillars: Pillar[] = ['coding', 'reading', 'english', 'fitness'];
  const daySessions: FocusSessionRecord[] = s.sessions
    .filter((sess) => sess.date === date)
    .map((sess, idx) => ({
      id: `demo-sess-${date}-${idx}`,
      pillar: sessionPillars[idx % sessionPillars.length]!,
      duration_minutes: sess.minutes,
      xp_earned: Math.round(sess.minutes * 0.5),
      created_at: `${date}T${String(9 + idx * 4).padStart(2, '0')}:00:00.000Z`,
    }));

  return {
    ok: true,
    data: {
      ok: true,
      items,
      total_count: items.length,
      due_count: items.filter((i) => i.srs.is_due).length,
      has_more: false,
      pillar_counts: pillarCounts,
      top_tags: [],
      date_filter: date,
      day_sessions: daySessions,
      configured: true,
      warning: null,
    },
  };
}

export async function demoAiAssist(
  input: AssistRequest,
): Promise<ApiResult<AiAssistResponse>> {
  await wait(320);
  if (param('demo_ai') === 'fail') {
    return {
      ok: false,
      error: '演示错误：AI 辅助服务暂不可用',
      code: 'AI_UPSTREAM_ERROR',
      status: 502,
    };
  }

  if (input.task === 'reading_prompts') {
    const loc =
      input.progress.mode === 'page'
        ? `第 ${input.progress.from_page} 页附近`
        : input.progress.chapter_label;
    return {
      ok: true,
      data: {
        ok: true,
        task: 'reading_prompts',
        result: {
          prompts: [
            { question: `合上《${input.book_title}》，用两句话讲清 ${loc} 最核心的因果机制是什么？` },
            { question: `在你的工作或生活里，举一个能验证或推翻《${input.book_title}》这一段观点的真实例子。` },
            { question: '如果外部条件反过来，这一段结论在什么边界下会失效？' },
          ],
        },
        model_used: 'DeepSeek-V4.1-Reasoning',
        fallback_from: null,
      },
    };
  }

  if (input.task === 'coding_debug') {
    return {
      ok: true,
      data: {
        ok: true,
        task: 'coding_debug',
        result: {
          root_cause:
            '报错大概率来自异步边界的状态不同步或入参类型与运行时实际结构不一致（如未处理空值或重复触发副作用）。',
          checks: [
            '在报错栈最接近业务代码的那一行打印输入对象与字段类型，核对是否出现 undefined / null。',
            '检查是否有并发请求或未清理的定时器导致旧回调覆盖最新状态。',
            '用最小输入在单测或本地复现一次，确认修复后边界用例也能通过。',
          ],
        },
        model_used: 'DeepSeek-V4.1-Flash',
        fallback_from: null,
      },
    };
  }

  if (input.task === 'coding_breakdown') {
    return {
      ok: true,
      data: {
        ok: true,
        task: 'coding_breakdown',
        result: {
          steps: [
            { title: '写清数据结构与边界条件', verify: '把输入输出写成类型定义并通过 2 个边界单测' },
            { title: '实现最小可运行主路径', verify: '本地跑通端到端操作且无控制台报错' },
            { title: '补全失败降级与重试', verify: '模拟网络超时或异常返回时页面提示清晰可恢复' },
          ],
        },
        model_used: 'DeepSeek-V4.1-Reasoning',
        fallback_from: null,
      },
    };
  }

  return {
    ok: true,
    data: {
      ok: true,
      task: 'vault_polish',
      result: {
        title: input.title_hint?.trim() || '提纯后的复利卡片',
        takeaways: ['抓住了核心机制与关键约束', '把零散观察压缩成可复用的判断标准'],
        action_scenario: '下次遇到同类决策或排障场景时，先对照这一条核对前提。',
        review_question: '不看笔记，这条结论成立的关键前提是什么？',
      },
      model_used: 'DeepSeek-V4.1-Flash',
      fallback_from: null,
    },
  };
}
