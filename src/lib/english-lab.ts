import type { VocabCard } from '@/types/compound';
import { CHECKOUT_PROTOCOL_BLOCK } from '@/lib/prompts';
import {
  stripJsonCommentsOutsideStrings,
  stripTrailingCommasOutsideStrings,
} from '@/lib/json-extract';

// ============================================================================
// CompoundOS V8 — CET-4 Lab Direct Link, JSON/Markdown Card Parser & Mining
// Pure module: zero server/Node/Supabase imports, zero hardcoded auth codes!
// ============================================================================

export interface LabParsedVocabItem {
  word: string;
  phonetic: string | null;
  meaning: string | null;
  example: string | null;
}

function parseSafeHttpUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (
    /^[a-zA-Z][a-zA-Z\d+\-.]*:(?!\d+(?:[/?#]|$))/.test(trimmed) &&
    !/^https?:\/\//i.test(trimmed)
  ) {
    return null;
  }
  try {
    const parsed = new URL(
      /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`,
    );
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      !parsed.username &&
      !parsed.password &&
      Boolean(parsed.hostname)
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * 派生四级站实验精学区（CET-4 Lab）URL：优先使用用户显式配置的 english_lab_url，
 * 否则基于 english_site_url 安全拼接 `/lab`。
 */
export function resolveEnglishLabUrl(
  englishSiteUrl?: string | null,
  englishLabUrl?: string | null,
): string {
  const customParsed = parseSafeHttpUrl(englishLabUrl ?? '');
  if (customParsed) {
    return customParsed.toString();
  }

  const baseParsed = parseSafeHttpUrl(englishSiteUrl ?? '');
  if (!baseParsed) return '';
  const trimmedPath = baseParsed.pathname.replace(/\/+$/, '');
  baseParsed.pathname = trimmedPath.endsWith('/lab')
    ? trimmedPath
    : `${trimmedPath}/lab`;
  baseParsed.search = '';
  baseParsed.hash = '';
  return baseParsed.toString();
}

/**
 * 构造实验精学区直达链接：
 * - 当本地保存了 inviteCode（本机认证码）时，通过 URL hash (`#invite=<encoded>`) 透传给四级站自动解锁；
 *   hash 不会发送到服务端，且会安全替换已有 hash（保留 query，绝不拼出 `##`）。
 * - 未传或仅空白 inviteCode 时原样返回合法的 baseLabUrl。
 */
export function buildEnglishLabLaunchUrl(
  baseLabUrl?: string | null,
  inviteCode?: string | null,
): string {
  const parsed = parseSafeHttpUrl(baseLabUrl ?? '');
  if (!parsed) return '';

  const cleanCode = (inviteCode ?? '').trim();
  if (!cleanCode) {
    return parsed.toString();
  }

  parsed.hash = '';
  const baseWithoutHash = parsed.toString().replace(/#$/, '');
  return `${baseWithoutHash}#invite=${encodeURIComponent(cleanCode)}`;
}

function asCleanStr(val: unknown, maxLen: number): string | null {
  if (typeof val !== 'string') return null;
  const cleaned = val.trim().slice(0, maxLen);
  return cleaned || null;
}

const EMPTY_CELL_PLACEHOLDERS = new Set([
  '-',
  '--',
  '—',
  '–',
  'n/a',
  'na',
  'none',
  'null',
  '无',
  '暂无',
]);

function asTableCellStr(val: unknown, maxLen: number): string | null {
  const cleaned = asCleanStr(val, maxLen);
  if (!cleaned) return null;
  if (EMPTY_CELL_PLACEHOLDERS.has(cleaned.toLowerCase())) return null;
  return cleaned;
}

interface MarkdownTableColumnMap {
  word: number;
  phonetic: number;
  meaning: number;
  example: number;
}

function detectMarkdownTableColumns(cells: string[]): MarkdownTableColumnMap | null {
  const norm = cells.map((c) =>
    c
      .replace(/^\*\*|\*\*$/g, '')
      .trim()
      .toLowerCase(),
  );
  const wordIdx = norm.findIndex((c) =>
    /^(word|term|expression|vocab|vocabulary|phrase|单词|词汇|词条|表达)$/.test(c),
  );
  const phoneticIdx = norm.findIndex((c) =>
    /^(phonetic|ipa|pronunciation|音标|发音)$/.test(c),
  );
  const meaningIdx = norm.findIndex((c) =>
    /^(meaning|definition|translation|zh|gloss|释义|中文|含义|意思|解释)$/.test(c),
  );
  const exampleIdx = norm.findIndex((c) =>
    /^(example|sentence|context|example_sentence|例句|原句|语境|造句)$/.test(c),
  );

  const matchedCount = [wordIdx, phoneticIdx, meaningIdx, exampleIdx].filter(
    (idx) => idx !== -1,
  ).length;
  if (wordIdx !== -1 || matchedCount >= 2) {
    return {
      word: wordIdx !== -1 ? wordIdx : 0,
      phonetic: phoneticIdx,
      meaning: meaningIdx,
      example: exampleIdx,
    };
  }
  return null;
}

function stripFence(raw: string): string {
  const fenced = raw.match(/```(?:json|markdown|md)?\s*([\s\S]*?)```/i);
  return (fenced?.[1] ?? raw).trim();
}

/**
 * 解析四级站实验区导出的语境词卡 JSON 或 Markdown 表格（兼容常见字段别名）。
 * 若输入不是 JSON 或 Markdown 表格，返回 null 由上层 CSV/文本解析器接管。
 */
export function parseLabVocabJsonOrMarkdown(
  rawText: string,
): LabParsedVocabItem[] | null {
  const stripped = stripFence(rawText.replace(/^\uFEFF/, ''));
  if (!stripped) return null;

  // 1) JSON array, wrapper object { cards | items | words }, or single vocab card object { word, ... }
  if (stripped.startsWith('[') || stripped.startsWith('{')) {
    try {
      const cleaned = stripTrailingCommasOutsideStrings(
        stripJsonCommentsOutsideStrings(stripped),
      );
      const parsed = JSON.parse(cleaned) as unknown;
      let arr: unknown[] | null = null;
      if (Array.isArray(parsed)) {
        arr = parsed;
      } else if (parsed && typeof parsed === 'object') {
        const record = parsed as Record<string, unknown>;
        const nested = record.cards ?? record.items ?? record.words;
        if (Array.isArray(nested)) {
          arr = nested;
        } else if (
          asCleanStr(record.word ?? record.term ?? record.expression, 160)
        ) {
          arr = [record];
        }
      }

      if (Array.isArray(arr)) {
        const out: LabParsedVocabItem[] = [];
        const seen = new Set<string>();
        for (const entry of arr) {
          if (typeof entry === 'string') {
            const w = entry.trim().slice(0, 160);
            if (w && !seen.has(w.toLowerCase())) {
              seen.add(w.toLowerCase());
              out.push({ word: w, phonetic: null, meaning: null, example: null });
            }
            continue;
          }
          if (!entry || typeof entry !== 'object') continue;
          const obj = entry as Record<string, unknown>;
          const word = asCleanStr(obj.word ?? obj.term ?? obj.expression, 160);
          if (!word) continue;
          const key = word.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);

          const collocation = asCleanStr(obj.collocation ?? obj.usage, 160);
          const rawMeaning = asCleanStr(
            obj.meaning ?? obj.definition ?? obj.zh ?? obj.translation,
            500,
          );
          const meaning = collocation
            ? rawMeaning
              ? `${rawMeaning}（搭配：${collocation}）`
              : `搭配：${collocation}`
            : rawMeaning;

          out.push({
            word,
            phonetic: asCleanStr(obj.phonetic ?? obj.ipa, 120),
            meaning,
            example: asCleanStr(
              obj.example ?? obj.sentence ?? obj.context ?? obj.example_sentence,
              600,
            ),
          });
        }
        return out;
      }
    } catch {
      return null;
    }
  }

  // 2) Markdown table: | word | phonetic | meaning | example | (or 3-col | word | meaning | example |)
  const lines = stripped
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const tableLines = lines.filter((l) => l.startsWith('|') && l.endsWith('|'));
  if (tableLines.length >= 2) {
    const out: LabParsedVocabItem[] = [];
    const seen = new Set<string>();
    let colMap: MarkdownTableColumnMap | null = null;

    for (const row of tableLines) {
      if (/^\|[\s:|-]+\|$/.test(row)) continue;
      const cells = row
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim());

      if (!colMap && out.length === 0) {
        const detected = detectMarkdownTableColumns(cells);
        if (detected) {
          colMap = detected;
          continue;
        }
      }

      const wordRaw = (cells[colMap?.word ?? 0] ?? '')
        .replace(/^\*\*|\*\*$/g, '')
        .trim();
      if (!wordRaw) continue;
      const lowerWord = wordRaw.toLowerCase();
      if (
        lowerWord === 'word' ||
        lowerWord === 'term' ||
        lowerWord === '单词' ||
        lowerWord === '词汇' ||
        lowerWord === '表达'
      ) {
        continue;
      }
      if (seen.has(lowerWord)) continue;
      seen.add(lowerWord);

      let phonetic: string | null = null;
      let meaning: string | null = null;
      let example: string | null = null;

      if (colMap) {
        phonetic =
          colMap.phonetic !== -1
            ? asTableCellStr(cells[colMap.phonetic], 120)
            : null;
        meaning =
          colMap.meaning !== -1
            ? asTableCellStr(cells[colMap.meaning], 500)
            : null;
        example =
          colMap.example !== -1
            ? asTableCellStr(cells[colMap.example], 600)
            : null;
      } else if (cells.length >= 4) {
        // Headerless 4-column table: | word | phonetic | meaning | example |
        phonetic = asTableCellStr(cells[1], 120);
        meaning = asTableCellStr(cells[2], 500);
        example = asTableCellStr(cells[3], 600);
      } else if (
        cells.length === 3 &&
        ((cells[1]?.startsWith('/') && cells[1]?.endsWith('/')) ||
          (cells[1]?.startsWith('[') && cells[1]?.endsWith(']')))
      ) {
        phonetic = asTableCellStr(cells[1], 120);
        meaning = asTableCellStr(cells[2], 500);
      } else {
        meaning = asTableCellStr(cells[1], 500);
        example = asTableCellStr(cells[2], 600);
      }

      out.push({
        word: wordRaw.slice(0, 160),
        phonetic,
        meaning,
        example,
      });
    }

    if (out.length > 0) return out;
  }

  return null;
}

/**
 * 选取 3–5 个优先带原句例句的待练/最近词汇，生成「语境挖矿 + 跟读 + 造句纠偏」提示词
 */
export function buildSentenceMiningWarmupPrompt(
  cards: readonly Pick<VocabCard, 'word' | 'meaning' | 'example' | 'deck'>[],
): string {
  const withExample = cards.filter((c) => c.example && c.example.trim().length > 0);
  const withoutExample = cards.filter((c) => !c.example || !c.example.trim());
  const picked = [...withExample, ...withoutExample].slice(0, 5);

  const listText =
    picked.length > 0
      ? picked
          .map((c, idx) => {
            const parts = [`${idx + 1}. **${c.word}**`];
            if (c.meaning?.trim()) parts.push(`（提示：${c.meaning.trim()}）`);
            if (c.example?.trim()) {
              parts.push(`\n   原句上下文：${c.example.trim()}`);
            } else {
              parts.push('\n   （暂无原句，请帮我补 1 句真实工作/四级语境例句）');
            }
            return parts.join('');
          })
          .join('\n')
      : '（当前词库为空：请让我粘贴 1 段正在读的英文原文，从中挖 3 个高价值表达并开口造句。）';

  const body = `你现在是我的严苛英语语境私教（CompoundOS V8 · Sentence Mining + Shadowing 模式）。请帮我摆脱孤立背词表，从原句语境里把表达练成肌肉记忆。

【今日 2 分钟语境热身目标（${picked.length} 词）】
${listText}

【四步闭环（禁止提前给全文中文翻译）】
1. **第一步（原句语境点拨 & 跟读提示）**：只针对上方表达的**搭配和重音/连读节奏**给 1 句极简提示（不要直接翻译整句）。
2. **第二步（强迫造句）**：让我用上方 3 个表达各造 1 个贴近真实生活/技术/四级写作的英文句子（在我提交前绝不替我示范）。
3. **第三步（毒舌纠偏 + 地道替换）**：逐句指出搭配/时态/中式表达硬伤，给出自然修正版与 1 个更地道的母语替换。
4. **第四步（结账入库）**：当我回复「结账」时，仅输出纯 JSON 代码块（\`pillar\` 填 \`"english"\`，\`source_type\` 填 \`"english"\`）。

现在请直接启动第一步，催我提交我的 3 个造句！`;

  return `${body.trim()}\n\n${CHECKOUT_PROTOCOL_BLOCK}`;
}
