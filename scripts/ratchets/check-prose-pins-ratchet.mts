// Ratchet: prose pins per test file. A prose pin is `expect(<x>)[.not].toContain|toMatch(<string or
// regex literal>)` where <x> holds text read from a file (an identifier assigned from a read call,
// or a read call itself). Prints `path<TAB>count` per test file with at least one pin to the
// baseline helper of the ratchet skill. See docs/agents-md-refs/tests.md.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

const BASELINE = path.resolve('scripts/ratchets/prose-pins.baseline.json');
const HELPER = path.resolve('skills/shared/ratchet/scripts/baseline.mts');
const READ = /\b(?:readFileSync|readFile|readText|readSkill)\b/;
const LITERAL =
  String.raw`(?:'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|` +
  '`(?:[^`\\\\]|\\\\.)*`' +
  String.raw`|\/(?:[^/\\\n]|\\.)+\/[a-z]*)`;

export function countPins(source: string): number {
  const tainted = new Set<string>();
  for (const m of source.matchAll(/\b(?:const|let|var)\s+(\w+)\s*(?::[^=]+)?=\s*([^;]*)/g))
    if (READ.test(m[2])) tainted.add(m[1]);
  const call = new RegExp(
    String.raw`expect\(\s*([^()]*(?:\([^()]*\)[^()]*)*)\)\s*\.(?:not\.)?(?:toContain|toMatch)\(\s*${LITERAL}\s*[,)]`,
    'g',
  );
  let n = 0;
  for (const m of source.matchAll(call)) {
    const subject = m[1].trim();
    if (tainted.has(subject) || READ.test(subject)) n++;
  }
  return n;
}

export function testFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...testFiles(p));
    else if (e.name.endsWith('.test.ts')) out.push(p);
  }
  return out.sort();
}

function main(): number {
  const lines: string[] = [];
  for (const file of testFiles('test')) {
    const n = countPins(readFileSync(file, 'utf8'));
    if (n > 0) lines.push(`${file.split(path.sep).join('/')}\t${n}`);
  }
  const r = spawnSync(
    process.execPath,
    [HELPER, '--baseline', BASELINE, '--kind', 'count', ...process.argv.slice(2)],
    { input: lines.join('\n'), encoding: 'utf8' },
  );
  process.stdout.write(r.stdout ?? '');
  process.stderr.write(r.stderr ?? '');
  return r.status ?? 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href)
  process.exitCode = main();
