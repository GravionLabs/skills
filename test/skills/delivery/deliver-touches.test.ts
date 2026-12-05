// deliver: leaves whose `Touches:` lines overlap never run at the same time (#1502).
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const scripts = path.resolve(__dirname, '../../../skills/delivery/deliver/scripts');
const { parseTouches, overlaps } = (await import(
  path.join(scripts, 'touches.mts')
)) as typeof import('../../../skills/delivery/deliver/scripts/touches.mts');

describe('Touches line', () => {
  it('reads the paths of the line', () => {
    const body = '## Technical notes\n\nTouches: `a/b.rs`, src/lib/, ./max-lines.txt\n\nTests: x';
    expect(parseTouches(body)).toEqual(['a/b.rs', 'src/lib', 'max-lines.txt']);
  });
  it('reads nothing without the line', () => {
    expect(parseTouches('Files (verify before editing): `a`')).toEqual([]);
  });
  it('overlaps equal paths and a directory above', () => {
    expect(overlaps(['a/b.rs'], ['a/b.rs'])).toBe('a/b.rs');
    expect(overlaps(['a'], ['a/b.rs'])).toBe('a');
    expect(overlaps(['a/b.rs'], ['a'])).toBe('a');
    expect(overlaps(['ab'], ['a'])).toBeUndefined();
    expect(overlaps([], ['a'])).toBeUndefined();
  });
});
