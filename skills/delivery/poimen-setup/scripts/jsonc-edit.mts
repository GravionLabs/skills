// Edits JSON with comments as text: an insert or a replace touches only its own place, so every other key, comment and
// line break stays. Parsing is strict apart from the comments (no trailing commas), like poimen's own reader.

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

type Child = { key?: string; start: number; node: Node }; // start: of the key, else of the value
export type Node = { start: number; end: number; value: Json; children?: Child[] };

const isBreak = (c: string | undefined) => c === '\n' || c === '\r';

/** The index after the whitespace and comments at `i`; with `sameLine` it stops at the line break. */
function skipTrivia(text: string, i: number, sameLine = false): number {
  for (;;) {
    if (' \t'.includes(text[i] ?? 'x') || (!sameLine && isBreak(text[i]))) i++;
    else if (text.startsWith('//', i)) while (i < text.length && !isBreak(text[i])) i++;
    else if (text.startsWith('/*', i)) {
      const close = text.indexOf('*/', i + 2);
      if (close < 0) throw new Error('a comment is not closed');
      i = close + 2;
    } else return i;
  }
}

/** The tree of `text` with the position of every value. Throws with the line when it is no JSON with comments. */
export function parse(text: string): Node {
  let i = 0;
  const fail = (what: string): never => {
    throw new Error(`${what} in line ${text.slice(0, i).split('\n').length}`);
  };
  const literal = (pattern: RegExp): Node => {
    pattern.lastIndex = i;
    const raw = pattern.exec(text)?.[0];
    if (!raw)
      return fail(i < text.length ? `unexpected ${JSON.stringify(text[i])}` : 'unexpected end');
    try {
      const node = { start: i, end: i + raw.length, value: JSON.parse(raw) as Json };
      i = node.end;
      return node;
    } catch {
      return fail(`invalid value ${raw}`);
    }
  };
  const string = () => literal(/"(?:[^"\\]|\\.)*"/y);
  const value = (): Node => {
    const open = text[i];
    if (open !== '{' && open !== '[') return open === '"' ? string() : literal(/[-+.\w]+/y);
    const start = i++;
    const close = open === '{' ? '}' : ']';
    const children: Child[] = [];
    i = skipTrivia(text, i);
    while (text[i] !== close) {
      if (children.length) {
        if (text[i] !== ',') fail(`"," or "${close}" expected`);
        i = skipTrivia(text, i + 1);
      }
      const at = i;
      let key: string | undefined;
      if (open === '{') {
        key = string().value as string;
        i = skipTrivia(text, i);
        if (text[i] !== ':') fail('":" expected');
        i = skipTrivia(text, i + 1);
      }
      children.push({ key, start: at, node: value() });
      i = skipTrivia(text, i);
    }
    i++;
    const result: Json =
      open === '['
        ? children.map((c) => c.node.value)
        : Object.fromEntries(children.map((c) => [c.key, c.node.value]));
    return { start, end: i, value: result, children };
  };
  i = skipTrivia(text, i);
  const root = value();
  i = skipTrivia(text, i);
  if (i < text.length) fail('text after the end');
  return root;
}

/** The value of `key` in the object `node`; of a key listed twice the last one, as JSON readers take it. */
export const child = (node: Node, key: string): Node | undefined =>
  node.children?.filter((c) => c.key === key).at(-1)?.node;

/** One line when it is short, else one entry per line. */
export function format(value: Json, indent: string, unit: string, eol: string): string {
  const spaced = (v: Json): string => {
    if (Array.isArray(v)) return `[${v.map(spaced).join(', ')}]`;
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    return `{ ${Object.entries(v)
      .map(([k, x]) => `${JSON.stringify(k)}: ${spaced(x)}`)
      .join(', ')} }`;
  };
  const line = spaced(value);
  if (value === null || typeof value !== 'object' || line.length <= 80) return line;
  const inner = indent + unit;
  const entries = Array.isArray(value)
    ? value.map((v) => format(v, inner, unit, eol))
    : Object.entries(value).map(([k, v]) => `${JSON.stringify(k)}: ${format(v, inner, unit, eol)}`);
  const [open, close] = Array.isArray(value) ? '[]' : '{}';
  return `${open}${eol}${entries.map((e) => inner + e).join(`,${eol}`)}${eol}${indent}${close}`;
}

function style(text: string) {
  const first = parse(text).children?.[0];
  const indentAt = (at: number) => {
    const line = Math.max(text.lastIndexOf('\n', at - 1), text.lastIndexOf('\r', at - 1)) + 1;
    return /^[ \t]*/.exec(text.slice(line, at))?.[0] ?? '';
  };
  return {
    eol: text.includes('\r\n') ? '\r\n' : '\n',
    unit: (first && indentAt(first.start)) || '  ',
    indentAt,
  };
}

const splice = (text: string, start: number, end: number, by: string) =>
  text.slice(0, start) + by + text.slice(end);

/**
 * Inserts `value` as entry `index` of the object or array `node` of `text`. A comment behind the entry before it, on
 * the same line, stays with that entry.
 */
export function insert(text: string, node: Node, index: number, value: Json, key?: string): string {
  const { eol, unit, indentAt } = style(text);
  const children = node.children ?? [];
  const before = children[index - 1];
  const last = index === children.length;
  const entry = (indent: string) =>
    (key === undefined ? '' : `${JSON.stringify(key)}: `) + format(value, indent, unit, eol);

  // behind the entry before (and its comma), else behind the opening bracket
  let at = node.start + 1;
  if (before) at = last ? before.node.end : skipTrivia(text, before.node.end) + 1;
  const lineEnd = skipTrivia(text, at, true);
  if (isBreak(text[lineEnd])) {
    const sibling = before ?? children[0];
    const indent = sibling ? indentAt(sibling.start) : indentAt(node.start) + unit;
    const out = splice(text, lineEnd, lineEnd, `${eol}${indent}${entry(indent)}${last ? '' : ','}`);
    return before && last ? splice(out, at, at, ',') : out;
  }
  const indent = indentAt(node.start);
  if (!children.length && key !== undefined) {
    const inner = indent + unit;
    return splice(text, at, at, `${eol}${inner}${entry(inner)}${eol}${indent}`);
  }
  if (before) return splice(text, at, at, last ? `, ${entry(indent)}` : ` ${entry(indent)},`);
  const gap = last || /\s/.test(text[at] ?? '') ? '' : ' ';
  return splice(text, at, at, `${entry(indent)}${last ? '' : ','}${gap}`);
}

/** Replaces the value `node` of `text`; comments inside it go. */
export function replace(text: string, node: Node, value: Json): string {
  const { eol, unit, indentAt } = style(text);
  return splice(text, node.start, node.end, format(value, indentAt(node.start), unit, eol));
}
