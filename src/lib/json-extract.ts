// ============================================================================
// String-Aware JSON Extraction, Line-Anchored Markdown Fence Scanner &
// Safe Lenient JSON Parser (Shared by Checkout Parser & Coding History Importer)
//
// Solves P0-07:
//  - Nested Markdown code blocks (```sql, ```go, ```ts, etc.) inside JSON
//    string fields such as `full_notes` NEVER truncate the outer ```json fence.
//  - Trailing comma stripping & comment stripping are strictly string-aware,
//    so valid code snippets containing `,}` or `,]` or `//` inside JSON strings
//    are preserved byte-for-byte.
// ============================================================================

export interface BalancedJsonRange {
  start: number;
  end: number;
  slice: string;
}

export interface FencedCodeBlock {
  lang: string;
  inner: string;
  /** Full block start offset in original text */
  start: number;
  /** Full block end offset (exclusive) in original text */
  end: number;
  /** Offset where inner body starts */
  innerStart: number;
  /** Whether a matching line-start closing fence was found */
  closed: boolean;
}

const JSON_LIKE_FENCE_LANGS = new Set(['', 'json', 'jsonc', 'js', 'javascript']);

/**
 * 在不破坏双引号字符串内容的前提下，剥离 JSONC 中的 `//` 行注释与 `/* ... *\/` 块注释。
 */
export function stripJsonCommentsOutsideStrings(input: string): string {
  let out = '';
  let inString = false;
  let i = 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i]!;
    const next = input[i + 1];

    if (inString) {
      out += ch;
      if (ch === '\\' && i + 1 < len) {
        out += next!;
        i += 2;
        continue;
      }
      if (ch === '"') {
        inString = false;
      }
      i += 1;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && input[i] !== '\n' && input[i] !== '\r') {
        i += 1;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(input[i] === '*' && input[i + 1] === '/')) {
        i += 1;
      }
      if (i < len) {
        i += 2;
      }
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

/**
 * 在不破坏双引号字符串内容的前提下，剥离对象/数组末尾多余的尾随逗号（例如 `, }` 或 `, ]`）。
 */
export function stripTrailingCommasOutsideStrings(input: string): string {
  let out = '';
  let inString = false;
  let i = 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i]!;

    if (inString) {
      out += ch;
      if (ch === '\\' && i + 1 < len) {
        out += input[i + 1]!;
        i += 2;
        continue;
      }
      if (ch === '"') {
        inString = false;
      }
      i += 1;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === ',') {
      let j = i + 1;
      while (j < len && /\s/.test(input[j]!)) {
        j += 1;
      }
      if (j < len && (input[j] === '}' || input[j] === ']')) {
        i += 1;
        continue;
      }
    }

    out += ch;
    i += 1;
  }

  return out;
}

/**
 * 将 JSON 字符串字面量内未转义的裸换行/回车/制表符转为标准转义序列（兜底修复 LLM 裸换行输出）。
 */
export function escapeControlCharsInsideJsonStrings(input: string): string {
  let out = '';
  let inString = false;
  let i = 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i]!;

    if (inString) {
      if (ch === '\\' && i + 1 < len) {
        out += ch + input[i + 1]!;
        i += 2;
        continue;
      }
      if (ch === '"') {
        inString = false;
        out += ch;
        i += 1;
        continue;
      }
      if (ch === '\n') {
        out += '\\n';
        i += 1;
        continue;
      }
      if (ch === '\r') {
        out += '\\r';
        i += 1;
        continue;
      }
      if (ch === '\t') {
        out += '\\t';
        i += 1;
        continue;
      }
      out += ch;
      i += 1;
      continue;
    }

    if (ch === '"') {
      inString = true;
    }
    out += ch;
    i += 1;
  }

  return out;
}

/**
 * 从指定索引处的 `{` 或 `[` 出发，执行字符串感知 & 注释感知的括号配平扫描。
 * 忽略双引号字符串内部的任何 `{`、`}`、`[`、`]`、`//`、`/*`、```` ``` ````。
 */
