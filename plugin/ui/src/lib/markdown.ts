/**
 * Lightweight, zero-dependency GFM Markdown AST parser and plain-text preview cleaner.
 * Designed for Codex / Antigravity task summaries, briefs, and handoffs:
 * - GFM tables (alignments, escaped pipes, pipes inside inline code, tight placement after text)
 * - Fenced code blocks (``` / ~~~, arbitrary fence lengths, language tags)
 * - Headings H1-H6, blockquotes (recursive), horizontal rules
 * - Ordered, unordered, nested, and task lists (- [x] / - [ ])
 * - Inline code, bold, italic (CJK-safe, snake_case-safe), strikethrough, links, autolinks, escapes
 */

export type TableAlign = "left" | "center" | "right" | null;

export type MdInline =
  | { type: "text"; value: string }
  | { type: "code"; value: string }
  | { type: "strong"; children: MdInline[] }
  | { type: "em"; children: MdInline[] }
  | { type: "del"; children: MdInline[] }
  | { type: "link"; href: string; children: MdInline[]; kind: "external" | "mailto" | "file" };

export interface MdListItem {
  checked: boolean | null;
  blocks: MdBlock[];
}

export type MdBlock =
  | { type: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; inlines: MdInline[] }
  | { type: "paragraph"; lines: MdInline[][] }
  | { type: "code"; lang: string; content: string }
  | { type: "table"; headers: MdInline[][]; alignments: TableAlign[]; rows: MdInline[][][] }
  | { type: "list"; ordered: boolean; start: number; items: MdListItem[] }
  | { type: "blockquote"; blocks: MdBlock[] }
  | { type: "hr" };

const ESCAPABLE_RE = /^[\\`*_{}[\]()#+\-.!|>~]/;
const ASCII_WORD_RE = /[A-Za-z0-9_]/;
const HR_RE = /^\s{0,3}(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/;
const HEADING_RE = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/;
const FENCE_OPEN_RE = /^(\s{0,3})(`{3,}|~{3,})(.*)$/;
const BLOCKQUOTE_RE = /^\s{0,3}> ?(.*)$/;
const LIST_ITEM_RE = /^(\s*)([-*+]|(\d{1,9})[.)])\s+(.*)$/;
const TASK_PREFIX_RE = /^\[([ xX])\]\s+(.*)$/;
const TABLE_DELIM_CELL_RE = /^:?-{1,}:?$/;

const MAX_INLINE_DEPTH = 8;
const MAX_BLOCK_DEPTH = 8;

/* ---------------- Safe URL Classification ---------------- */

function classifyLinkHref(rawHref: string): { href: string; kind: "external" | "mailto" | "file" } | null {
  let href = rawHref.trim();
  if (!href) return null;
  if (href.startsWith("<") && href.endsWith(">")) {
    href = href.slice(1, -1).trim();
  }
  if (!href) return null;

  const schemeMatch = href.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme === "http" || scheme === "https") {
      return { href, kind: "external" };
    }
    if (scheme === "mailto") {
      return { href, kind: "mailto" };
    }
    if (scheme === "file") {
      return { href, kind: "file" };
    }
    // Windows absolute drive path like C:/foo or e:\bar
    if (scheme.length === 1 && /^[a-zA-Z]:[\\/]/.test(href)) {
      return { href, kind: "file" };
    }
    // Reject javascript:, data:, vbscript:, etc.
    return null;
  }

  // Relative workspace file paths (e.g., site/study.js, ./tests/a.test.js#L10)
  if (!href.startsWith("//") && !/\s/.test(href)) {
    return { href, kind: "file" };
  }
  return null;
}

/* ---------------- Inline Parser ---------------- */

function pushText(out: MdInline[], value: string): void {
  if (!value) return;
  const last = out[out.length - 1];
  if (last && last.type === "text") {
    last.value += value;
  } else {
    out.push({ type: "text", value });
  }
}

/**
 * Find closing delimiter starting at `from`, skipping over inline code spans and backslash escapes.
 * Ensures the matched inner text does not start or end with whitespace.
 */
