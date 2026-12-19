import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../../..');
const skill = readFileSync(path.join(root, 'skills/swift/swift-implementation/SKILL.md'), 'utf8');
const section = /^## Format$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(skill)?.[1] ?? '';

describe('swift-implementation ## Format', () => {
  let repo = '';
  beforeAll(() => {
    repo = mkdtempSync(path.join(tmpdir(), 'swift-format-'));
    spawnSync('git', ['init', '-q'], { cwd: repo });
  });
  afterAll(() => rmSync(repo, { recursive: true, force: true }));

  it('names a call that Format-Changed.ps1 resolves to swift format on .swift', () => {
    const call = /Format-Changed\.ps1 ([^`]+)`/.exec(section)?.[1] ?? '';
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
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual([
      {
        tool: null,
        extensions: ['.swift'],
        requires: null,
        commands: ['swift format --in-place {files}'],
      },
    ]);
  });
});