export function extractBalancedJsonRange(
  input: string,
  startIndex: number,
): BalancedJsonRange | null {
  const first = input[startIndex];
  if (first !== '{' && first !== '[') return null;

  const stack: string[] = [first === '{' ? '}' : ']'];
  let inString = false;
  let i = startIndex + 1;
  const len = input.length;

  while (i < len) {
    const ch = input[i]!;
    const next = input[i + 1];

    if (inString) {
      if (ch === '\\' && i + 1 < len) {
        i += 2;
        continue;
      }
      if (ch === '"') {
        inString = false;
      }
      i += 1;
      continue;
    }

    if (ch === '"') {
      inString = true;
      i += 1;
      continue;
    }

    // 跳过字符串外的 // 与 /* */ 注释
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && input[i] !== '\n' && input[i] !== '\r') {
        i += 1;
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(input[i] === '*' && input[i + 1] === '/')) {
        i += 1;
      }
      if (i < len) i += 2;
      continue;
    }

    if (ch === '{') {
      stack.push('}');
    } else if (ch === '[') {
      stack.push(']');
    } else if (ch === '}' || ch === ']') {
      const expected = stack[stack.length - 1];
      if (ch !== expected) {
        return null;
      }
      stack.pop();
      if (stack.length === 0) {
        return {
          start: startIndex,
          end: i + 1,
          slice: input.slice(startIndex, i + 1),
        };
      }
    }

    i += 1;
  }

  return null;
}

/**
 * 跳过偏移位置起的空白和 JSONC 注释，返回首个实质字符的索引。
 */
function skipWhitespaceAndComments(input: string, fromIndex: number): number {
  let i = fromIndex;
  const len = input.length;
  while (i < len) {
    const ch = input[i]!;
    const next = input[i + 1];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i += 1;
      continue;
    }
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && input[i] !== '\n' && input[i] !== '\r') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(input[i] === '*' && input[i + 1] === '/')) i += 1;
      if (i < len) i += 2;
      continue;
    }
    break;
  }
  return i;
}

/**
 * 在文本中查找首个完整的括号配平 JSON 容器（支持对象 `{...}` 及可选数组 `[...]`）。
 * 跳过无法配平的零散花括号/中括号，不会因字符串内嵌的 `{}` 或 ```` ``` ```` 误切。
 */
export function findBalancedJsonRange(
  input: string,
  options?: { allowArray?: boolean; fromIndex?: number },
): BalancedJsonRange | null {
  const allowArray = options?.allowArray ?? false;
  let i = options?.fromIndex ?? 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i]!;
    const next = input[i + 1];

    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && input[i] !== '\n' && input[i] !== '\r') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(input[i] === '*' && input[i + 1] === '/')) i += 1;
      if (i < len) i += 2;
      continue;
    }

    if (ch === '{' || (allowArray && ch === '[')) {
      const range = extractBalancedJsonRange(input, i);
      if (range) {
        return range;
      }
    }

    i += 1;
  }

  return null;
}

interface LineSpan {
  text: string;
  start: number;
  /** End offset excluding newline */
  end: number;
  /** Start offset of next line (including newline) */
  nextStart: number;
}

function splitLineSpans(input: string): LineSpan[] {
  const spans: LineSpan[] = [];
  let i = 0;
  const len = input.length;
  while (i <= len) {
    let lineEnd = i;
    while (lineEnd < len && input[lineEnd] !== '\n' && input[lineEnd] !== '\r') {
      lineEnd += 1;
    }
    let nextStart = lineEnd;
    if (nextStart < len) {
      if (input[nextStart] === '\r' && input[nextStart + 1] === '\n') {
        nextStart += 2;
      } else {
        nextStart += 1;
      }
    }
    spans.push({
      text: input.slice(i, lineEnd),
      start: i,
      end: lineEnd,
      nextStart,
    });
    if (lineEnd === len) break;
    i = nextStart;
  }
  return spans;
}

