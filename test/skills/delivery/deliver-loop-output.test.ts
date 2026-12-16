// The console of the new loop (#1772): `loop/output.mts` and the readable lines of the claude harness.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { claude } from '../../../skills/delivery/deliver/scripts/loop/harness/claude.mts';
import {
  colourOn,
  createConsole,
  resultLine,
  stripControl,
  waitLine,
} from '../../../skills/delivery/deliver/scripts/loop/output.mts';

const dir = mkdtempSync(path.join(tmpdir(), 'loop-output-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const ESC = '\x1b[';

describe('colourOn', () => {
  it.each([
    [true, {}, true],
    [false, {}, false],
    [undefined, {}, false],
    [true, { NO_COLOR: '1' }, false],
    [true, { NO_COLOR: '' }, true],
  ])('a stream with isTTY %s and env %j: %s', (isTTY, env, on) => {
    expect(colourOn({ isTTY }, env)).toBe(on);
  });
});

describe('createConsole', () => {
  const at = new Date(2026, 11, 15, 9, 5, 7);
  const make = (colour: boolean, file: string) => {
    const lines: string[] = [];
    const out = createConsole({
      print: (line) => lines.push(line),
      colour,
      logFile: path.join(dir, file),
      width: 40,
      now: () => at,
    });
    out.progress(3, 4);
    out.log('#12 merged: https://github.test/o/r/pull/1', 'ok');
    out.session(12, { text: '· Bash npm test', tool: true });
    out.session(12, { text: 'all green' });
    out.say('merged: 1');
    return lines;
  };

  it('writes no colour code without a terminal: time, progress bar, session lines', () => {
    expect(make(false, 'plain.log')).toEqual([
      '[███████████████░░░░░] 3 of 4',
      '09:05:07 #12 merged: https://github.test/o/r/pull/1',
      '  #12 · Bash npm test',
      '  #12 all green',
      'merged: 1',
    ]);
  });

  it('colours the status line and dims a tool call on a terminal; the log file stays plain', () => {
    const lines = make(true, 'colour.log');
    expect(lines[1]).toBe('\x1b[32m09:05:07 #12 merged: https://github.test/o/r/pull/1\x1b[0m');
    expect(lines[2]).toBe('\x1b[2m  #12 · Bash npm test\x1b[0m');
    expect(lines[3]).toBe('  #12 all green');
    expect(readFileSync(path.join(dir, 'colour.log'), 'utf8')).not.toContain(ESC);
  });
});

describe('stripControl', () => {
  it.each([
    ['colour', 'a \x1b[31mred\x1b[0m b', 'a red b'],
    ['cursor move and clear', '\x1b[2J\x1b[1;1Hx\x1b[K', 'x'],
    ['window title, BEL', '\x1b]0;owned\x07title', 'title'],
    ['hyperlink, ST', '\x1b]8;;https://e.test\x1b\\link\x1b]8;;\x1b\\', 'link'],
    ['DCS', '\x1bPq#0\x1b\\done', 'done'],
    ['C1 CSI', '\x9b31mred', 'red'],
    ['two-byte escape', '\x1bcreset', 'reset'],
    ['carriage return, backspace, bell', 'a\rb\bc\x07', 'abc'],
    ['tab and plain text stay', 'a\tb ü #12', 'a\tb ü #12'],
  ])('%s', (_, text, plain) => {
    expect(stripControl(text)).toBe(plain);
  });

  it('a session line and a worker result lose the sequences of the session; the loop keeps its own colour', () => {
    const lines: string[] = [];
    const out = createConsole({ print: (line) => lines.push(line), colour: true });
    out.session(4, { text: '· Bash echo \x1b]0;pwned\x07\x1b[2Jhi', tool: true });
    out.session(4, { text: '\x1b[31mtext\x1b[0m' });
    expect(lines).toEqual(['\x1b[2m  #4 · Bash echo hi\x1b[0m', '  #4 text']);
    expect(
      resultLine(
        { kind: 'work', issue: 4, n: 1 },
        { ok: true, value: { result: 'pr', text: '\x1b]0;x\x07https://x/pull/5' } },
      ).text,
    ).toBe('#4 work-1: pr https://x/pull/5');
  });

  it('a status line and the summary lose the sequences of a worker question; the log file too', () => {
    const lines: string[] = [];
    const file = path.join(dir, 'question.log');
    const out = createConsole({
      print: (line) => lines.push(line),
      colour: true,
      logFile: file,
      now: () => new Date(2026, 11, 15, 9, 5, 7),
    });
    const question = 'which base?\x1b]0;pwned\x07\x1b[2J\x1b[H yes';
    out.log(`#4 needs you: ${question}`, 'warn');
    out.say(`needs you: #4 ${question}`);
    expect(lines).toEqual([
      '\x1b[33m09:05:07 #4 needs you: which base? yes\x1b[0m',
      'needs you: #4 which base? yes',
    ]);
    expect(readFileSync(file, 'utf8')).toBe(
      '09:05:07 #4 needs you: which base? yes\nneeds you: #4 which base? yes\n',
    );
  });
});

describe('waitLine', () => {
  it.each([
    ['blocked by o/r#12', '#13 waits for #12: blocked by #12'],
    ['blocked by x/up#9', '#13 waits for x/up#9: blocked by x/up#9'],
    ['label interactive', '#13 waits: label interactive'],
  ])('%s', (reason, line) => {
    expect(waitLine(13, reason, 'o/r')).toBe(line);
  });
});

describe('resultLine', () => {
  it.each([
    [
      { kind: 'work', n: 1 },
      { ok: true, value: { result: 'pr', text: 'https://x/pull/3' } },
      '#7 work-1: pr https://x/pull/3',
      'ok',
    ],
    [
      { kind: 'work', n: 2 },
      { ok: true, value: { result: 'question', text: 'which unit?' } },
      '#7 work-2: question which unit?',
      'warn',
    ],
    [
      { kind: 'review', n: 1 },
      { ok: true, value: { verdict: 'approve', findings: [], unmet: [] } },
      '#7 review-1: approve',
      'ok',
    ],
    [
      { kind: 'review', n: 2 },
      { ok: true, value: { verdict: 'changes', findings: [{}], unmet: ['a', 'b'] } },
      '#7 review-2: changes (1 findings, 2 unmet)',
      'warn',
    ],
    [
      { kind: 'work', n: 3 },
      { ok: false, cause: 'failed', detail: 'the session exited with 1' },
      '#7 work-3 ended without a result: failed: the session exited with 1',
      'bad',
    ],
  ] as const)('%j %j', (step, result, text, tone) => {
    expect(resultLine({ ...step, issue: 7 }, result)).toEqual({ text, tone });
  });
});

describe('claude.show', () => {
  const line = (record: unknown) => JSON.stringify(record);

  it('shows the text of the session and one line per tool call, a subagent call further in', () => {
    expect(
      claude.show(
        line({
          type: 'assistant',
          message: {
            content: [
              { type: 'text', text: 'Reading the issue.\n\nThen the tests.' },
              { type: 'tool_use', name: 'Bash', input: { command: 'npm test\necho more' } },
              { type: 'tool_use', name: 'Read', input: { file_path: '/w/src/a.mjs' } },
            ],
          },
        }),
      ),
    ).toEqual([
      { text: 'Reading the issue.' },
      { text: 'Then the tests.' },
      { text: '· Bash npm test', tool: true },
      { text: '· Read /w/src/a.mjs', tool: true },
    ]);
    expect(
      claude.show(
        line({
          type: 'assistant',
          parent_tool_use_id: 't1',
          message: {
            content: [
              { type: 'text', text: 'subagent text' },
              { type: 'tool_use', name: 'Grep', input: { pattern: 'slug' } },
            ],
          },
        }),
      ),
    ).toEqual([{ text: '  · Grep slug', tool: true }]);
  });

  it.each([
    ['a result record', line({ type: 'result', result: 'done' })],
    ['a user record', line({ type: 'user', message: { content: [] } })],
    ['a plain line', 'not json'],
  ])('shows nothing of %s', (_name, text) => {
    expect(claude.show(text)).toEqual([]);
  });
});
