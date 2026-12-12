export interface DiffLine {
  kind: 'context' | 'add' | 'del';
  text: string;
  oldNum?: number;
  newNum?: number;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const KEYWORDS = new Set([
  'import',
  'export',
  'from',
  'const',
  'let',
  'var',
  'function',
  'return',
  'async',
  'await',
  'if',
  'else',
  'for',
  'while',
  'switch',
  'case',
  'break',
  'continue',
  'type',
  'interface',
  'class',
  'extends',
  'implements',
  'new',
  'try',
  'catch',
  'finally',
  'throw',
  'default',
  'true',
  'false',
  'null',
  'undefined',
  'def',
  'elif',
  'pass',
  'with',
  'as',
  'in',
  'not',
  'and',
  'or',
  'SELECT',
  'FROM',
  'WHERE',
  'INSERT',
  'UPDATE',
  'DELETE',
  'CREATE',
  'TABLE',
  'ALTER',
  'resource',
  'variable',
  'output',
  'provider',
  'module',
]);

/** Lightweight, safe HTML syntax highlighter for code lines. */
export function highlightCodeLine(line: string, ext: string): string {
  const escaped = escapeHtml(line);
  if (!escaped) return '&nbsp;';

  // Full-line comments
  if (/^\s*(\/\/|#|--)/.test(line)) {
    return `<span class="tok-comment">${escaped}</span>`;
  }

  // HTML / XML tags
  if (ext === 'html' || ext === 'htm' || ext === 'svg' || ext === 'xml') {
    return escaped.replace(
      /(&lt;\/?[a-zA-Z0-9-]+)([\s\S]*?)(\/?&gt;)/g,
      '<span class="tok-tag">$1</span>$2<span class="tok-tag">$3</span>',
    );
  }

  // JSON keys
  if (ext === 'json') {
    return escaped
      .replace(/(&quot;|")([^"]+)\1(?=\s*:)/g, '<span class="tok-prop">"$2"</span>')
      .replace(/:\s*"([^"]*)"/g, ': <span class="tok-str">"$1"</span>')
      .replace(/\b(true|false|null)\b/g, '<span class="tok-kw">$1</span>')
      .replace(/\b(-?\d+(?:\.\d+)?)\b/g, '<span class="tok-num">$1</span>');
  }

  // General code (TS/JS/CSS/Python/Bash/HCL/SQL)
  const tokens: string[] = [];
  const tokenRe =
    /(\/\/.*$|#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;
  let last = 0;
  for (const match of line.matchAll(tokenRe)) {
    const idx = match.index ?? 0;
    if (idx > last) tokens.push(escapeHtml(line.slice(last, idx)));
    const raw = match[0];
    const safe = escapeHtml(raw);
    if (raw.startsWith('//') || raw.startsWith('#')) {
      tokens.push(`<span class="tok-comment">${safe}</span>`);
    } else if (raw.startsWith('"') || raw.startsWith("'") || raw.startsWith('`')) {
      tokens.push(`<span class="tok-str">${safe}</span>`);
    } else if (/^\d/.test(raw)) {
      tokens.push(`<span class="tok-num">${safe}</span>`);
    } else if (KEYWORDS.has(raw)) {
      tokens.push(`<span class="tok-kw">${safe}</span>`);
    } else {
      tokens.push(safe);
    }
    last = idx + raw.length;
  }
  if (last < line.length) tokens.push(escapeHtml(line.slice(last)));
  return tokens.join('');
}

/** Simple LCS-based line diff between previous and current text. */
export function computeLineDiff(before: string, after: string): DiffLine[] {
  const a = before ? before.split('\n') : [];
  const b = after ? after.split('\n') : [];
  const m = a.length;
  const n = b.length;

  // Guard huge files with fast fallback
  if (m * n > 250_000) {
    return [
      ...a.map((text, i) => ({ kind: 'del' as const, text, oldNum: i + 1 })),
      ...b.map((text, i) => ({ kind: 'add' as const, text, newNum: i + 1 })),
    ];
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i]![j] =
        a[i] === b[j]
          ? (dp[i + 1]![j + 1] ?? 0) + 1
          : Math.max(dp[i + 1]![j] ?? 0, dp[i]![j + 1] ?? 0);
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ kind: 'context', text: a[i]!, oldNum: i + 1, newNum: j + 1 });
      i++;
      j++;
    } else if ((dp[i + 1]![j] ?? 0) >= (dp[i]![j + 1] ?? 0)) {
      out.push({ kind: 'del', text: a[i]!, oldNum: i + 1 });
      i++;
    } else {
      out.push({ kind: 'add', text: b[j]!, newNum: j + 1 });
      j++;
    }
  }
  while (i < m) {
    out.push({ kind: 'del', text: a[i]!, oldNum: i + 1 });
    i++;
  }
  while (j < n) {
    out.push({ kind: 'add', text: b[j]!, newNum: j + 1 });
    j++;
  }
  return out;
}
