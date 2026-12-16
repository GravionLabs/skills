// The `Touches:` line of an issue: the files or directories it expects to change. The loop does not run two issues
// whose lines overlap at the same time (#1805); an issue without the line overlaps nothing.
export function parseTouches(body: string): string[] {
  const line = /^\s*(?:[-*]\s*)?\**Touches:\**\s*(.+)$/im.exec(body)?.[1] ?? '';
  const clean = (p: string) =>
    p.replaceAll('`', '').trim().replace(/^\.\//, '').replace(/\/+$/, '');
  return line.split(',').map(clean).filter(Boolean);
}

const above = (x: string, y: string) => x === y || y.startsWith(`${x}/`);
/** The first path both lists share: equal, or a directory above the other. */
export function overlaps(a: string[], b: string[]): string | undefined {
  for (const x of a)
    for (const y of b) if (above(x, y) || above(y, x)) return x.length <= y.length ? x : y;
  return undefined;
}
