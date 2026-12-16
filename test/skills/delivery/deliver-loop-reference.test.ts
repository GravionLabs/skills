import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONFIG_KEYS } from '../../../skills/delivery/deliver/scripts/legacy.mts';
import { RETRO_KEYS, REVIEW_KEYS } from '../../../skills/delivery/deliver/scripts/review.mts';

const skill = path.resolve(__dirname, '../../../skills/delivery/deliver');
const read = (file: string) =>
  readFileSync(path.join(skill, file), 'utf8').replaceAll('\r\n', '\n');

// #1458: the reference is cut to tables; the flags and the config keys of the loop must all be in them.
describe('deliver references: size and flag table (#1458)', () => {
  const loop = read('references/loop-old.md');
  const source = read('scripts/deliver-loop-old.mts');
  const block =
    /parseArgs\(\{\s*args,\s*options: \{([\s\S]*?)\n {6}\},\n {4}\}\)/.exec(source)?.[1] ?? '';
  const flags = [...block.matchAll(/^\s{8}'?([a-z-]+)'?: \{/gm)].map((m) => m[1]!);

  it('reads the option parser', () => {
    expect(flags).toContain('milestone');
    expect(flags).toContain('no-retro');
    expect(flags.length).toBeGreaterThan(20);
  });

  it('has every flag of the parser in the table', () => {
    for (const flag of flags) expect(loop, `--${flag}`).toContain(`\`--${flag}`);
  });

  it('has every config key of the loop in the table', () => {
    for (const key of CONFIG_KEYS) expect(loop, key).toContain(`\`${key}\``);
    for (const key of [...REVIEW_KEYS, ...RETRO_KEYS]) expect(loop, key).toContain(key);
  });

  // loop-old.md is frozen until #1774 deletes it; its pointer to the new loop takes the 100 more (#1772)
  it('keeps loop-old.md within 12,100 and gates.md within 10,000 characters', () => {
    expect(loop.length).toBeLessThanOrEqual(12_100);
    expect(read('references/gates.md').length).toBeLessThanOrEqual(10_000);
  });
});

// #1772: loop.md describes the new loop (`loop/main.mts`) in at most 80 lines.
describe('deliver references/loop.md: the new loop (#1772)', () => {
  const loop = read('references/loop.md');
  const main = read('scripts/loop/main.mts');
  const flags = Object.keys(
    Object.fromEntries(
      [
        ...(/options: \{([\s\S]*?)\n {6}\},/.exec(main)?.[1] ?? '').matchAll(/'?([a-z-]+)'?: \{/g),
      ].map((m) => [m[1]!, true]),
    ),
  );

  it('has at most 80 lines and the sections command line, states, settings and ends', () => {
    expect(loop.trimEnd().split('\n').length).toBeLessThanOrEqual(80);
    const headings = [...loop.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    expect(headings).toEqual(['Command line', 'States', 'Settings', 'Ends', 'Output and events']);
  });

  it('names every flag of main.mts', () => {
    expect(flags).toEqual(['base', 'watch', 'dry-run']);
    expect(flags.filter((flag) => !loop.includes(`--${flag}`))).toEqual([]);
  });
});
