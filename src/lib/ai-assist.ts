import { z } from 'zod';
import type { AiGatewayMode } from '@/lib/ai-gateway';

// ============================================================================
// CompoundOS /api/ai/assist — Schemas & Pure Prompt Builders
// Separated from route.ts so Next.js App Router build stays clean while
// unit tests can directly import and assert buildAssistPrompt.
// ============================================================================

const readingProgressSchema = z.discriminatedUnion('mode', [
  z
    .object({
      mode: z.literal('page'),
      from_page: z.number().int().min(1).max(5000),
      to_page: z.number().int().min(1).max(5000).optional(),
    })
    .refine(
      (p) => p.to_page === undefined || p.to_page >= p.from_page,
      { message: '结束页不能小于起始页' },
    ),
  z.object({
    mode: z.literal('chapter'),
    chapter_label: z.string().trim().min(1).max(120),
  }),
]);

export const assistRequestSchema = z.discriminatedUnion('task', [
  z.object({
    task: z.literal('reading_prompts'),
    book_title: z.string().trim().min(1).max(200),
    progress: readingProgressSchema,
    note: z.string().trim().max(800).optional(),
  }),
  z.object({
    task: z.literal('vault_polish'),
    pillar: z.enum(['english', 'coding', 'reading', 'fitness', 'thinking']),
    raw_text: z.string().trim().min(1).max(4000),
    title_hint: z.string().trim().max(200).optional(),
  }),
  z.object({
    task: z.literal('coding_breakdown'),
    goal: z.string().trim().min(1).max(500),
    context: z.string().trim().max(1500).optional(),
  }),
  z.object({
    task: z.literal('coding_debug'),
    error_log: z.string().trim().min(1).max(6000),
    context: z.string().trim().max(800).optional(),
  }),
]);

export type AssistRequest = z.infer<typeof assistRequestSchema>;
export type AssistTask = AssistRequest['task'];
export type ReadingProgressInput = z.infer<typeof readingProgressSchema>;

export const readingPromptsOutputSchema = z.object({
  prompts: z
    .array(
      z.object({
        question: z.string().trim().min(1).max(300),
      }),
    )
    .length(3),
});

export const vaultPolishOutputSchema = z.object({
  title: z.string().trim().min(1).max(80),
  takeaways: z.array(z.string().trim().min(1).max(240)).min(1).max(5),
  action_scenario: z.string().trim().min(1).max(200),
  review_question: z.string().trim().min(1).max(200),
});

export const codingBreakdownOutputSchema = z.object({
  steps: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(80),
        verify: z.string().trim().min(1).max(160),
      }),
    )
    .length(3),
});

export const codingDebugOutputSchema = z.object({
  root_cause: z.string().trim().min(1).max(300),
  checks: z.array(z.string().trim().min(1).max(200)).min(2).max(3),
});

export type ReadingPromptsResult = z.infer<typeof readingPromptsOutputSchema>;
export type VaultPolishResult = z.infer<typeof vaultPolishOutputSchema>;
export type CodingBreakdownResult = z.infer<typeof codingBreakdownOutputSchema>;
export type CodingDebugResult = z.infer<typeof codingDebugOutputSchema>;

const PILLAR_LABELS: Record<'english' | 'coding' | 'reading' | 'fitness' | 'thinking', string> = {
  english: '英语',
  coding: '编程',
  reading: '阅读',
  fitness: '健身',
  thinking: '思维',
};

export interface BuiltAssistPrompt {
  system: string;
  user: string;
  mode: AiGatewayMode;
}

