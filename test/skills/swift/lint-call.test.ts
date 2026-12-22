import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../../..');
const skill = readFileSync(path.join(root, 'skills/swift/swift-implementation/SKILL.md'), 'utf8');

describe('swift-implementation lint call', () => {
  let repo = '';
  beforeAll(() => {
    repo = mkdtempSync(path.join(tmpdir(), 'swift-lint-'));
    spawnSync('git', ['init', '-q'], { cwd: repo });
  });
  afterAll(() => rmSync(repo, { recursive: true, force: true }));

  it('names a call that Format-Changed.ps1 resolves to the strict lint on .swift', () => {
    const call = /Format-Changed\.ps1 ([^`]+)`/.exec(skill)?.[1] ?? '';
    // the arguments of the skill: quoted values keep their spaces
    const args = (call.match(/'[^']*'|\S+/g) ?? []).map((a) => a.replaceAll("'", ''));
    const r = spawnSync(
      'pwsh',
      [
        '-NoProfile',
        '-File',
        path.join(root, 'skills/shared/implementation/scripts/Format-Changed.ps1'),
        ...args,
        '-WhatIf',
      ],
      { cwd: repo, encoding: 'utf8' },
    );
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual([
      {
        tool: null,
        extensions: ['.swift'],
        requires: null,
        commands: ['swift format lint --strict {files}'],
      },
    ]);
  });
});