function findClosingDelimiter(
  src: string,
  from: number,
  delim: string,
  requireNonWordAfter: boolean,
): number {
  const n = src.length;
  const dLen = delim.length;
  if (from >= n || /\s/.test(src[from])) return -1;

  let i = from;
  while (i <= n - dLen) {
    const ch = src[i];
    if (ch === "\\" && i + 1 < n) {
      i += 2;
      continue;
    }
    if (ch === "`") {
      let ticks = 0;
      while (i + ticks < n && src[i + ticks] === "`") ticks++;
      const closeTick = findClosingBackticks(src, i + ticks, ticks);
      if (closeTick !== -1) {
        i = closeTick + ticks;
        continue;
      }
      i += ticks;
      continue;
    }
    if (src.startsWith(delim, i)) {
      // Avoid matching `**` as single `*` closing delimiter when scanning for `*`
      if (dLen === 1 && (delim === "*" || delim === "_")) {
        if (i + 1 < n && src[i + 1] === delim) {
          // Skip paired delimiter (e.g. **bold** inside *italic*)
          const innerClose = findClosingDelimiter(src, i + 2, delim + delim, requireNonWordAfter);
          if (innerClose !== -1) {
            i = innerClose + 2;
            continue;
          }
          i += 2;
          continue;
        }
      }
      const prevChar = i > from ? src[i - 1] : "";
      const nextChar = i + dLen < n ? src[i + dLen] : "";
      const nonEmptyAndTrimmed = i > from && !/\s/.test(prevChar);
      const wordOk = !requireNonWordAfter || !nextChar || !ASCII_WORD_RE.test(nextChar);
      if (nonEmptyAndTrimmed && wordOk) {
        return i;
      }
    }
    i++;
  }
  return -1;
}

function findClosingBackticks(src: string, from: number, count: number): number {
  const n = src.length;
  let i = from;
  while (i < n) {
    if (src[i] === "`") {
      let run = 0;
      while (i + run < n && src[i + run] === "`") run++;
      if (run === count) return i;
      i += run;
    } else {
      i++;
    }
  }
  return -1;
}

interface ParsedLinkMatch {
  label: string;
  href: string;
  end: number;
}