export function buildAssistPrompt(
  task: 'reading_prompts',
  input: Omit<Extract<AssistRequest, { task: 'reading_prompts' }>, 'task'>,
): BuiltAssistPrompt;
export function buildAssistPrompt(
  task: 'vault_polish',
  input: Omit<Extract<AssistRequest, { task: 'vault_polish' }>, 'task'>,
): BuiltAssistPrompt;
export function buildAssistPrompt(
  task: 'coding_breakdown',
  input: Omit<Extract<AssistRequest, { task: 'coding_breakdown' }>, 'task'>,
): BuiltAssistPrompt;
export function buildAssistPrompt(
  task: 'coding_debug',
  input: Omit<Extract<AssistRequest, { task: 'coding_debug' }>, 'task'>,
): BuiltAssistPrompt;
export function buildAssistPrompt(
  task: AssistTask,
  input: Record<string, unknown>,
): BuiltAssistPrompt;
export function buildAssistPrompt(
  task: AssistTask,
  input: Record<string, unknown>,
): BuiltAssistPrompt {
  if (task === 'reading_prompts') {
    const req = input as Omit<Extract<AssistRequest, { task: 'reading_prompts' }>, 'task'>;
    const progress = req.progress;
    const progressInstruction =
      progress.mode === 'page'
        ? (() => {
            const rangeText =
              progress.to_page && progress.to_page !== progress.from_page
                ? `第 ${progress.from_page}–${progress.to_page} 页`
                : `第 ${progress.from_page} 页`;
            return `用户只记录了页码 ${rangeText}，没有可靠章号；严禁编造或提及任何章号，一律用「${rangeText}」指代进度。`;
          })()
        : `用户当前阅读进度为章节：${progress.chapter_label}。`;

    const noteLine = req.note?.trim()
      ? `用户的阅读想法或困惑：${req.note.trim()}`
      : '用户暂未补充想法，请结合书名与当前阅读区间提出直击本质的问题。';

    const system = [
      '你是严谨而克制的费曼学习法阅读教练，擅长用尖锐但自然的中文追问打破「读过就以为懂了」的流畅性错觉。',
      '你必须只输出严格合法的 JSON，不要输出任何 markdown 代码块、前言或解释。',
      '输出 JSON 结构必须精确为：{"prompts":[{"question":"..."},{"question":"..."},{"question":"..."}]}（恰好 3 个问题，每题 1~300 字）。',
    ].join('\n');

    const user = [
      `书籍：《${req.book_title}》`,
      progressInstruction,
      noteLine,
      '请生成恰好 3 个费曼追问：',
      '1. 第 1 题：逼用户合上书，用自己的话复述这段内容最核心的因果机制或论点；',
      '2. 第 2 题：让用户举一个真实生活类比或反例来检验该观点是否成立；',
      '3. 第 3 题：追问这个观点的适用边界，或它如何与用户已有知识/经验连接。',
      '只输出 JSON，不要 markdown 解释。',
    ].join('\n');

    return { system, user, mode: 'reasoning' };
  }

  if (task === 'vault_polish') {
    const req = input as Omit<Extract<AssistRequest, { task: 'vault_polish' }>, 'task'>;
    const pillarLabel = PILLAR_LABELS[req.pillar];

    const system = [
      '你是个人知识复利卡片编辑，负责把用户的零散记录提纯为高信噪比、适合间隔复习的结构化复习卡。',
      '保留用户原意，不编造不存在的事实，语言自然简洁有洞察力。',
      '你必须只输出严格合法的 JSON，不要输出任何 markdown 代码块、前言或解释。',
      '输出 JSON 结构必须精确为：{"title":"80字内标题","takeaways":["核心要点1","核心要点2"],"action_scenario":"200字内具体迁移应用场景","review_question":"200字内不含答案的主动回忆自测题"}。',
      'takeaways 为 1~5 条精炼要点。',
    ].join('\n');

    const user = [
      `所属支柱：${pillarLabel}`,
      req.title_hint?.trim() ? `标题参考：${req.title_hint.trim()}` : '',
      `原始记录：\n${req.raw_text}`,
      '请提纯成结构化复习卡。只输出 JSON，不要 markdown 解释。',
    ]
      .filter(Boolean)
      .join('\n');

    return { system, user, mode: 'fast' };
  }

  if (task === 'coding_breakdown') {
    const req = input as Omit<Extract<AssistRequest, { task: 'coding_breakdown' }>, 'task'>;

    const system = [
      '你是务实的高级全栈工程导师，擅长把一个模糊的开发目标拆解为 3 个最小可交付、可验证的推进步骤。',
      '每一步都必须有清晰标题（<=80字）和客观可执行的验收方式 verify（<=160字），避免空泛口号。',
      '你必须只输出严格合法的 JSON，不要输出任何 markdown 代码块、前言或解释。',
      '输出 JSON 结构必须精确为：{"steps":[{"title":"...","verify":"..."},{"title":"...","verify":"..."},{"title":"...","verify":"..."}]}（恰好 3 步）。',
    ].join('\n');

    const user = [
      `开发目标：${req.goal}`,
      req.context?.trim() ? `当前课题/背景：${req.context.trim()}` : '',
      '请拆解为恰好 3 个前后衔接、可独立验收的步骤。只输出 JSON，不要 markdown 解释。',
    ]
      .filter(Boolean)
      .join('\n');

    return { system, user, mode: 'reasoning' };
  }

  // coding_debug
  const req = input as Omit<Extract<AssistRequest, { task: 'coding_debug' }>, 'task'>;

  const system = [
    '你是经验丰富的排障工程师，负责根据报错日志快速锁定最可能的根因方向，并给出 2~3 条按优先级排序的具体排查动作。',
    '结论直接、不套话、不凭空臆测未出现的框架版本。',
    '你必须只输出严格合法的 JSON，不要输出任何 markdown 代码块、前言或解释。',
    '输出 JSON 结构必须精确为：{"root_cause":"300字内根因判断","checks":["排查动作1","排查动作2"]}（checks 为 2~3 条，每条 <=200 字）。',
  ].join('\n');

  const user = [
    req.context?.trim() ? `当前课题/背景：${req.context.trim()}` : '',
    `报错日志：\n${req.error_log}`,
    '请给出根因方向与 2~3 条可立即执行的排查动作。只输出 JSON，不要 markdown 解释。',
  ]
    .filter(Boolean)
    .join('\n');

  return { system, user, mode: 'long' };
}
