// The `Touches:` line of a PBI (planner, Technical notes): the files or directories it expects to change. Two leaves
// whose lines overlap do not run at the same time (#1502); a leaf without the line overlaps nothing.

/** The paths of the `Touches:` line of an issue body (comma separated, backticks and a trailing `/` dropped). */
export function parseTouches(body: string): string[] {
  const line = /^\s*(?:[-*]\s*)?\**Touches:\**\s*(.+)$/im.exec(body ?? '');
  if (!line) return [];
  return line[1]
    .split(',')
    .map((p) => p.replaceAll('`', '').trim().replace(/^\.\//, '').replace(/\/+$/, ''))
    .filter((p) => p.length > 0);
}

/** A path overlaps another when they are equal or one is a directory above the other. */
export function overlaps(a: string[], b: string[]): string | undefined {
  for (const x of a)
    for (const y of b)
      if (x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`))
        return x.length <= y.length ? x : y;
  return undefined;
}