const OPEN_FENCE_LINE_RE = /^[ \t]*(`{3,}|~{3,})[ \t]*([a-zA-Z0-9_-]*)[ \t]*$/;

function isMatchingCloseFenceLine(
  lineText: string,
  fenceChar: string,
  minLength: number,
): boolean {
  const trimmed = lineText.trim();
  if (trimmed.length < minLength) return false;
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed[i] !== fenceChar) return false;
  }
  return true;
}

/**
 * 行首独立围栏扫描器：
 * 1. 只认行首独立围栏（彻底避免 JSON 字符串同行内嵌的 ```` ```sql ```` 触发假闭合）；
 * 2. 对于 json/jsonc/无标记/js 围栏，结合字符串感知的括号配平扫描定位真正的外层闭合围栏，
 *    即使 LLM 在 `full_notes` 里输出了未转义换行 + 独立行 ```` ``` ```` 也能精确跳过内嵌代码块！
 */
export function extractLineFencedBlocks(rawText: string): FencedCodeBlock[] {
  const spans = splitLineSpans(rawText);
  const blocks: FencedCodeBlock[] = [];

  let lineIdx = 0;
  while (lineIdx < spans.length) {
    const line = spans[lineIdx]!;
    const openMatch = line.text.match(OPEN_FENCE_LINE_RE);
    if (!openMatch) {
      lineIdx += 1;
      continue;
    }

    const fenceMarker = openMatch[1]!;
    const fenceChar = fenceMarker[0]!;
    const fenceLen = fenceMarker.length;
    const lang = (openMatch[2] ?? '').trim().toLowerCase();
    const innerStart = line.nextStart;

    // 针对 JSON 兼容围栏，先尝试用字符串感知括号配平扫描定位 JSON 结束点，
    // 以抵御 JSON 字符串内部包含多行未转义 ```sql ... ``` 的极端情况。
    let jsonAnchoredCloseIdx = -1;
    if (JSON_LIKE_FENCE_LANGS.has(lang) && innerStart < rawText.length) {
      const firstSubstantive = skipWhitespaceAndComments(rawText, innerStart);
      if (
        firstSubstantive < rawText.length &&
        (rawText[firstSubstantive] === '{' || rawText[firstSubstantive] === '[')
      ) {
        const balanced = extractBalancedJsonRange(rawText, firstSubstantive);
        if (balanced) {
          const afterBalanced = skipWhitespaceAndComments(rawText, balanced.end);
          for (let j = lineIdx + 1; j < spans.length; j += 1) {
            const candidateSpan = spans[j]!;
            if (candidateSpan.end < afterBalanced) continue;
            if (
              candidateSpan.start >= balanced.end &&
              isMatchingCloseFenceLine(candidateSpan.text, fenceChar, fenceLen)
            ) {
              jsonAnchoredCloseIdx = j;
            }
            break;
          }
        }
      }
    }

    let closeIdx = jsonAnchoredCloseIdx;
    if (closeIdx === -1) {
      for (let j = lineIdx + 1; j < spans.length; j += 1) {
        if (isMatchingCloseFenceLine(spans[j]!.text, fenceChar, fenceLen)) {
          closeIdx = j;
          break;
        }
      }
    }

    if (closeIdx !== -1) {
      const closeSpan = spans[closeIdx]!;
      blocks.push({
        lang,
        inner: rawText.slice(innerStart, closeSpan.start),
        start: line.start,
        end: closeSpan.end,
        innerStart,
        closed: true,
      });
      lineIdx = closeIdx + 1;
    } else {
      blocks.push({
        lang,
        inner: rawText.slice(innerStart),
        start: line.start,
        end: rawText.length,
        innerStart,
        closed: false,
      });
      break;
    }
  }

  return blocks;
}

/**
 * 安全容错 JSON 解析器（字符串感知去注释、字符串感知去尾随逗号、兜底转义字符串内裸换行）。
 */
export function parseJsonLenientSafe(
  jsonSlice: string,
  errorPrefix = 'JSON 语法解析失败，请检查引号、逗号或花括号是否完整',
): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(jsonSlice) };
  } catch (firstErr) {
    const withoutZeroWidth = jsonSlice.replace(/[\u200B-\u200D\uFEFF]/g, '');
    const withoutComments = stripJsonCommentsOutsideStrings(withoutZeroWidth);
    const sanitized = stripTrailingCommasOutsideStrings(withoutComments).trim();
    try {
      return { ok: true, value: JSON.parse(sanitized) };
    } catch {
      const escapedNewlines = escapeControlCharsInsideJsonStrings(sanitized);
      try {
        return { ok: true, value: JSON.parse(escapedNewlines) };
      } catch {
        const message =
          firstErr instanceof Error ? firstErr.message : '未知的 JSON 语法错误';
        return {
          ok: false,
          error: `${errorPrefix}（${message}）。`,
        };
      }
    }
  }
}