function tryParseLink(src: string, start: number): ParsedLinkMatch | null {
  const n = src.length;
  if (src[start] !== "[") return null;

  // Find matching `]` allowing nested brackets and inline code spans
  let depth = 0;
  let i = start;
  let labelEnd = -1;
  while (i < n) {
    const ch = src[i];
    if (ch === "\\" && i + 1 < n) {
      i += 2;
      continue;
    }
    if (ch === "`") {
      let ticks = 0;
      while (i + ticks < n && src[i + ticks] === "`") ticks++;
      const closeTick = findClosingBackticks(src, i + ticks, ticks);
      if (closeTick !== -1) {
        i = closeTick + ticks;
        continue;
      }
      i += ticks;
      continue;
    }
    if (ch === "[") depth++;
    else if (ch === "]") {
      depth--;
      if (depth === 0) {
        labelEnd = i;
        break;
      }
    }
    i++;
  }
  if (labelEnd === -1 || src[labelEnd + 1] !== "(") return null;

  // Parse destination inside (...) allowing balanced parentheses
  let p = labelEnd + 2;
  let parenDepth = 1;
  let inQuote: string | null = null;
  while (p < n && parenDepth > 0) {
    const ch = src[p];
    if (ch === "\\" && p + 1 < n) {
      p += 2;
      continue;
    }
    if (inQuote) {
      if (ch === inQuote) inQuote = null;
    } else if (ch === '"' || ch === "'") {
      inQuote = ch;
    } else if (ch === "(") {
      parenDepth++;
    } else if (ch === ")") {
      parenDepth--;
      if (parenDepth === 0) break;
    }
    p++;
  }
  if (parenDepth !== 0) return null;

  const label = src.slice(start + 1, labelEnd);
  const rawDest = src.slice(labelEnd + 2, p).trim();
  // Strip optional title suffix: <url> "title" or url "title"
  const angleMatch = rawDest.match(/^<([^>]+)>(?:\s+(?:"[^"]*"|'[^']*'))?$/);
  const destMatch = angleMatch || rawDest.match(/^(\S+)(?:\s+(?:"[^"]*"|'[^']*'))?$/);
  const href = destMatch ? destMatch[1] : rawDest;
  if (!href) return null;

  return { label, href, end: p + 1 };
}

function tryParseAutolink(src: string, start: number): { url: string; end: number } | null {
  if (!src.startsWith("http://", start) && !src.startsWith("https://", start)) return null;
  if (start > 0 && /[A-Za-z0-9]/.test(src[start - 1])) return null;

  const n = src.length;
  let i = start;
  while (i < n && !/[\s<>"'`\u3000-\u303F\uFF00-\uFFEF\u4E00-\u9FFF]/.test(src[i])) {
    i++;
  }
  let url = src.slice(start, i);

  // Trim trailing sentence punctuation and unbalanced closing parens/brackets
  while (url.length > 8) {
    const last = url[url.length - 1];
    if (/[.,;:!?]/.test(last)) {
      url = url.slice(0, -1);
      continue;
    }
    if (last === ")") {
      const opens = (url.match(/\(/g) || []).length;
      const closes = (url.match(/\)/g) || []).length;
      if (closes > opens) {
        url = url.slice(0, -1);
        continue;
      }
    }
    if (last === "]") {
      const opens = (url.match(/\[/g) || []).length;
      const closes = (url.match(/\]/g) || []).length;
      if (closes > opens) {
        url = url.slice(0, -1);
        continue;
      }
    }
    break;
  }

  if (url.length <= 8) return null;
  return { url, end: start + url.length };
}

export function parseInline(raw: string, depth = 0): MdInline[] {
  if (!raw) return [];
  if (depth >= MAX_INLINE_DEPTH) return [{ type: "text", value: raw }];

  const out: MdInline[] = [];
  const n = raw.length;
  let i = 0;

  while (i < n) {
    const ch = raw[i];

    // 1. Backslash escape
    if (ch === "\\" && i + 1 < n && ESCAPABLE_RE.test(raw[i + 1])) {
      pushText(out, raw[i + 1]);
      i += 2;
      continue;
    }

    // 2. Inline code span (`...` or ``...``)
    if (ch === "`") {
      let ticks = 0;
      while (i + ticks < n && raw[i + ticks] === "`") ticks++;
      const closeIdx = findClosingBackticks(raw, i + ticks, ticks);
      if (closeIdx !== -1) {
        let code = raw.slice(i + ticks, closeIdx);
        if (code.length >= 2 && code.startsWith(" ") && code.endsWith(" ") && /[^ ]/.test(code)) {
          code = code.slice(1, -1);
        }
        out.push({ type: "code", value: code });
        i = closeIdx + ticks;
        continue;
      }
      pushText(out, raw.slice(i, i + ticks));
      i += ticks;
      continue;
    }

    // 3. Markdown image ![alt](url) -> render safely as link/label (CSP blocks remote <img>)
    if (ch === "!" && raw[i + 1] === "[") {
      const link = tryParseLink(raw, i + 1);
      if (link) {
        const classified = classifyLinkHref(link.href);
        const labelText = link.label.trim() || link.href;
        if (classified) {
          out.push({
            type: "link",
            href: classified.href,
            kind: classified.kind,
            children: [{ type: "text", value: labelText }],
          });
        } else {
          pushText(out, labelText);
        }
        i = link.end;
        continue;
      }
    }

    // 4. Markdown link [label](url)
    if (ch === "[") {
      const link = tryParseLink(raw, i);
      if (link) {
        const classified = classifyLinkHref(link.href);
        if (classified) {
          const children = link.label ? parseInline(link.label, depth + 1) : [{ type: "text" as const, value: classified.href }];
          out.push({
            type: "link",
            href: classified.href,
            kind: classified.kind,
            children,
          });
          i = link.end;
          continue;
        }
      }
    }

    // 5. Bare URL autolink
    if (ch === "h" && (raw.startsWith("https://", i) || raw.startsWith("http://", i))) {
      const auto = tryParseAutolink(raw, i);
      if (auto) {
        out.push({
          type: "link",
          href: auto.url,
          kind: "external",
          children: [{ type: "text", value: auto.url }],
        });
        i = auto.end;
        continue;
      }
    }

    // 6. Bold + Italic (***...***)
    if (raw.startsWith("***", i)) {
      const closeIdx = findClosingDelimiter(raw, i + 3, "***", false);
      if (closeIdx !== -1) {
        out.push({
          type: "strong",
          children: [{ type: "em", children: parseInline(raw.slice(i + 3, closeIdx), depth + 1) }],
        });
        i = closeIdx + 3;
        continue;
      }
    }

    // 7. Bold (**...** or __...__)
    if (raw.startsWith("**", i)) {
      const closeIdx = findClosingDelimiter(raw, i + 2, "**", false);
      if (closeIdx !== -1) {
        out.push({
          type: "strong",
          children: parseInline(raw.slice(i + 2, closeIdx), depth + 1),
        });
        i = closeIdx + 2;
        continue;
      }
    }
    if (raw.startsWith("__", i) && (i === 0 || !ASCII_WORD_RE.test(raw[i - 1]))) {
      const closeIdx = findClosingDelimiter(raw, i + 2, "__", true);
      if (closeIdx !== -1) {
        out.push({
          type: "strong",
          children: parseInline(raw.slice(i + 2, closeIdx), depth + 1),
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // 8. Strikethrough (~~...~~)
    if (raw.startsWith("~~", i)) {
      const closeIdx = findClosingDelimiter(raw, i + 2, "~~", false);
      if (closeIdx !== -1) {
        out.push({
          type: "del",
          children: parseInline(raw.slice(i + 2, closeIdx), depth + 1),
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // 9. Italic (*...* or _..._)
    if (ch === "*" && raw[i + 1] !== "*") {
      const closeIdx = findClosingDelimiter(raw, i + 1, "*", false);
      if (closeIdx !== -1) {
        out.push({
          type: "em",
          children: parseInline(raw.slice(i + 1, closeIdx), depth + 1),
        });
        i = closeIdx + 1;
        continue;
      }
    }
    if (ch === "_" && raw[i + 1] !== "_" && (i === 0 || !ASCII_WORD_RE.test(raw[i - 1]))) {
      const closeIdx = findClosingDelimiter(raw, i + 1, "_", true);
      if (closeIdx !== -1) {
        out.push({
          type: "em",
          children: parseInline(raw.slice(i + 1, closeIdx), depth + 1),
        });
        i = closeIdx + 1;
        continue;
      }
    }

    pushText(out, ch);
    i++;
  }

  return out;
}

/* ---------------- GFM Table Helpers ---------------- */

/** Check if a line has at least one unescaped `|` outside inline code spans. */
function hasTablePipe(line: string): boolean {
  let i = 0;
  const n = line.length;
  while (i < n) {
    const ch = line[i];
    if (ch === "\\" && i + 1 < n) {
      i += 2;
      continue;
    }
    if (ch === "`") {
      let ticks = 0;
      while (i + ticks < n && line[i + ticks] === "`") ticks++;
      const closeIdx = findClosingBackticks(line, i + ticks, ticks);
      if (closeIdx !== -1) {
        i = closeIdx + ticks;
        continue;
      }
      i += ticks;
      continue;
    }
    if (ch === "|") return true;
    i++;
  }
  return false;
}

/**
 * Split a GFM table row into raw cell strings, respecting backslash-escaped `\|`
 * and pipes inside inline code spans.
 */
export function splitTableRow(rawLine: string): string[] {
  let s = rawLine.trim();
  if (s.startsWith("|")) s = s.slice(1);
  // Strip trailing unescaped pipe
  if (s.endsWith("|")) {
    let backslashes = 0;
    for (let k = s.length - 2; k >= 0 && s[k] === "\\"; k--) backslashes++;
    if (backslashes % 2 === 0) s = s.slice(0, -1);
  }

  const cells: string[] = [];
  let cur = "";
  let i = 0;
  const n = s.length;

  while (i < n) {
    const ch = s[i];
    if (ch === "\\" && i + 1 < n && s[i + 1] === "|") {
      cur += "|";
      i += 2;
      continue;
    }
    if (ch === "`") {
      let ticks = 0;
      while (i + ticks < n && s[i + ticks] === "`") ticks++;
      const closeIdx = findClosingBackticks(s, i + ticks, ticks);
      if (closeIdx !== -1) {
        cur += s.slice(i, closeIdx + ticks);
        i = closeIdx + ticks;
        continue;
      }
      cur += s.slice(i, i + ticks);
      i += ticks;
      continue;
    }
    if (ch === "|") {
      cells.push(cur.trim());
      cur = "";
      i++;
      continue;
    }
    cur += ch;
    i++;
  }
  cells.push(cur.trim());
  return cells;
}

function parseTableDelimiterRow(line: string): TableAlign[] | null {
  const trimmed = line.trim();
  if (!trimmed || !trimmed.includes("|")) return null;
  const cells = splitTableRow(trimmed);
  if (!cells.length) return null;
  const aligns: TableAlign[] = [];
  for (const rawCell of cells) {
    const cell = rawCell.replace(/\s+/g, "");
    if (!TABLE_DELIM_CELL_RE.test(cell)) return null;
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    if (left && right) aligns.push("center");
    else if (right) aligns.push("right");
    else if (left) aligns.push("left");
    else aligns.push(null);
  }
  return aligns;
}

function tryMatchTableHeader(
  lines: string[],
  idx: number,
): { headers: string[]; alignments: TableAlign[] } | null {
  if (idx + 1 >= lines.length) return null;
  const headerLine = lines[idx];
  const delimLine = lines[idx + 1];
  if (!hasTablePipe(headerLine)) return null;
  const alignments = parseTableDelimiterRow(delimLine);
  if (!alignments) return null;
  const headers = splitTableRow(headerLine);
  if (headers.length !== alignments.length || headers.length === 0) return null;
  return { headers, alignments };
}

/* ---------------- Block Parser ---------------- */

function leadingSpaces(line: string): number {
  let count = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === " ") count += 1;
    else if (line[i] === "\t") count += 2;
    else break;
  }
  return count;
}

function stripIndent(line: string, spaces: number): string {
  let removed = 0;
  let i = 0;
  while (i < line.length && removed < spaces) {
    if (line[i] === " ") {
      removed += 1;
      i++;
    } else if (line[i] === "\t") {
      removed += 2;
      i++;
    } else {
      break;
    }
  }
  return line.slice(i);
}

function isBlockInterrupt(lines: string[], idx: number): boolean {
  const line = lines[idx];
  if (!line.trim()) return true;
  if (FENCE_OPEN_RE.test(line)) return true;
  if (HEADING_RE.test(line)) return true;
  if (HR_RE.test(line)) return true;
  if (BLOCKQUOTE_RE.test(line)) return true;
  if (tryMatchTableHeader(lines, idx) !== null) return true;
  if (LIST_ITEM_RE.test(line)) return true;
  return false;
}

export function parseMarkdown(source: string, depth = 0): MdBlock[] {
  const normalized = (source || "").replace(/\r\n?/g, "\n");
  if (!normalized.trim()) return [];
  if (depth >= MAX_BLOCK_DEPTH) {
    return [{ type: "paragraph", lines: normalized.trim().split("\n").map((l) => parseInline(l)) }];
  }

  const lines = normalized.split("\n");
  const blocks: MdBlock[] = [];
  let paraLines: string[] = [];

  const flushParagraph = () => {
    if (!paraLines.length) return;
    blocks.push({
      type: "paragraph",
      lines: paraLines.map((l) => parseInline(l)),
    });
    paraLines = [];
  };

  let i = 0;
  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    // Blank line
    if (!trimmed) {
      flushParagraph();
      i++;
      continue;
    }

    // 1. Fenced code block (``` or ~~~)
    const fenceMatch = rawLine.match(FENCE_OPEN_RE);
    if (fenceMatch) {
      flushParagraph();
      const fence = fenceMatch[2];
      const fenceChar = fence[0];
      const fenceLen = fence.length;
      const info = fenceMatch[3].trim();
      const lang = info.split(/\s+/)[0] || "";
      const codeLines: string[] = [];
      const closeRe = new RegExp(`^\\s{0,3}${fenceChar === "`" ? "`" : "~"}{${fenceLen},}\\s*$`);
      i++;
      while (i < lines.length && !closeRe.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // consume closing fence
      blocks.push({
        type: "code",
        lang,
        content: codeLines.join("\n").replace(/\n+$/, ""),
      });
      continue;
    }

    // 2. GFM Table (check BEFORE HR so `|---|---|` isn't mistaken for anything else)
    const tableMatch = tryMatchTableHeader(lines, i);
    if (tableMatch) {
      flushParagraph();
      const colCount = tableMatch.headers.length;
      const rows: MdInline[][][] = [];
      i += 2;
      while (i < lines.length) {
        const rowLine = lines[i];
        if (!rowLine.trim()) break;
        if (
          FENCE_OPEN_RE.test(rowLine) ||
          HEADING_RE.test(rowLine) ||
          BLOCKQUOTE_RE.test(rowLine) ||
          HR_RE.test(rowLine)
        ) {
          break;
        }
        if (!hasTablePipe(rowLine)) break;
        // Stop if a brand-new table header starts immediately
        if (tryMatchTableHeader(lines, i) !== null) break;

        const rawCells = splitTableRow(rowLine);
        const normalizedCells: string[] = [];
        for (let c = 0; c < colCount; c++) {
          if (c === colCount - 1 && rawCells.length > colCount) {
            normalizedCells.push(rawCells.slice(c).join(" | "));
          } else {
            normalizedCells.push(rawCells[c] ?? "");
          }
        }
        rows.push(normalizedCells.map((cell) => parseInline(cell)));
        i++;
      }
      blocks.push({
        type: "table",
        headers: tableMatch.headers.map((h) => parseInline(h)),
        alignments: tableMatch.alignments,
        rows,
      });
      continue;
    }

    // 3. Heading (# .. ######)
    const headingMatch = rawLine.match(HEADING_RE);
    if (headingMatch) {
      flushParagraph();
      const level = headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6;
      blocks.push({
        type: "heading",
        level,
        inlines: parseInline(headingMatch[2]),
      });
      i++;
      continue;
    }

    // 4. Horizontal Rule (check BEFORE unordered list so `- - -` / `***` is HR)
    if (HR_RE.test(rawLine)) {
      flushParagraph();
      blocks.push({ type: "hr" });
      i++;
      continue;
    }

    // 5. Blockquote (> ...)
    if (BLOCKQUOTE_RE.test(rawLine)) {
      flushParagraph();
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const qm = lines[i].match(BLOCKQUOTE_RE);
        if (!qm) break;
        quoteLines.push(qm[1]);
        i++;
      }
      blocks.push({
        type: "blockquote",
        blocks: parseMarkdown(quoteLines.join("\n"), depth + 1),
      });
      continue;
    }

    // 6. Ordered / Unordered / Task List (with nested blocks)
    const listMatch = rawLine.match(LIST_ITEM_RE);
    if (listMatch) {
      flushParagraph();
      const baseIndent = leadingSpaces(rawLine);
      const ordered = Boolean(listMatch[3]);
      const start = ordered ? Math.max(0, Number.parseInt(listMatch[3], 10) || 1) : 1;
      const items: MdListItem[] = [];

      while (i < lines.length) {
        const curLine = lines[i];
        if (!curLine.trim() || HR_RE.test(curLine)) break;
        const m = curLine.match(LIST_ITEM_RE);
        if (!m) break;
        const itemIndent = leadingSpaces(curLine);
        const itemOrdered = Boolean(m[3]);
        if (itemIndent !== baseIndent || itemOrdered !== ordered) break;

        let firstContent = m[4];
        let checked: boolean | null = null;
        if (!ordered) {
          const taskMatch = firstContent.match(TASK_PREFIX_RE);
          if (taskMatch) {
            checked = taskMatch[1].toLowerCase() === "x";
            firstContent = taskMatch[2];
          }
        }

        const itemLines: string[] = [firstContent];
        const minContentIndent = baseIndent + Math.min(4, m[2].length + 1);
        i++;

        // Collect nested/continuation lines belonging to this list item
        while (i < lines.length) {
          const nextLine = lines[i];
          if (!nextLine.trim()) {
            // Keep blank line only if followed by a more-indented continuation line
            let lookahead = i + 1;
            while (lookahead < lines.length && !lines[lookahead].trim()) lookahead++;
            if (lookahead < lines.length && leadingSpaces(lines[lookahead]) >= minContentIndent) {
              itemLines.push("");
              i++;
              continue;
            }
            break;
          }
          const nextIndent = leadingSpaces(nextLine);
          if (nextIndent > baseIndent) {
            itemLines.push(stripIndent(nextLine, Math.min(nextIndent, minContentIndent)));
            i++;
            continue;
          }
          break;
        }

        items.push({
          checked,
          blocks: parseMarkdown(itemLines.join("\n"), depth + 1),
        });

        // Allow a single blank line between items of the same list (loose list)
        if (i < lines.length && !lines[i].trim()) {
          let lookahead = i + 1;
          while (lookahead < lines.length && !lines[lookahead].trim()) lookahead++;
          if (lookahead < lines.length && !HR_RE.test(lines[lookahead])) {
            const nextM = lines[lookahead].match(LIST_ITEM_RE);
            if (nextM && leadingSpaces(lines[lookahead]) === baseIndent && Boolean(nextM[3]) === ordered) {
              i = lookahead;
              continue;
            }
          }
          break;
        }
      }

      blocks.push({ type: "list", ordered, start, items });
      continue;
    }

    // 7. Paragraph line
    paraLines.push(trimmed);
    i++;
    while (i < lines.length && !isBlockInterrupt(lines, i)) {
      paraLines.push(lines[i].trim());
      i++;
    }
  }

  flushParagraph();
  return blocks;
}

/* ---------------- Plain-Text Markdown Stripper for Compact Headers/Previews ---------------- */

function inlinesToPlainText(inlines: MdInline[]): string {
  return inlines
    .map((node) => {
      if (node.type === "text" || node.type === "code") return node.value;
      return inlinesToPlainText(node.children);
    })
    .join("");
}

/**
 * Strip markdown syntax from a single-line summary/preview string so compact UI headers
 * show clean prose (e.g., `**结果 完成**` -> `结果 完成`).
 */
export function stripMarkdownLine(raw: string): string {
  const firstLine = (raw || "").replace(/\r\n?/g, "\n").trim();
  if (!firstLine) return "";

  let s = firstLine
    .replace(/^#{1,6}\s+/, "")
    .replace(/^(?:>\s*)+/, "")
    .replace(/^(?:[-*+]|\d+[.)])\s+/, "")
    .replace(/^\[[ xX]\]\s+/, "")
    .trim();

  if (!s) return firstLine;

  // Compact table row preview: `| a | b |` -> `a · b`
  if (s.startsWith("|") && s.endsWith("|") && hasTablePipe(s)) {
    const cells = splitTableRow(s).filter(Boolean);
    if (cells.length) {
      return cells.map((c) => inlinesToPlainText(parseInline(c))).join(" · ");
    }
  }

  const plain = inlinesToPlainText(parseInline(s)).replace(/\s+/g, " ").trim();
  return plain || firstLine;
}

const VERBATIM_STEP_KINDS = new Set([
  "commandExecution",
  "read",
  "list",
  "search",
  "fileChange",
  "mcpToolCall",
  "dynamicToolCall",
  "webSearch",
  "imageView",
  "imageGeneration",
  "collabAgentToolCall",
  "subAgentActivity",
]);

const VERBATIM_LABEL_PREFIX_RE = /^(?:Run |Read |List |Search |\[exit \d+\] |Add |Update |Delete |Change |MCP ·|Tool ·|Web search|View image|Generate image|Agent ·|Subagent ·)/;

/**
 * Clean step labels / progress notes that come from Markdown-producing items
 * (`agentMessage`, `reasoning`, `plan`) while preserving shell commands and file globs verbatim.
 */
export function formatStepLabel(label?: string | null, kind?: string | null): string {
  const text = (label || "").trim();
  if (!text) return "";
  if (kind && VERBATIM_STEP_KINDS.has(kind)) return text;
  if (!kind && VERBATIM_LABEL_PREFIX_RE.test(text)) return text;
  return stripMarkdownLine(text);
}
