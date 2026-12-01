// deliver: the loop (deliver-loop.mts) against a fake tracker and a fake harness in a real git repository, and
// the check verdict of the GitHub tracker. The loop is started as its own process, as a user starts it.
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { type Server, createServer } from 'node:http';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  APP_PERMISSIONS,
  appSettings,
  tokenSource,
  tokenSources,
} from '../../../skills/delivery/deliver/scripts/app-token.mts';
import {
  cmdLine,
  launchCommand,
  promptPath,
  resolveWindows,
} from '../../../skills/delivery/deliver/scripts/process.mts';
import { HARNESSES } from '../../../skills/delivery/deliver/scripts/harness.mts';
import {
  checkVerdict,
  mergedPullSince,
  closesIssue,
  openPullsOf,
} from '../../../skills/delivery/deliver/scripts/tracker/github.mts';
import { type ProfileEvent, profileValidator } from '../../helpers/agent-events-profile';

import {
  type Outcome,
  git,
  loop,
  loopScript,
  READY,
  RED,
  skill,
  root,
  repo,
  fixture,
} from './deliver/run-loop';

fixture();
let pathCase = 0;
const profile = profileValidator(
  'deliver@2',
  'skills/delivery/deliver/schema/deliver-profile.schema.json',
);

describe('deliver loop: base check', () => {
  const items = [{ id: 81, title: '[PBI] feat: one' }];

  it('starts the issue on a green base without a rerun', async () => {
    const out = await loop({ items, base: ['green'] });
    expect(out.status).toBe(0);
    expect(out.calls).not.toContain('rerun');
    expect(out.merges).toHaveLength(1);
  });

  it('reruns a red base once and goes on when it is green, no Bug', async () => {
    const out = await loop({ items, base: ['red', 'green'] });
    expect(out.status).toBe(0);
    expect(out.calls).toContain('rerun');
    expect(out.calls).not.toContain('baseBug');
    expect(out.log).toContain('main: green after rerun (flake)');
    expect(out.merges.map((m) => m.pull)).toEqual([181]);
  });

  it('files a Bug for a base that stays red, delivers it first and goes on', async () => {
    const out = await loop({ items, base: ['red', 'red', 'green'] });
    expect(out.status).toBe(0);
    expect(out.calls.filter((c) => c === 'baseBug')).toHaveLength(1);
    expect(out.merges.map((m) => m.pull)).toEqual([1000, 181]);
    expect(out.sessions.map((s) => s.id)).toEqual([900, 81]);
  });

  it('works the Bug of a red base in a milestone run although the milestone does not hold it', async () => {
    const out = await loop({ items, base: ['red', 'red', 'green'] }, { milestone: true });
    expect(out.status).toBe(0);
    expect(out.sessions.map((s) => s.id)).toEqual([900, 81]);
    expect(out.releasePulls).toBe(1);
  });

  it('ends blocked (exit 2) when the base is red after its repair', async () => {
    const out = await loop({ items, base: ['red', 'red', 'red'] });
    expect(out.status).toBe(2);
    expect(out.merges.map((m) => m.pull)).toEqual([1000]);
    expect(out.sessions.map((s) => s.id)).toEqual([900]);
    const last = out.stdout.trim().split('\n').slice(-1)[0];
    expect(out.stdout).toMatch(
      /blocked: main is red \(ci\) after its repair, Bug https:\/\/example\.test\/issues\/900/,
    );
    expect(last).toBeTruthy();
    expect(out.events.at(-1)).toMatchObject({ outcome: 'failed' });
    expect(out.events).toContainEqual(
      expect.objectContaining({ type: 'attention', reason: 'deliver.base-red' }),
    );
    profile.expectRun(out.events as ProfileEvent[]);
  });

  it('starts the issue when the base state cannot be read', async () => {
    const out = await loop({ items, base: ['throw'] });
    expect(out.status).toBe(0);
    expect(out.merges).toHaveLength(1);
    expect(out.log).toContain('state unreadable');
  });
});

describe('deliver loop', () => {
  it('merges an issue and then the issue it blocked', async () => {
    const out = await loop({
      items: [
        { id: 12, title: '[PBI] feat: second', blockedBy: [11] },
        { id: 11, title: '[PBI] feat: first' },
      ],
    });
    expect(out.status).toBe(0);
    expect(out.merges).toEqual([
      { call: 'merge', pull: 111, head: 'abc123' },
      { call: 'merge', pull: 112, head: 'abc123' },
    ]);
    expect(out.results.map((r) => [r.issue, r.outcome])).toEqual([
      [11, 'merged'],
      [12, 'merged'],
    ]);
    // --issues without a base: the default branch
    expect(out.sessions[0]?.prompt).toMatch(
      /^\/deliver 11 --base main --issue-file \S+11\.issue\.md$/,
    );
    // the running sessions are counted in deliver.sessions events of their own (parallel cases)
    // beside them the steps, workers and gates of the leaf flow
    const steps = ['step.started', 'deliver.worker', 'deliver.gate', 'deliver.sessions'];
    expect(out.events.map((e) => e.type).filter((type) => !steps.includes(type))).toEqual([
      'run.started',
      'progress',
      'task.started',
      'step.finished',
      'step.finished',
      'step.finished',
      'deliver.merged',
      'task.finished',
      'progress',
      'task.started',
      'step.finished',
      'step.finished',
      'step.finished',
      'deliver.merged',
      'task.finished',
      'progress',
      'run.finished',
    ]);
    expect(out.events.at(-1)?.outcome).toBe('succeeded');
    // the bar after each start line (NO_COLOR: plain text); the second issue is the last one
    expect(out.stdout).toMatch(/#11 start: .*\n.* \[█+░+\] 1 of 2\n/);
    expect(out.stdout).toMatch(/#12 start: .*\n.* \[█{20}\] 2 of 2\n/);
    expect(out.stdout).not.toContain('\x1b');
    // merged: the worktree of the issue is gone
    expect(existsSync(path.join(root, 'repo-wt-11'))).toBe(false);
  });

  it('waits until a merged issue is closed so the issue it blocked is delivered in the same run', async () => {
    const out = await loop({
      items: [
        { id: 72, title: '[PBI] feat: second', blockedBy: [71] },
        { id: 71, title: '[PBI] feat: first' },
      ],
      closeAfterCalls: 4,
    });
    expect(out.status).toBe(0);
    expect(out.results.map((r) => [r.issue, r.outcome])).toEqual([
      [71, 'merged'],
      [72, 'merged'],
    ]);
    expect(out.events.at(-1)?.outcome).toBe('succeeded');
  });

  it('does not merge the open pull request of a failed session', async () => {
    // the leaf flow takes a session with a result line as done, whatever its exit code
    const out = await loop(
      { items: [{ id: 21, title: '[PBI] feat: fails' }], exits: [3] },
      { legacy: true },
    );
    expect(out.status).toBe(2);
    expect(out.merges).toEqual([]);
    expect(out.results[0]).toMatchObject({ outcome: 'aside', reason: 'session failed (exit 3)' });
    expect(out.events.find((e) => e.type === 'attention')).toMatchObject({
      reason: 'deliver.set-aside',
      needsYou: true,
    });
    // an incomplete run does not end as succeeded; the text names the counts
    expect(out.events.at(-1)).toMatchObject({
      type: 'run.finished',
      outcome: 'failed',
      reason: 'deliver.incomplete',
      text: 'blocked: merged 0, set aside 1, waiting 0',
    });
    // not merged: the worktree may hold work that is not pushed
    expect(existsSync(path.join(root, 'repo-wt-21'))).toBe(true);
  });

  it('starts one repair session for a red check and merges when it is green', async () => {
    const out = await loop(
      { items: [{ id: 31, title: '[PBI] feat: red once' }], gates: [RED, READY] },
      { legacy: true },
    );
    expect(out.status).toBe(0);
    expect(out.sessions).toHaveLength(2);
    expect(out.merges).toHaveLength(1);
  });

  it('sets an issue aside when the check is red after the repair session', async () => {
    const out = await loop(
      { items: [{ id: 41, title: '[PBI] feat: red twice' }], gates: [RED] },
      { legacy: true },
    );
    expect(out.status).toBe(2);
    expect(out.sessions).toHaveLength(2);
    expect(out.merges).toEqual([]);
    expect(out.results[0]).toMatchObject({ outcome: 'aside', reason: 'red: ci' });
  });

  it('ends a loop interrupted with Ctrl+C during a hanging session as stopped', async () => {
    const out = await loop(
      { items: [{ id: 53, title: '[PBI] feat: hangs' }], hangs: true },
      { whenStdout: (stdout, stop) => stdout.includes('working') && stop() },
    );
    expect(out.status).toBe(130);
    expect(out.merges).toEqual([]);
    expect(out.results[0]).toMatchObject({ outcome: 'stopped' });
    expect(out.final).toMatchObject({ run: 'finished' });
    const finished = out.events.filter((e) => e.type === 'run.finished');
    expect(finished).toHaveLength(1);
    expect(finished[0]).toMatchObject({ outcome: 'cancelled' });
    expect(finished[0]?.reason).toBeUndefined();
    expect(JSON.stringify(finished[0])).not.toMatch(/no progress|failed/);
  }, 20_000);

  it('does not merge after a stop request during the check wait', async () => {
    const out = await loop(
      {
        items: [{ id: 51, title: '[PBI] feat: stopped' }],
        gates: [{ state: 'pending', reported: true }],
      },
      // the line the stop waits for is the old flow's
      { whenStdout: (stdout, stop) => stdout.includes('waits for checks') && stop(), legacy: true },
    );
    expect(out.status).toBe(130);
    expect(out.merges).toEqual([]);
    expect(out.results[0]).toMatchObject({ outcome: 'stopped' });
    expect(out.events.at(-1)).toMatchObject({ type: 'run.finished', outcome: 'cancelled' });
  });

  // SIGINT cannot be sent to a process on Windows; there the stop file is only read every 500 ms
  it.skipIf(process.platform === 'win32').each([
    ['gate', { stopInGate: true }],
    ['the read of the changed files', { stopInChangedFiles: true }],
    [
      'the read of protected files',
      { stopInChangedFiles: true, files: ['.github/x.yml'] as string[] },
    ],
  ] as const)('does not merge when the stop request arrives during %s', async (_name, stop) => {
    // the fake tracker sends the stop request inside the call: no timing window in the test
    // the leaf flow hands a protected path over before any session, stop request or not
    const out = await loop(
      { items: [{ id: 52, title: '[PBI] feat: stopped late' }], ...stop },
      { legacy: 'files' in stop },
    );
    expect(out.status).toBe(130);
    expect(out.merges).toEqual([]);
    expect(out.results[0]).toMatchObject({ outcome: 'stopped' });
    // the item keeps the label of its stage
    expect(out.stages.map((s) => s.stage)).not.toContain('handover');
  });

  it('does not merge a pull request that got a protected path after the session ended', async () => {
    const out = await loop({
      items: [{ id: 62, title: '[PBI] feat: pushed later' }],
      filesLater: ['src/a.ts', '.github/workflows/x.yml'],
    });
    expect(out.status).toBe(3);
    expect(out.sessions).toHaveLength(1);
    expect(out.merges).toEqual([]);
    expect(out.results[0]?.reason).toBe(
      'changes protected paths (.github/workflows/x.yml), merge it yourself',
    );
  });

  it.each([
    ['another case', '.Claude/settings.json'],
    ['a file named like a protected directory', '.agents'],
    ['a manifest in another case', 'sub/Package.json'],
  ])('treats %s as a protected path', async (_name, file) => {
    pathCase += 1;
    const out = await loop({
      items: [{ id: 600 + pathCase, title: '[PBI] feat: path' }],
      files: [file],
    });
    expect(out.status).toBe(3);
    expect(out.merges).toEqual([]);
  });

  it('does not merge an older pull request when the session asked for a decision', async () => {
    const out = await loop({
      items: [{ id: 63, title: '[PBI] feat: question' }],
      needsDecision: true,
    });
    expect(out.status).toBe(2);
    expect(out.merges).toEqual([]);
    expect(out.results[0]).toMatchObject({ outcome: 'aside', reason: 'needs-decision' });
  });

  it('starts no repair session when a person closed the pull request', async () => {
    const out = await loop({
      items: [{ id: 64, title: '[PBI] feat: closed' }],
      gates: [{ state: 'closed' }],
    });
    expect(out.status).toBe(2);
    expect(out.sessions).toHaveLength(1);
    expect(out.results[0]?.reason).toContain('pull request closed');
  });

  it('refuses a test hook that points into the repository', () => {
    const refusal = (env: Record<string, string>): string => {
      try {
        execFileSync('node', [loopScript, '--issues', '1'], {
          cwd: repo,
          env: { ...process.env, ...env },
          stdio: 'pipe',
        });
        return 'not refused';
      } catch (error) {
        const { status, stderr } = error as { status: number; stderr: Buffer };
        return `${status} ${String(stderr).trim()}`;
      }
    };
    expect(refusal({ DELIVER_TRACKER_DIR: path.join(repo, 'tools') })).toBe(
      '64 DELIVER_TRACKER_DIR must not be inside the repository',
    );
    expect(refusal({ DELIVER_HARNESS: JSON.stringify(['node', path.join(repo, 'x.mjs')]) })).toBe(
      '64 DELIVER_HARNESS must not name a file inside the repository',
    );
  });

  describe('package.json (#967)', () => {
    const pkg = (o: object) => JSON.stringify(o);
    const base = { name: 'x', scripts: { test: 'vitest' }, dependencies: { a: '1' } };
    const run = (head?: string, baseText: string | null = pkg(base), files = ['package.json']) =>
      loop({
        items: [{ id: 63, title: '[PBI] feat: dependency' }],
        files,
        packageJson: { base: baseText ?? undefined, head },
      });
    it('merges a change of the dependency maps only', async () => {
      const out = await run(
        pkg({
          dependencies: { b: '2' },
          name: 'x',
          scripts: { test: 'vitest' },
          devDependencies: { c: '3' },
        }),
      );
      expect(out.merges).toHaveLength(1);
    });
    it.each([
      [
        'a postinstall script',
        { ...base, scripts: { ...base.scripts, postinstall: 'x' } },
        'scripts',
      ],
      ['packageManager', { ...base, packageManager: 'pnpm@10' }, 'packageManager'],
    ])('hands over %s', async (_name, head, key) => {
      const out = await run(pkg(head));
      expect(out.merges).toEqual([]);
      expect(out.results[0]?.reason).toBe(
        `changes protected paths (package.json: ${key}), merge it yourself`,
      );
    });
    it('names scripts when dependencies change too', async () => {
      const out = await run(pkg({ ...base, dependencies: { a: '2' }, scripts: {} }));
      expect(out.results[0]?.reason).toBe(
        'changes protected paths (package.json: scripts), merge it yourself',
      );
    });
    it.each([
      ['invalid JSON', '{ nope', pkg(base)],
      ['an added file', pkg(base), null],
      ['a deleted file', undefined, pkg(base)],
    ])('hands over %s', async (_name, head, before) => {
      const out = await run(head, before);
      expect(out.merges).toEqual([]);
      expect(out.results[0]?.reason).toBe(
        'changes protected paths (package.json), merge it yourself',
      );
    });
  });

  describe('Cargo.toml (#970)', () => {
    const base = [
      '[package]',
      'name = "x"',
      'version = "0.1.0"',
      '',
      '[dependencies]',
      'serde = { version = "1", features = ["derive"] }',
      '',
    ].join('\n');
    const run = (head?: string, before: string | null = base) =>
      loop({
        items: [{ id: 63, title: '[PBI] feat: dependency' }],
        files: ['Cargo.toml'],
        cargoToml: { base: before ?? undefined, head },
      });
    const handedOver = async (head: string | undefined, reason: string, before?: string | null) => {
      const out = await run(head, before);
      expect(out.merges).toEqual([]);
      expect(out.results[0]?.reason).toBe(`changes protected paths (${reason}), merge it yourself`);
    };
    it('merges a crate added to [dependencies]', async () => {
      expect((await run(`${base}tokio = "1"\n`)).merges).toHaveLength(1);
    });
    it('merges a changed feature list, a sub-table, a target table and a multi-line array', async () => {
      const head = base
        .replace('["derive"]', '[\n  "derive", # comment\n  "std",\n]')
        .concat('[dependencies.anyhow]\nversion = "1"\n')
        .concat('[target.\'cfg(unix)\'.dev-dependencies]\nlibc = "0.2"\n')
        .concat('[workspace.dependencies]\nrand.version = "0.8"\n');
      expect((await run(head)).merges).toHaveLength(1);
    });
    it('hands over [patch.crates-io] naming patch', async () => {
      await handedOver(
        `${base}[patch.crates-io]\nserde = { version = "1" }\n`,
        'Cargo.toml: patch',
      );
    });
    it('hands over a changed package.build', async () => {
      await handedOver(
        base.replace('version = "0.1.0"', 'build = "x.rs"'),
        'Cargo.toml: package.build, package.version',
      );
    });
    it('hands over a git or path dependency', async () => {
      await handedOver(
        `${base}x = { git = "https://example.com/x" }\n`,
        'Cargo.toml: dependencies.x',
      );
      await handedOver(`${base}[dependencies.y]\npath = "../y"\n`, 'Cargo.toml: dependencies.y');
    });
    it('hands over a new table header outside the list', async () => {
      await handedOver(`${base}[profile.release]\nlto = true\n`, 'Cargo.toml: profile');
      await handedOver(`${base}[lints]\n`, 'Cargo.toml: lints');
    });
    it('hands over a header inside a multi-line string', async () => {
      await handedOver(`${base}[package.metadata]\nx = """\n[dependencies]\n"""\n`, 'Cargo.toml');
    });
    it.each([
      ['an array table', `${base}[[bin]]\nname = "a"\n`],
      ['a multi-line array outside a dependency', `${base}[package.metadata]\nx = [\n1,\n]\n`],
      ['a duplicate key', `${base}[dependencies]\n`],
      ['text that is not TOML', 'nope nope'],
    ])('hands over %s', async (_name, head) => {
      await handedOver(head, 'Cargo.toml');
    });
    it('hands over a changed number that a double cannot tell apart', async () => {
      const before = `${base}[profile.release]\nx = 1e999\n`;
      await handedOver(before.replace('1e999', '2e999'), 'Cargo.toml: profile', before);
    });
    it('hands over an added and a deleted file', async () => {
      await handedOver(base, 'Cargo.toml', null);
      await handedOver(undefined, 'Cargo.toml');
    });
  });

  describe('go.mod (#973)', () => {
    const base = [
      'module example.com/x',
      '',
      'go 1.24',
      '',
      'toolchain go1.24.1',
      '',
      'require github.com/a/a v1.0.0',
      '',
      'require (',
      '\tgithub.com/b/b v1.2.3',
      '\tgithub.com/c/c v0.1.0 // indirect',
      ')',
      '',
    ].join('\n');
    const run = (head?: string, before: string | null = base) =>
      loop({
        items: [{ id: 64, title: '[PBI] feat: dependency' }],
        files: ['go.mod'],
        goMod: { base: before ?? undefined, head },
      });
    const handedOver = async (head: string | undefined, reason: string, before?: string | null) => {
      const out = await run(head, before);
      expect(out.merges).toEqual([]);
      expect(out.results[0]?.reason).toBe(`changes protected paths (${reason}), merge it yourself`);
    };
    it('merges a module added to a require block', async () => {
      expect(
        (
          await run(
            base.replace(
              '\tgithub.com/b/b v1.2.3',
              '\tgithub.com/b/b v1.2.3\n\tgithub.com/d/d v2.0.0+incompatible',
            ),
          )
        ).merges,
      ).toHaveLength(1);
    });
    it('merges a version bump with // indirect, a single-line change and a removal', async () => {
      expect(
        (await run(base.replace('v0.1.0 // indirect', 'v0.2.0 // indirect'))).merges,
      ).toHaveLength(1);
      expect((await run(base.replace('a/a v1.0.0', 'a/a v1.1.0'))).merges).toHaveLength(1);
      expect((await run(base.replace('\tgithub.com/b/b v1.2.3\n', ''))).merges).toHaveLength(1);
    });
    it('hands over a replace, naming it', async () => {
      await handedOver(`${base}replace github.com/a/a => ../evil\n`, 'go.mod: replace');
    });
    it('hands over a changed toolchain, go and module line', async () => {
      await handedOver(base.replace('go1.24.1', 'go1.99.0'), 'go.mod: toolchain');
      await handedOver(base.replace('go 1.24', 'go 1.25'), 'go.mod: go');
      await handedOver(base.replace('example.com/x', 'example.com/y'), 'go.mod: module');
    });
    it('names every other directive that differs', async () => {
      await handedOver(
        `${base.replace('go 1.24', 'go 1.25')}exclude github.com/a/a v0.9.0\n`,
        'go.mod: exclude, go',
      );
    });
    it.each([
      ['a backtick string', `${base}replace x => \`y\`\n`],
      ['a quote', base.replace('github.com/a/a', '"github.com/a/a"')],
      ['an unknown directive', `${base}frobnicate x\n`],
      ['an unclosed block', `${base}require (\n\tgithub.com/z/z v1.0.0\n`],
      ['a require without a version', base.replace('a/a v1.0.0', 'a/a')],
    ])('hands over %s', async (_name, head) => {
      await handedOver(head, 'go.mod');
    });
    it('hands over an added and a deleted file', async () => {
      await handedOver(base, 'go.mod', null);
      await handedOver(undefined, 'go.mod');
    });
  });

  describe('Directory.Packages.props (#974)', () => {
    const base = [
      '<Project>',
      '  <PropertyGroup>',
      '    <ManagePackageVersionsCentrally>true</ManagePackageVersionsCentrally>',
      '  </PropertyGroup>',
      '  <ItemGroup Label="Test">',
      '    <!-- the test packages -->',
      '    <PackageVersion Include="NUnit" Version="4.5.1" />',
      '    <PackageVersion Include="Shouldly" Version="4.3.0" />',
      '  </ItemGroup>',
      '</Project>',
      '',
    ].join('\n');
    const run = (head?: string, before: string | null = base) =>
      loop({
        items: [{ id: 65, title: '[PBI] feat: dependency' }],
        files: ['Directory.Packages.props'],
        packagesProps: { base: before ?? undefined, head },
      });
    const handedOver = async (head: string | undefined, reason: string, before?: string | null) => {
      const out = await run(head, before);
      expect(out.merges).toEqual([]);
      expect(out.results[0]?.reason).toBe(`changes protected paths (${reason}), merge it yourself`);
    };
    const add = (line: string) => base.replace('  </ItemGroup>', `    ${line}\n  </ItemGroup>`);
    it('merges a PackageVersion added, removed and bumped', async () => {
      expect(
        (await run(add('<PackageVersion Include="Moq" Version="1.0.0" />'))).merges,
      ).toHaveLength(1);
      expect(
        (await run(base.replace('    <PackageVersion Include="NUnit" Version="4.5.1" />\n', '')))
          .merges,
      ).toHaveLength(1);
      expect((await run(base.replace('4.5.1', '4.6.0'))).merges).toHaveLength(1);
    });
    it('hands over a GlobalPackageReference, naming it', async () => {
      await handedOver(
        add('<GlobalPackageReference Include="Evil" Version="1.0.0" />'),
        'Directory.Packages.props: GlobalPackageReference',
      );
    });
    it('hands over a Condition, a VersionOverride and an extra attribute', async () => {
      await handedOver(
        add('<PackageVersion Include="Moq" Version="1.0.0" Condition="true" />'),
        'Directory.Packages.props: PackageVersion',
      );
      await handedOver(
        add('<PackageVersion Include="Moq" Version="1.0.0" VersionOverride="2.0.0" />'),
        'Directory.Packages.props: PackageVersion',
      );
      await handedOver(
        base.replace('<ItemGroup Label="Test">', '<ItemGroup Condition="true">'),
        'Directory.Packages.props: ItemGroup, PackageVersion',
      );
    });
    it('hands over a changed property, an import and a target', async () => {
      await handedOver(
        base.replace('>true<', '>false<'),
        'Directory.Packages.props: ManagePackageVersionsCentrally',
      );
      await handedOver(
        base.replace('</Project>', '  <Import Project="evil.props" />\n</Project>'),
        'Directory.Packages.props: Import',
      );
      await handedOver(
        base.replace('</Project>', '  <Target Name="X"><Exec Command="x" /></Target>\n</Project>'),
        'Directory.Packages.props: Exec, Target',
      );
    });
    it('hands over an item that moved out of the plain group', async () => {
      await handedOver(
        base.replace(
          '</Project>',
          '  <Target Name="X">\n  <ItemGroup>\n    <PackageVersion Include="Moq" Version="1" />\n  </ItemGroup>\n  </Target>\n</Project>',
        ),
        'Directory.Packages.props: ItemGroup, PackageVersion, Target',
      );
    });
    it.each([
      [
        'a comment that hides an element',
        add('<!-- <PackageVersion Include="Moq" Version="1" /> -->'),
      ],
      ['CDATA', add('<![CDATA[ x ]]>')],
      ['a single-quoted attribute', add("<PackageVersion Include='Moq' Version='1' />")],
      ['a mismatched tag', base.replace('</ItemGroup>', '</Group>')],
    ])('hands over %s', async (_name, head) => {
      await handedOver(head, 'Directory.Packages.props');
    });
    it('hands over a reordered property and a reordered import', async () => {
      const props = '<PropertyGroup><A>1</A><A>2</A></PropertyGroup>';
      const imports = '<Import Project="a.props" /><Import Project="b.props" />';
      for (const [x, y] of [
        [props, props.replace('<A>1</A><A>2</A>', '<A>2</A><A>1</A>')],
        [imports, '<Import Project="b.props" /><Import Project="a.props" />'],
      ]) {
        await handedOver(
          base.replace('</Project>', `${y}</Project>`),
          x === props ? 'Directory.Packages.props: A' : 'Directory.Packages.props: Import',
          base.replace('</Project>', `${x}</Project>`),
        );
      }
    });
    it('hands over an item over several lines', async () => {
      await handedOver(
        add('<PackageVersion Include="Moq"\n Version="1.0.0" />'),
        'Directory.Packages.props: PackageVersion',
      );
    });
    it('hands over an added and a deleted file', async () => {
      await handedOver(base, 'Directory.Packages.props', null);
      await handedOver(undefined, 'Directory.Packages.props');
    });
  });

  describe('pyproject.toml (#972)', () => {
    const base = [
      '[build-system]',
      'requires = ["hatchling"]',
      'build-backend = "hatchling.build"',
      '',
      '[project]',
      'name = "x"',
      'requires-python = ">=3.11"',
      'dependencies = [',
      '  "requests>=2",',
      ']',
      '',
      '[project.optional-dependencies]',
      'cli = ["click"]',
      '',
      '[project.scripts]',
      'x = "x:main"',
      '',
      '[dependency-groups]',
      'dev = ["pytest>=8", {include-group = "lint"}]',
      'lint = ["ruff"]',
      '',
      '[tool.pytest.ini_options]',
      'addopts = "-q"',
      '',
    ].join('\n');
    const run = (head?: string, before: string | null = base) =>
      loop({
        items: [{ id: 63, title: '[PBI] feat: dependency' }],
        files: ['pyproject.toml'],
        pyproject: { base: before ?? undefined, head },
      });
    const handedOver = async (head: string | undefined, reason: string, before?: string | null) => {
      const out = await run(head, before);
      expect(out.merges).toEqual([]);
      expect(out.results[0]?.reason).toBe(`changes protected paths (${reason}), merge it yourself`);
    };
    it('merges a package added to project.dependencies', async () => {
      expect(
        (
          await run(
            base.replace(
              '"requests>=2",',
              '"requests>=2",\n  "httpx[http2]~=0.27; python_version >= \'3.9\'",',
            ),
          )
        ).merges,
      ).toHaveLength(1);
    });
    it('merges a changed dependency group entry and an optional dependency', async () => {
      const head = base
        .replace('"pytest>=8"', '"pytest>=9"')
        .replace('["click"]', '["click", "rich"]');
      expect((await run(head)).merges).toHaveLength(1);
    });
    it('merges a removed entry and tool.uv.dev-dependencies', async () => {
      expect((await run(base.replace('  "requests>=2",\n', ''))).merges).toHaveLength(1);
      expect((await run(`${base}[tool.uv]\ndev-dependencies = ["mypy"]\n`)).merges).toHaveLength(1);
    });
    it('hands over a changed build-system.requires', async () => {
      await handedOver(
        base.replace('["hatchling"]', '["hatchling", "evil"]'),
        'pyproject.toml: build-system',
      );
    });
    it.each([
      ['a git+ reference', 'evil @ git+https://example.com/e.git'],
      ['a URL reference', 'evil@https://example.com/e.whl'],
      ['a file path', '../evil'],
      ['a bare URL', 'https://example.com/e.whl'],
    ])('hands over a requirement with %s', async (_name, item) => {
      await handedOver(
        base.replace('"requests>=2",', `"requests>=2", "${item}",`),
        'pyproject.toml: project.dependencies',
      );
    });
    it('hands over a changed tool.pytest, project.scripts and requires-python', async () => {
      await handedOver(base.replace('-q', '-p evil'), 'pyproject.toml: tool.pytest');
      await handedOver(base.replace('x:main', 'evil:main'), 'pyproject.toml: project.scripts');
      await handedOver(base.replace('>=3.11', '>=3.9'), 'pyproject.toml: project.requires-python');
    });
    it('hands over tool.uv.sources, tool.uv.index and tool.poetry.source', async () => {
      await handedOver(
        `${base}[tool.uv.sources]\nrequests = { git = "https://x.test/r.git" }\n`,
        'pyproject.toml: tool.uv.sources',
      );
      await handedOver(`${base}[tool.poetry]\nsource = []\n`, 'pyproject.toml: tool.poetry');
    });
    it('names the other part when a dependency changes too', async () => {
      await handedOver(
        base.replace('"click"', '"click", "rich"').replace('x:main', 'y:main'),
        'pyproject.toml: project.scripts',
      );
    });
    it.each([
      ['a multi-line string', `${base}[tool.x]\nnote = """\n[project]\n"""\n`],
      ['an array table', `${base}[[tool.uv.index]]\nurl = "https://x.test"\n`],
      ['text that is not TOML', 'nope nope'],
      ['a duplicate key', `${base.replace('[project]', '[project]\nname = "y"')}`],
    ])('hands over %s', async (_name, head) => {
      await handedOver(head, 'pyproject.toml');
    });
    it('hands over an added and a deleted file', async () => {
      await handedOver(base, 'pyproject.toml', null);
      await handedOver(undefined, 'pyproject.toml');
    });
  });

  describe('pnpm-workspace.yaml (#971)', () => {
    const base = [
      'packages:',
      "  - 'apps/*'",
      'onlyBuiltDependencies:',
      '  - esbuild',
      'minimumReleaseAge: 1440',
      'catalog:',
      "  '@angular/core': ^21.0.0",
      '  zod: ~3.2.0',
      'catalogs:',
      '  legacy:',
      '    react: 18.3.1',
      '',
    ].join('\n');
    const run = (head?: string, before: string | null = base) =>
      loop({
        items: [{ id: 63, title: '[PBI] feat: dependency' }],
        files: ['pnpm-workspace.yaml'],
        pnpmWorkspace: { base: before ?? undefined, head },
      });
    const handedOver = async (head: string | undefined, reason: string, before?: string | null) => {
      const out = await run(head, before);
      expect(out.merges).toEqual([]);
      expect(out.results[0]?.reason).toBe(`changes protected paths (${reason}), merge it yourself`);
    };
    it('merges a bumped catalog version', async () => {
      expect((await run(base.replace('~3.2.0', '^3.3.0'))).merges).toHaveLength(1);
    });
    it('merges a new, a removed and a named catalog entry', async () => {
      const head = base
        .replace('  zod: ~3.2.0\n', '  rxjs: ">=7 <8"\n  local: workspace:*\n')
        .replace('react: 18.3.1', 'react: 19.0.0\n    vue: 3.x');
      expect((await run(head)).merges).toHaveLength(1);
      expect(
        (await run(base.replace('catalog:\n', 'catalog:\n  new: 1.0.0\n'))).merges,
      ).toHaveLength(1);
    });
    it('hands over an added onlyBuiltDependencies entry', async () => {
      await handedOver(
        base.replace('  - esbuild', '  - esbuild\n  - evil'),
        'pnpm-workspace.yaml: onlyBuiltDependencies',
      );
    });
    it('hands over minimumReleaseAgeExclude and a new top-level key', async () => {
      await handedOver(
        `${base}minimumReleaseAgeExclude:\n  - '@angular/core@22.3.0'\n`,
        'pnpm-workspace.yaml: minimumReleaseAgeExclude',
      );
      await handedOver(base.replace('1440', '0'), 'pnpm-workspace.yaml: minimumReleaseAge');
    });
    it('names the other part when a catalog changes too', async () => {
      await handedOver(
        base.replace('~3.2.0', '^3.3.0').replace("'apps/*'", "'x/*'"),
        'pnpm-workspace.yaml: packages',
      );
    });
    it.each([
      ['git+https', 'zod: git+https://example.com/zod.git'],
      ['file:', 'zod: file:../zod'],
      ['link:', 'zod: link:../zod'],
      ['a URL', 'zod: https://example.com/zod.tgz'],
      ['an npm alias', 'zod: npm:evil@1'],
    ])('hands over a catalog entry with %s', async (_name, line) => {
      await handedOver(base.replace('zod: ~3.2.0', line), 'pnpm-workspace.yaml: catalog.zod');
    });
    it('hands over a non-plain entry of a named catalog', async () => {
      await handedOver(
        base.replace('react: 18.3.1', 'react: git+https://x.test/r.git'),
        'pnpm-workspace.yaml: catalogs.legacy.react',
      );
    });
    it.each([
      ['an alias', `${base.replace('zod: ~3.2.0', 'zod: *x')}`],
      ['an anchor', base.replace('zod: ~3.2.0', 'zod: &a ~3.2.0')],
      ['a tag', base.replace('zod: ~3.2.0', 'zod: !!str 1')],
      ['a multi-line scalar', base.replace('zod: ~3.2.0', 'zod: |\n    1.0.0')],
      ['a flow mapping outside a catalog', `${base}settings: { a: 1 }\n`],
      ['a duplicate key', `${base}minimumReleaseAge: 1\n`],
      ['text that is not YAML', 'nope nope'],
      ['a tab', base.replace('  zod', '\tzod')],
    ])('hands over %s', async (_name, head) => {
      await handedOver(head, 'pnpm-workspace.yaml');
    });
    it('does not let a header-like line in a multi-line string pass', async () => {
      await handedOver(`${base}note: >\n  catalog:\n    a: 1\n`, 'pnpm-workspace.yaml');
    });
    it('hands over an added and a deleted file', async () => {
      await handedOver(base, 'pnpm-workspace.yaml', null);
      await handedOver(undefined, 'pnpm-workspace.yaml');
    });
  });

  it('sets a pull request aside that changes a protected path', async () => {
    const out = await loop({
      items: [{ id: 61, title: '[PBI] ci: workflow' }],
      files: ['src/a.ts', '.github/workflows/ci.yml', 'packages/x/package.json'],
    });
    expect(out.status).toBe(3);
    expect(out.sessions).toHaveLength(1);
    expect(out.merges).toEqual([]);
    expect(out.results[0]?.reason).toBe(
      'changes protected paths (.github/workflows/ci.yml, packages/x/package.json), merge it yourself',
    );
  });

  it('reads the changed files again after a failed read', async () => {
    const out = await loop({
      items: [{ id: 71, title: '[PBI] feat: flaky read' }],
      filesFailures: 1,
    });
    expect(out.status).toBe(0);
    expect(out.merges).toHaveLength(1);
  });

  it('hands the issue over after the reads kept failing', async () => {
    const out = await loop({
      items: [{ id: 72, title: '[PBI] feat: broken read' }],
      filesFailures: 9,
    });
    expect(out.merges).toEqual([]);
    expect(out.results[0]?.reason).toContain('could not read the changed files (HTTP 500)');
  });

  it('starts no session for an open pull request that changes a protected path', async () => {
    const out = await loop({
      items: [{ id: 73, title: '[PBI] feat: earlier pull' }],
      files: ['Cargo.toml'],
      earlierPull: true,
    });
    expect(out.sessions).toHaveLength(0);
    expect(out.merges).toEqual([]);
    expect(out.results[0]?.reason).toBe('changes protected paths (Cargo.toml), merge it yourself');
  });

  describe('conflict of a handed-over pull request', () => {
    const CONFLICT = { state: 'conflict', detail: 'conflicts with release/next' };
    const repairs = (out: Outcome) => out.sessions.length;

    it('runs one repair session for an earlier protected pull request, then hands it over', async () => {
      // the leaf flow: deliver-step-protected.test.ts
      const out = await loop(
        {
          items: [{ id: 91, title: '[PBI] feat: conflicting pull' }],
          files: ['Cargo.toml'],
          earlierPull: true,
          gates: [CONFLICT, READY],
        },
        { legacy: true },
      );
      expect(repairs(out)).toBe(1);
      expect(out.sessions[0]?.prompt).toContain('/deliver 91');
      expect(out.merges).toEqual([]);
      expect(out.results[0]?.reason).toBe(
        'conflict repaired, changes protected paths (Cargo.toml), merge it yourself',
      );
      expect(out.log).toContain('conflict repaired');
    });

    it('runs no session without a conflict', async () => {
      const out = await loop({
        items: [{ id: 92, title: '[PBI] feat: clean protected pull' }],
        files: ['Cargo.toml'],
        earlierPull: true,
        gates: [READY],
      });
      expect(repairs(out)).toBe(0);
      expect(out.results[0]?.reason).toBe(
        'changes protected paths (Cargo.toml), merge it yourself',
      );
    });

    it('hands it over with the failure reason when the repair leaves the conflict', async () => {
      const out = await loop({
        items: [{ id: 93, title: '[PBI] feat: stubborn conflict' }],
        files: ['Cargo.toml'],
        earlierPull: true,
        gates: [CONFLICT],
      });
      expect(repairs(out)).toBe(1);
      expect(out.merges).toEqual([]);
      expect(out.results[0]?.reason).toBe(
        'conflict not repaired: conflicts with release/next, changes protected paths (Cargo.toml), merge it yourself',
      );
    });

    it('runs no session for two open pull requests', async () => {
      const out = await loop({
        items: [{ id: 94, title: '[PBI] feat: two conflicting pulls' }],
        earlierPull: true,
        twoPulls: [94],
        gates: [CONFLICT],
      });
      expect(repairs(out)).toBe(0);
      expect(out.results[0]?.reason).toContain('more than one open pull request');
    });

    it('repairs a conflict that a pull request handed over after its session got by the end of the run', async () => {
      const out = await loop({
        items: [{ id: 95, title: '[PBI] feat: conflict at the end' }],
        files: ['Cargo.toml'],
        gates: [CONFLICT, READY],
      });
      expect(repairs(out)).toBe(2);
      expect(out.merges).toEqual([]);
      expect(out.results[0]?.reason).toBe(
        'conflict repaired, changes protected paths (Cargo.toml), merge it yourself',
      );
    });
  });

  it('reviews an open pull request without a protected path, with no implementer first', async () => {
    const out = await loop({
      items: [{ id: 74, title: '[PBI] feat: earlier clean pull' }],
      earlierPull: true,
    });
    expect(out.sessions).toHaveLength(0);
    expect(out.reviews).toHaveLength(1);
    expect(out.merges).toHaveLength(1);
  });

  it('starts no session and merges neither when an issue already has two open pull requests', async () => {
    const out = await loop({
      items: [{ id: 75, title: '[PBI] feat: two pulls' }],
      earlierPull: true,
      twoPulls: [75],
    });
    expect(out.sessions).toHaveLength(0);
    expect(out.merges).toEqual([]);
    expect(out.results[0]?.reason).toBe(
      'more than one open pull request (https://example.test/pull/175, https://example.test/pull/225), merge it yourself',
    );
  });

  it('merges neither pull request when the session left a second one open', async () => {
    const out = await loop({
      items: [{ id: 76, title: '[PBI] feat: second pull' }],
      twoPulls: [76],
    });
    expect(out.sessions).toHaveLength(1);
    expect(out.merges).toEqual([]);
    expect(out.results[0]?.reason).toContain('more than one open pull request');
  });

  it('keeps the reason of a blocked session next to the reason of the guard', async () => {
    const out = await loop(
      {
        items: [{ id: 75, title: '[PBI] feat: blocked' }],
        files: ['Cargo.toml'],
        blocked: 'Dependency review fails',
      },
      { legacy: true },
    );
    const reason =
      'changes protected paths (Cargo.toml) (session: blocked Dependency review fails)';
    expect(out.results[0]?.reason).toBe(`${reason}, merge it yourself`);
    expect(out.log).toContain('Dependency review fails');
  });

  it('names the PBIs that wait for a handed-over pull request', async () => {
    const out = await loop({
      items: [
        { id: 81, title: '[PBI] ci: workflow' },
        { id: 82, title: '[PBI] feat: after it', blockedBy: [81] },
        { id: 83, title: '[PBI] feat: also after it', blockedBy: [81] },
      ],
      files: ['.github/workflows/ci.yml'],
    });
    expect(out.status).toBe(3);
    expect(out.stdout).toMatch(
      /waiting for the handed-over pull request of #81 \(2\):\n {2}#82 blocked by #81\n {2}#83 blocked by #81/,
    );
    expect(out.stdout).toContain('waiting for a handed-over PR: merge it, then run /deliver again');
    expect(out.stdout).not.toMatch(/^blocked$/m);
    expect(out.final).toMatchObject({
      run: 'finished',
      status: 'waiting-for-handed-over',
      handedOver: [81],
      waitingFor: { '81': ['#82 blocked by #81', '#83 blocked by #81'] },
    });
  });

  describe('waiting for handed-over pull requests', () => {
    const HANDED = { files: ['.github/workflows/ci.yml'] };
    // the wait is wall clock (minutes x DELIVER_TICK_MS x 60 ms): wide enough for a slow runner
    const wait = ['--handover-minutes', '120'];
    const short = ['--handover-minutes', '5'];

    it('starts the blocked issue after a person merged the pull request', async () => {
      const out = await loop(
        {
          items: [
            { id: 181, title: '[PBI] ci: workflow' },
            { id: 182, title: '[PBI] feat: after it', blockedBy: [181] },
          ],
          ...HANDED,
          gates: [READY, READY, { state: 'pending', reported: true }, { state: 'merged' }, READY],
          filesLater: ['src/a.ts'],
        },
        { args: wait },
      );
      expect(out.status).toBe(0);
      expect(out.sessions.map((s) => s.id)).toEqual([181, 182]);
      expect(out.merges.map((m) => m.pull)).toEqual([282]);
      expect(out.results.map((r) => [r.issue, r.outcome])).toEqual([
        [181, 'aside'],
        [181, 'merged'],
        [182, 'merged'],
      ]);
      expect(out.stdout).toMatch(/merged \(2\):\n {2}#181 \S+\n {2}#182/);
      expect(out.stdout).toMatch(/set aside \(0\):/);
      expect(out.events.filter((e) => e.type === 'attention')).toHaveLength(2);
    });

    it('ends with exit 3 when the time is over', async () => {
      const out = await loop(
        {
          items: [{ id: 183, title: '[PBI] ci: workflow' }],
          ...HANDED,
          gates: [READY, { state: 'pending', reported: true }],
        },
        { args: short },
      );
      expect(out.status).toBe(3);
      expect(out.stdout).toContain('waiting for handed-over pull requests');
      expect(out.stdout).toContain(
        'waiting for a handed-over PR: merge it, then run /deliver again',
      );
      expect(out.final).toMatchObject({ status: 'waiting-for-handed-over', handedOver: [183] });
    });

    it('sets a closed pull request aside', async () => {
      const out = await loop(
        {
          items: [{ id: 184, title: '[PBI] ci: workflow' }],
          ...HANDED,
          gates: [READY, READY, { state: 'closed' }],
        },
        { args: wait },
      );
      expect(out.status).toBe(2);
      expect(out.stdout).toMatch(/set aside \(1\):\n {2}#184 closed by a person/);
    });

    it('ends the wait at once on a stop request', async () => {
      const out = await loop(
        {
          items: [{ id: 185, title: '[PBI] ci: workflow' }],
          ...HANDED,
          gates: [READY, { state: 'pending', reported: true }],
        },
        {
          args: ['--handover-minutes', '120'],
          whenStdout: (text, stop) => {
            if (text.includes('waiting for handed-over pull requests')) stop();
          },
        },
      );
      expect(out.status).toBe(130);
    });

    it('repairs a conflict that appears during the wait once, then waits on', async () => {
      const conflict = { state: 'conflict', detail: 'conflicts with main' };
      const out = await loop(
        {
          items: [{ id: 186, title: '[PBI] ci: workflow' }],
          ...HANDED,
          gates: [
            READY,
            READY,
            conflict,
            conflict,
            { state: 'pending', reported: true },
            { state: 'merged' },
          ],
        },
        { args: wait },
      );
      expect(out.status).toBe(0);
      expect(out.sessions.map((s) => s.id)).toEqual([186, 186]);
      expect(out.log).toContain('conflict repaired');
    });

    it('ends at once with exit 3 when the wait is turned off', async () => {
      const out = await loop({ items: [{ id: 187, title: '[PBI] ci: workflow' }], ...HANDED });
      expect(out.status).toBe(3);
      expect(out.stdout).not.toContain('waiting for handed-over pull requests');
    });
  });

  it('lists a hand-over by rule under needs you, a failure under set aside', async () => {
    const handed = await loop({
      items: [{ id: 62, title: '[PBI] ci: workflow' }],
      files: ['.github/workflows/ci.yml'],
    });
    expect(handed.status).toBe(3);
    expect(handed.stdout).toMatch(/set aside \(0\):/);
    expect(handed.stdout).toMatch(
      /needs you \(1\):\n {2}#62 changes protected paths \(\.github\/workflows\/ci\.yml\), \S+/,
    );
    expect(handed.stdout).toMatch(
      /merge the pull request .* start the loop again with the same arguments/,
    );
    expect(handed.events.find((e) => e.type === 'attention')).toMatchObject({
      reason: 'deliver.set-aside',
      needsYou: true,
    });
    expect(handed.events.at(-1)).toMatchObject({ outcome: 'failed', reason: 'deliver.incomplete' });
    const failed = await loop({ items: [{ id: 63, title: '[PBI] feat: fails' }], noPull: true });
    expect(failed.status).toBe(2);
    expect(failed.stdout).toMatch(/set aside \(1\):\n {2}#63 session /);
    expect(failed.stdout).toMatch(/needs you \(0\):/);
    expect(failed.stdout).not.toContain('next step: merge');
  });

  it('writes the risk level of the pull request into results.jsonl and the report', async () => {
    const out = await loop({
      items: [
        { id: 91, title: '[PBI] feat: medium' },
        { id: 92, title: '[PBI] feat: high' },
        { id: 93, title: '[PBI] feat: low' },
      ],
      risks: { 91: 'medium', 92: 'high' },
      projectConfig: { base: '{"deliver":{"mergeRisk":"high"}}' },
    });
    expect(out.status).toBe(0);
    expect(out.results.map((r) => r.risk)).toEqual(['medium', 'high', 'low']);
    expect(out.stdout).toMatch(/#91 \S+ \(risk medium\)/);
    expect(out.stdout).toMatch(/needs you \(1\):\n {2}#92 risk high/);
  });

  it('refuses a base branch without required checks unless the flag allows it', async () => {
    const scenario = { items: [{ id: 71, title: '[PBI] feat: unguarded' }], required: [] };
    const refused = await loop(scenario);
    expect(refused.status).toBe(3);
    expect(refused.stderr).toContain('main requires no checks in fake/repo');
    expect(refused.sessions).toEqual([]);
    const allowed = await loop(scenario, { args: ['--allow-no-required-checks'] });
    expect(allowed.status).toBe(0);
    expect(allowed.merges).toHaveLength(1);
  });

  it('tolerates a failing tracker call during the check wait', async () => {
    const out = await loop({
      items: [{ id: 81, title: '[PBI] feat: flaky' }],
      gates: ['throw', READY],
    });
    expect(out.status).toBe(0);
    expect(out.sessions).toHaveLength(1);
    expect(out.merges).toHaveLength(1);
  });

  it('names the run to the session, so the pull request body can carry it', async () => {
    const out = await loop({ items: [{ id: 103, title: '[PBI] feat: run' }] });
    expect(out.sessions[0]?.run).toMatch(/^\d{8}T\d{6}-\d+$/);
  });

  it('ends a session that printed its final result and stays alive, and goes on to the merge', async () => {
    const out = await loop(
      { items: [{ id: 717, title: '[PBI] feat: lingers' }], lingers: true },
      // the old flow says in the log that it ended the session
      { env: { DELIVER_RESULT_GRACE_MS: '300' }, legacy: true },
    );
    expect(out.stdout).toContain('ended by the loop');
    expect(out.stdout).toMatch(/#717.*merged/s);
  }, 20_000);

  it('keeps the wakeup tools away from the claude session', () => {
    const argv = HARNESSES.claude.command({ prompt: '/deliver 1' });
    expect(argv.slice(argv.indexOf('--disallowedTools'))).toEqual(
      expect.arrayContaining(['ScheduleWakeup', 'CronCreate']),
    );
  });

  it('builds the copilot command with plain output and no questions', () => {
    const argv = HARNESSES.copilot.command({ prompt: '/deliver 1' });
    expect(argv.slice(0, 3)).toEqual(['copilot', '-p', '/deliver 1']);
    expect(argv).toEqual(expect.arrayContaining(['--no-ask-user', '--no-color']));
    expect(HARNESSES.copilot.claudeStream).toBe(false);
  });

  it('sets an issue aside when the session ends without a pull request', async () => {
    const out = await loop({ items: [{ id: 91, title: '[PBI] feat: nothing' }], noPull: true });
    expect(out.status).toBe(2);
    expect(out.results[0]?.reason).toBe('session ended without a pull request');
  });

  it('retries a harness failure with a fresh session and merges', async () => {
    const out = await loop({
      items: [{ id: 92, title: '[PBI] feat: flaky' }],
      plan: [{ exit: 1, noPull: true, silent: true }],
    });
    expect(out.status).toBe(0);
    expect(out.sessions).toHaveLength(2);
    expect(out.merges).toHaveLength(1);
    expect(out.log).toMatch(/harness failed \(exit 1, 1 in a row\): waits 5 min/);
  });

  it('ends the run failed with exit 5 at the fourth harness failure in a row, after waits of 5, 15 and 60 min', async () => {
    const fail = { exit: 7, noPull: true };
    const out = await loop(
      {
        items: [
          { id: 93, title: '[PBI] feat: a' },
          { id: 94, title: '[PBI] feat: b' },
        ],
        plan: [fail, { exit: 0 }, fail, fail, fail, fail],
      },
      // the count of failures across a success, as the old flow orders its sessions
      { env: { DELIVER_TICK_MS: '0.01' }, legacy: true },
    );
    expect(out.status).toBe(5);
    expect(out.sessions).toHaveLength(6);
    // the success resets the count; then every declared wait is used once and the fourth failure waits no more
    expect(
      [...out.stdout.matchAll(/(\d+) in a row\): waits (\d+) min/g)].map((m) => [m[1], m[2]]),
    ).toEqual([
      ['1', '5'],
      ['1', '5'],
      ['2', '15'],
      ['3', '60'],
    ]);
    expect(out.log.trim().split('\n').at(-1)).toMatch(
      /failed: the harness failed 4 times in a row, last exit code 7/,
    );
    expect(out.events.at(-1)).toMatchObject({ outcome: 'failed', reason: 'deliver.harness' });
    expect(out.final).toMatchObject({ status: 'failed' });
  });

  it('gives a session timeout one more session and sets the PBI aside at the second', async () => {
    const env = { DELIVER_SESSION_MS: '250' };
    const once = await loop(
      { items: [{ id: 95, title: '[PBI] feat: slow' }], plan: [{ hangs: true }] },
      { env },
    );
    expect(once.status).toBe(0);
    expect(once.sessions).toHaveLength(2);
    const twice = await loop(
      { items: [{ id: 96, title: '[PBI] feat: slower' }], hangs: true },
      { env },
    );
    expect(twice.status).toBe(2);
    expect(twice.sessions).toHaveLength(2);
    expect(twice.results[0]).toMatchObject({ outcome: 'aside', reason: 'session timeout' });
  }, 20_000);

  it('counts an issue that was set aside in the progress bar of the next one', async () => {
    const out = await loop({
      items: [
        { id: 92, title: '[PBI] feat: first' },
        { id: 93, title: '[PBI] feat: second' },
      ],
      noPull: true,
    });
    expect(out.stdout).toMatch(/#92 start: .*\n.* \[█+░+\] 1 of 2\n/);
    expect(out.stdout).toMatch(/#93 start: .*\n.* \[█{20}\] 2 of 2\n/);
  });

  it('starts no session for an issue whose pull request is already merged', async () => {
    const out = await loop({
      items: [{ id: 92, title: '[PBI] feat: delivered' }],
      mergedBefore: [92],
    });
    expect(out.status).toBe(0);
    expect(out.sessions).toHaveLength(0);
    expect(out.log).toMatch(/#92 merged: /);
    expect(out.results[0]?.outcome).toBe('merged');
  });

  it('counts a pull request merged during the session as merged, not set aside', async () => {
    const out = await loop(
      {
        items: [{ id: 93, title: '[PBI] feat: by hand' }],
        noPull: true,
        mergedDuring: [93],
      },
      { legacy: true },
    );
    expect(out.status).toBe(0);
    expect(out.sessions).toHaveLength(1);
    expect(out.results[0]).toMatchObject({ issue: 93, outcome: 'merged' });
    expect(out.merges).toHaveLength(0);
  });

  it('gives the session the session token as GH_TOKEN and not the variable itself', async () => {
    const withToken = await loop(
      { items: [{ id: 101, title: '[PBI] feat: token' }] },
      { env: { DELIVER_SESSION_TOKEN: 'session-token-value' } },
    );
    expect(withToken.sessions[0]).toMatchObject({
      ghToken: 'session-token-value',
      hasSessionTokenVariable: false,
    });
    expect(withToken.log).not.toContain('session-token-value');
    const without = await loop({ items: [{ id: 102, title: '[PBI] feat: login' }] });
    expect(without.sessions[0]).toMatchObject({
      ghToken: 'login-token',
      hasSessionTokenVariable: false,
    });
    // stdout, not the log: every case of this file appends to the one log of the fixture repository
    expect(without.stdout).toContain('the session uses your own login');
    expect(withToken.stdout).not.toContain('the session uses your own login');
  });

  describe('GitHub App session token', () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    let server: Server;
    let apiUrl = '';
    let requests: { method: string; url: string; body: unknown; jwtValid: boolean }[] = [];
    let minted = 0;
    let lifetimeMs = 3_600_000;

    beforeAll(async () => {
      server = createServer((req, res) => {
        let raw = '';
        req.on('data', (chunk) => {
          raw += chunk;
        });
        req.on('end', () => {
          const [head, claims, signature] = (req.headers.authorization ?? '').slice(7).split('.');
          const jwtValid =
            createVerify('RSA-SHA256')
              .update(`${head}.${claims}`)
              .verify(publicKey, Buffer.from(signature ?? '', 'base64url')) &&
            JSON.parse(Buffer.from(claims, 'base64url').toString()).iss === '4242';
          requests.push({
            method: req.method ?? '',
            url: req.url ?? '',
            body: raw ? JSON.parse(raw) : undefined,
            jwtValid,
          });
          res.setHeader('Content-Type', 'application/json');
          if (req.method === 'GET') res.end(JSON.stringify({ id: 77 }));
          else {
            minted += 1;
            res.end(
              JSON.stringify({
                token: `app-token-${minted}`,
                expires_at: new Date(Date.now() + lifetimeMs).toISOString(),
              }),
            );
          }
        });
      });
      await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
      apiUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    });
    afterAll(() => {
      server.close();
    });
    beforeEach(() => {
      requests = [];
      minted = 0;
      lifetimeMs = 3_600_000;
    });

    const keyFile = () => {
      const file = path.join(root, 'app-key.pem');
      writeFileSync(file, privateKey);
      return file;
    };

    it('mints a repository-limited token without workflow or administration permission and hands it to the session', async () => {
      const out = await loop(
        { items: [{ id: 201, title: '[PBI] feat: app' }] },
        {
          env: {
            DELIVER_APP_ID: '4242',
            DELIVER_APP_KEY_FILE: keyFile(),
            DELIVER_APP_API_URL: apiUrl,
          },
        },
      );
      expect(out.status).toBe(0);
      expect(out.sessions[0]).toMatchObject({
        ghToken: 'app-token-1',
        hasSessionTokenVariable: false,
      });
      // one token for the implementer and one for the review: 90 session minutes outlast a token
      expect(requests.slice(0, 2).map((r) => `${r.method} ${r.url}`)).toEqual([
        expect.stringMatching(/^GET \/repos\/.+\/installation$/),
        'POST /app/installations/77/access_tokens',
      ]);
      expect(requests.every((r) => r.jwtValid)).toBe(true);
      const body = requests[1]?.body as { repositories: string[]; permissions: object };
      expect(body.permissions).toEqual(APP_PERMISSIONS);
      expect(Object.keys(body.permissions)).not.toContain('workflows');
      expect(Object.keys(body.permissions)).not.toContain('administration');
      expect(body.repositories).toHaveLength(1);
      // the merge is the tracker's call in the loop process, which has no token of its own
      expect(out.merges).toHaveLength(1);
      expect(out.stdout).not.toContain('the session uses your own login');
    });

    it('reads the key from a command and never writes the key or the token to the log, events or run folder', async () => {
      const command = `node -e "process.stdout.write(require('fs').readFileSync(process.argv[1],'utf8'))" "${keyFile()}"`;
      const out = await loop(
        { items: [{ id: 211, title: '[PBI] feat: key command' }] },
        {
          env: {
            DELIVER_APP_ID: '4242',
            DELIVER_APP_KEY_COMMAND: command,
            DELIVER_APP_API_URL: apiUrl,
          },
        },
      );
      expect(out.status).toBe(0);
      const body = privateKey.split('\n')[1] ?? '';
      expect(body.length).toBeGreaterThan(20);
      const results = /results: (\S+)/.exec(out.stdout)?.[1] ?? '';
      const runDir = path.dirname(results);
      const text = [
        out.log,
        out.stdout,
        out.stderr,
        JSON.stringify(out.events),
        ...readdirSync(runDir).map((name) => readFileSync(path.join(runDir, name), 'utf8')),
      ].join('\n');
      expect(text).not.toContain(body);
      expect(text).not.toContain('PRIVATE KEY');
      expect(text).not.toContain('app-token-');
    });

    it('sets the issue aside, without using the login, when the token cannot be minted', async () => {
      const out = await loop(
        { items: [{ id: 221, title: '[PBI] feat: bad key' }] },
        {
          env: {
            DELIVER_APP_ID: '4242',
            DELIVER_APP_KEY_FILE: path.join(root, 'missing.pem'),
            DELIVER_APP_API_URL: apiUrl,
          },
        },
      );
      expect(out.sessions).toHaveLength(0);
      expect(out.status).toBe(2);
      expect(out.stdout).toMatch(/#221 set aside: .*cannot sign with the app key file/);
    });

    it('refuses half-set app settings', async () => {
      const out = await loop(
        { items: [{ id: 231, title: '[PBI] feat: half' }] },
        { env: { DELIVER_APP_KEY_FILE: keyFile() } },
      );
      expect(out.status).toBe(64);
      expect(out.stderr).toContain('DELIVER_APP_ID is missing');
    });

    it('prefers the app over DELIVER_SESSION_TOKEN and reports the source in --dry-run', async () => {
      const out = await loop(
        { items: [{ id: 241, title: '[PBI] feat: dry' }] },
        {
          args: ['--dry-run'],
          env: {
            DELIVER_APP_ID: '4242',
            DELIVER_APP_KEY_FILE: keyFile(),
            DELIVER_SESSION_TOKEN: 'ignored',
          },
        },
      );
      expect(out.stdout).toContain('session token: GitHub App');
      expect(requests).toHaveLength(0);
    });

    it('makes one token source per repository, on first use, and keeps their tokens apart', async () => {
      const settings = appSettings({ DELIVER_APP_ID: '4242', DELIVER_APP_KEY_FILE: keyFile() });
      const asked: string[] = [];
      const sources = tokenSources(settings!, 0, async (_, repo) => {
        asked.push(repo);
        if (repo === 'o/none') throw new Error('not installed');
        return { token: `token of ${repo}`, expiresAt: Date.now() + 60_000 };
      });
      expect(asked).toEqual([]);
      expect((await sources('o/a').current()).token).toBe('token of o/a');
      expect((await sources('o/b').current()).token).toBe('token of o/b');
      await expect(sources('o/none').current()).rejects.toThrow('not installed');
      // GitHub reads names without case: the same source, no new token
      expect(await sources('O/A').current()).toEqual({ token: 'token of o/a', renewed: false });
      expect(asked).toEqual(['o/a', 'o/b', 'o/none']);
    });

    it('renews a token when less than the session timeout is left, not before', async () => {
      const settings = appSettings({
        DELIVER_APP_ID: '4242',
        DELIVER_APP_KEY_FILE: keyFile(),
      });
      expect(settings).toBeDefined();
      let n = 0;
      const source = tokenSource(settings!, 'o/r', 90 * 60_000, async () => ({
        token: `t${++n}`,
        expiresAt: Date.now() + 120 * 60_000,
      }));
      const now = Date.now();
      expect(await source.current(now)).toEqual({ token: 't1', renewed: true });
      expect(await source.current(now + 10 * 60_000)).toEqual({ token: 't1', renewed: false });
      expect(await source.current(now + 40 * 60_000)).toEqual({ token: 't2', renewed: true });
    });
  });

  it('prints the order and starts nothing with --dry-run', async () => {
    const out = await loop(
      {
        items: [
          { id: 111, title: '[PBI] feat: a' },
          { id: 112, title: '[PBI] feat: b', blockedBy: [111] },
        ],
      },
      { args: ['--dry-run'] },
    );
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('#111 ready: [PBI] feat: a');
    expect(out.stdout).toContain('#112 blocked by #111: [PBI] feat: b');
    expect(out.stdout).toContain('required checks: ci');
    expect(out.sessions).toEqual([]);
  });

  it.each([
    ['no selection', []],
    ['--milestone with --issues', ['--milestone', 'M001']],
    ['--feature with --issues', ['--feature', '7']],
    ['--max that is no number', ['--max', 'abc']],
    ['an unknown harness', ['--harness', 'nope']],
  ])('ends with a usage error for %s', (_name, args) => {
    const base = args.length === 0 ? [] : ['--issues', '1'];
    let status = 0;
    try {
      execFileSync('node', [loopScript, ...base, ...args], { cwd: repo, stdio: 'pipe' });
    } catch (error) {
      status = (error as { status: number }).status;
    }
    expect(status).toBe(64);
  });
  it.each([
    ['--milestone with --feature', ['--milestone', 'M001', '--feature', '7']],
    ['--feature that is no number', ['--feature', 'seven']],
  ])('ends with a usage error for %s', (_name, args) => {
    let status = 0;
    try {
      execFileSync('node', [loopScript, ...args], { cwd: repo, stdio: 'pipe' });
    } catch (error) {
      status = (error as { status: number }).status;
    }
    expect(status).toBe(64);
  });

  describe('--feature', () => {
    it('delivers its items into release/next and opens no release pull request', async () => {
      const out = await loop(
        { items: [{ id: 55, title: '[PBI] feat: below', feature: 7 }] },
        { feature: 7 },
      );
      expect(out.status).toBe(0);
      expect(out.selection).toEqual({ feature: '7' });
      expect(out.sessions[0]?.prompt).toMatch(/^\/deliver 55 --base release\/next /);
      expect(out.merges).toHaveLength(1);
      expect(out.releasePulls).toBe(0);
      expect(out.retros).toEqual([]);
      expect(out.events.some((e) => e.type === 'deliver.milestone.done')).toBe(false);
    });

    it('prints the Feature of each item with --dry-run', async () => {
      const items = [
        { id: 56, title: '[PBI] feat: below', feature: 7 },
        { id: 57, title: '[PBI] feat: direct' },
      ];
      const out = await loop({ items }, { milestone: true, args: ['--dry-run'] });
      expect(out.stdout).toContain('#56 ready (Feature #7): [PBI] feat: below');
      expect(out.stdout).toContain('#57 ready (milestone): [PBI] feat: direct');
    });
  });

  describe('end of a milestone', () => {
    it('opens the release pull request once everything is merged and reports an open release-test as needs you', async () => {
      const out = await loop(
        { items: [{ id: 31, title: '[PBI] feat: last' }], releaseTests: [39] },
        { milestone: true },
      );
      expect(out.status).toBe(0);
      expect(out.merges).toHaveLength(1);
      expect(out.releasePulls).toBe(1);
      expect(out.stdout).toContain('release pull request: https://example.test/pull/900');
      expect(out.stdout).toMatch(/needs you \(1\):\n {2}#39 /);
      // a milestone is delivered into release/next
      expect(out.sessions[0]?.prompt).toMatch(/^\/deliver 31 --base release\/next /);
      expect(out.sessions.map((s) => s.prompt).join('\n')).not.toContain('/deliver 39');
      expect(out.events.find((e) => e.type === 'attention')).toMatchObject({
        reason: 'deliver.release-test',
        needsYou: true,
      });
      profile.expectRun(out.events as ProfileEvent[]);
      // the release pull request is never merged
      expect(out.merges.map((m) => m.pull)).not.toContain(900);
    });

    it('reports an open pull request into release/next that is not of the milestone as needs you', async () => {
      const foreign = {
        id: 77,
        title: 'feat: other',
        url: 'https://example.test/pull/77',
        branch: 'feat/88-other',
      };
      const out = await loop(
        { items: [{ id: 31, title: '[PBI] feat: last' }], foreignPulls: [foreign] },
        { milestone: true },
      );
      expect(out.status).toBe(0);
      expect(out.releasePulls).toBe(1);
      expect(out.stdout).toMatch(
        /needs you \(1\):\n {2}https:\/\/example\.test\/pull\/77 is open into release\/next and not in .+: merge, close or retarget it first\n/,
      );
      // the loop never touches a pull request of another item
      expect(out.merges.map((m) => m.pull)).not.toContain(77);
    });

    it('reports no foreign pull request when none is open into release/next', async () => {
      const out = await loop(
        { items: [{ id: 31, title: '[PBI] feat: last' }] },
        { milestone: true },
      );
      expect(out.releasePulls).toBe(1);
      expect(out.stdout).toContain('needs you (0):');
      expect(out.stdout).not.toContain('is open into release/next');
    });

    it('opens no release pull request for a milestone without open issues and without commits', async () => {
      const out = await loop({ items: [], releaseCommits: 0 }, { milestone: true });
      expect(out.status).toBe(0);
      expect(out.releasePulls).toBe(0);
      expect(out.stdout).toContain('nothing to deliver');
      expect(out.stdout).not.toContain('release pull request failed');
      expect(out.events.find((e) => e.type === 'run.finished')).toMatchObject({
        outcome: 'succeeded',
      });
    });

    it('does none of this with an issue set aside or waiting', async () => {
      const aside = await loop(
        { items: [{ id: 41, title: '[PBI] feat: fails' }], noPull: true, releaseTests: [49] },
        { milestone: true },
      );
      expect(aside.releasePulls).toBe(0);
      expect(aside.stdout).not.toContain('needs you (1)');
      expect(
        aside.events.some((e) => e.type === 'attention' && e.reason === 'deliver.release-test'),
      ).toBe(false);
      const waiting = await loop(
        { items: [{ id: 43, title: '[PBI] feat: blocked', blockedBy: [42] }], releaseTests: [49] },
        { milestone: true },
      );
      expect(waiting.releasePulls).toBe(0);
    });

    it('takes an explicit base before release/next', async () => {
      const out = await loop(
        { items: [{ id: 45, title: '[PBI] feat: one' }] },
        { milestone: true, args: ['--base', 'main', '--dry-run'] },
      );
      expect(out.stdout).toContain('tracker: fake, base: main');
    });

    it('does not open it with --issues', async () => {
      const out = await loop({ items: [{ id: 51, title: '[PBI] feat: one' }] });
      expect(out.releasePulls).toBe(0);
    });
  });

  describe('missing base branch', () => {
    const originRef = () =>
      execFileSync('git', ['ls-remote', '--heads', path.join(root, 'origin.git'), 'release/next'], {
        encoding: 'utf8',
      }).trim();
    afterEach(() => {
      if (!originRef()) git(repo, 'push', '--quiet', 'origin', 'main:release/next');
    });

    it('cuts release/next from the default branch', async () => {
      git(repo, 'push', '--quiet', 'origin', ':release/next');
      expect(originRef()).toBe('');
      const out = await loop(
        { items: [{ id: 61, title: '[PBI] feat: one' }] },
        { milestone: true },
      );
      expect(out.status).toBe(0);
      expect(out.stdout).toContain('release/next was missing on origin: cut from main');
      expect(out.log).toContain('release/next was missing on origin: cut from main');
      expect(originRef()).not.toBe('');
      expect(out.merges).toHaveLength(1);
    });

    it('stays an error for another base', async () => {
      const out = await loop(
        { items: [{ id: 62, title: '[PBI] feat: one' }] },
        { args: ['--base', 'release/other'] },
      );
      expect(out.status).toBe(3);
      expect(out.stderr).toContain('release/other is missing on origin');
    });
  });
});

describe('mergedPullSince of the GitHub tracker', () => {
  const pr = (
    number: number,
    ref: string,
    merged_at: string | null,
    full_name = 'o/r',
    body = 'Closes #7',
  ) => ({
    number,
    title: 't',
    html_url: `u${number}`,
    head: { ref, repo: { full_name } },
    merged_at,
    body,
  });
  const since = '2026-11-10T00:00:00Z';

  it('finds the pull request merged after the issue was opened', () => {
    const found = mergedPullSince([pr(5, 'feat/7-x', '2026-11-16T11:00:00Z')], 'o/r', 7, since);
    expect(found?.number).toBe(5);
  });

  it('ignores an old merged pull request of a reopened issue', () => {
    expect(
      mergedPullSince([pr(5, 'feat/7-x', '2026-11-01T11:00:00Z')], 'o/r', 7, since),
    ).toBeUndefined();
  });

  it('ignores closed unmerged, other issues, other numbers with the same prefix and forks', () => {
    const records = [
      pr(1, 'feat/7-x', null),
      pr(2, 'feat/8-x', '2026-11-16T11:00:00Z'),
      pr(3, 'feat/70-x', '2026-11-16T11:00:00Z'),
      pr(4, 'feat/7-x', '2026-11-16T11:00:00Z', 'fork/r'),
    ];
    expect(mergedPullSince(records, 'o/r', 7, since)).toBeUndefined();
  });
});

describe('a merged pull request that does not close the issue', () => {
  const rec = (body: string | null) => ({
    number: 43,
    title: 'docs: adr (#7)',
    html_url: 'u43',
    head: { ref: 'docs/7-adr', repo: { full_name: 'o/r' } },
    merged_at: '2026-11-16T11:00:00Z',
    body,
  });
  const since = '2026-11-10T00:00:00Z';

  it('is no delivery of the issue', () => {
    expect(mergedPullSince([rec('ADR for #7')], 'o/r', 7, since)).toBeUndefined();
    expect(mergedPullSince([rec(null)], 'o/r', 7, since)).toBeUndefined();
  });

  it('is a delivery with a closing keyword or a closing reference', () => {
    expect(mergedPullSince([rec('Closes #7')], 'o/r', 7, since)?.number).toBe(43);
    expect(mergedPullSince([rec('no keyword')], 'o/r', 7, since, () => true)?.number).toBe(43);
  });

  it('reads closing keywords exactly', () => {
    expect(closesIssue('fixes #7.', 7)).toBe(true);
    expect(closesIssue('Resolved: #7', 7)).toBe(true);
    expect(closesIssue('Closes #70', 7)).toBe(false);
    expect(closesIssue('see #7', 7)).toBe(false);
  });
});

describe('openPullsOf of the GitHub tracker', () => {
  const pr = (number: number, ref: string, full_name = 'o/r') => ({
    number,
    title: 't',
    html_url: `u${number}`,
    head: { ref, repo: { full_name } },
  });

  it('returns both open pull requests of one issue with different slugs, the oldest first', () => {
    const records = [
      pr(139, 'chore/137-release-test-tauri-dev-setup'),
      pr(138, 'chore/137-release-test-tauri-dev'),
    ];
    expect(openPullsOf(records, 'o/r', 137).map((p) => p.number)).toEqual([138, 139]);
  });

  it('ignores other issues, other numbers with the same prefix and forks', () => {
    const records = [pr(1, 'feat/8-x'), pr(2, 'feat/70-x'), pr(3, 'feat/7-x', 'fork/r')];
    expect(openPullsOf(records, 'o/r', 7)).toEqual([]);
  });
});

describe('checkVerdict of the GitHub tracker', () => {
  const pass = (name: string) => ({ name, bucket: 'pass' });
  it.each([
    ['every required check passed', ['ci', 'pr'], [pass('ci'), pass('pr')], 'green'],
    ['a required check has not reported', ['ci', 'pr'], [pass('pr')], 'pending'],
    ['a required check still runs', ['ci'], [{ name: 'ci', bucket: 'pending' }], 'pending'],
    ['no check has reported', ['ci'], [], 'pending'],
    ['a required check was skipped', ['ci'], [{ name: 'ci', bucket: 'skipping' }], 'green'],
    [
      'a check that is not required failed',
      ['ci'],
      [pass('ci'), { name: 'codeql', bucket: 'fail' }],
      'green',
    ],
    [
      'a check that is not required still runs',
      ['ci'],
      [pass('ci'), { name: 'codeql', bucket: 'pending' }],
      'green',
    ],
    ['a required check was cancelled', ['ci'], [{ name: 'ci', bucket: 'cancel' }], 'pending'],
    [
      'without required checks every reported check counts',
      [],
      [pass('a'), { name: 'b', bucket: 'pending' }],
      'pending',
    ],
    ['without required checks all passed', [], [pass('a'), pass('b')], 'green'],
  ])('%s', (_name, required, checks, state) => {
    expect(checkVerdict(required, checks).state).toBe(state);
  });

  it('names each failed required check once', () => {
    const fail = { name: 'ci', bucket: 'fail' };
    expect(checkVerdict(['ci', 'pr'], [fail, fail, pass('pr')])).toEqual({
      state: 'red',
      detail: 'ci',
    });
    expect(checkVerdict([], [{ name: 'lint', bucket: 'fail' }])).toEqual({
      state: 'red',
      detail: 'lint',
    });
  });
});

describe('starting the harness on Windows', () => {
  const dirs = 'C:\\Tools;C:\\npm';
  const has =
    (...files: string[]) =>
    (file: string) =>
      files.includes(file);

  it('finds the .cmd shim through PATHEXT', () => {
    expect(resolveWindows('claude', dirs, '.COM;.EXE;.CMD', has('C:\\npm\\claude.CMD'))).toBe(
      'C:\\npm\\claude.CMD',
    );
    expect(resolveWindows('claude', dirs, '.EXE', has())).toBeUndefined();
  });

  it('runs a shim through cmd.exe with every argument quoted', () => {
    const env = { PATH: dirs, PATHEXT: '.EXE;.CMD', ComSpec: 'C:\\Windows\\cmd.exe' };
    expect(cmdLine(['C:\\npm\\claude.CMD', '-p', 'a "b" & c'])).toBe(
      '""C:\\npm\\claude.CMD" "-p" "a ""b"" & c""',
    );
    expect(() => cmdLine(['x', '%PATH%'])).toThrow(/not usable/);
    // the shim is not on this machine: the plain name is passed on, no cmd.exe
    expect(launchCommand(['claude', '-p'], 'win32', env)).toEqual({
      file: 'claude',
      args: ['-p'],
      verbatim: false,
    });
    expect(launchCommand(['claude', '-p'], 'linux', env).file).toBe('claude');
  });

  it('writes the issue file path with forward slashes, quoted when it holds a space', () => {
    expect(promptPath('C:\\work\\run\\11.issue.md')).toBe('C:/work/run/11.issue.md');
    expect(promptPath('C:\\Users\\Jane Doe\\11.issue.md')).toBe('"C:/Users/Jane Doe/11.issue.md"');
  });
});

describe('deliver SKILL.md branch update rule', () => {
  const text = readFileSync(path.join(skill, 'SKILL.md'), 'utf8');
  it('tells the session to merge the base, never rebase or force-push', () => {
    expect(text).toContain('git merge origin/<base>');
    expect(text).toMatch(/Never rebase and never force-push/);
  });
  it('regenerates a conflicting lockfile instead of merging it by hand', () => {
    expect(text).toContain('git checkout --theirs <lockfile>');
    for (const cmd of [
      '`pnpm-lock.yaml`: `pnpm install`',
      '`package-lock.json`: `npm install`',
      '`Cargo.lock`: `cargo update --workspace`',
      '`uv.lock`: `uv lock`',
      '`go.sum`: `go mod tidy`',
    ])
      expect(text).toContain(cmd);
    expect(text).toMatch(/any other lockfile: the command of the project's `AGENTS\.md`/);
    expect(text).toMatch(/verify commands as after any change/);
  });
});

describe('deliver loop reference (#1217)', () => {
  const read = (file: string) =>
    readFileSync(path.join(skill, file), 'utf8').replaceAll('\r\n', '\n');
  const text = read('SKILL.md');
  const loop = read('references/loop.md');
  const section = text.slice(text.indexOf('\n## Loop\n') + 1);

  it('keeps SKILL.md small, with a short Loop section that points to the reference', () => {
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(7000);
    expect(section.length).toBeLessThanOrEqual(600);
    expect(section).toContain('node <skill-dir>/scripts/deliver-loop.mts --milestone M<nnn>');
    expect(section).toContain('](references/loop.md)');
    expect(section).toMatch(/Before you start or change the loop, read/);
  });

  it('holds every part of the moved Loop section', () => {
    for (const phrase of [
      '--feature 40',
      '--dry-run',
      '--objective',
      'Objective report',
      'Review: after every implementer session',
      'Issue comments:',
      'Stage labels:',
      'Settings, all optional',
      'protectedPaths',
      'pnpm-workspace.yaml',
      'Directory.Packages.props',
      'Models:',
      'resolve-model.mts',
      'Risk:',
      'DELIVER_MIN_*',
      'Blockers:',
      'required checks',
      'DELIVER_APP_ID',
      'loop.log',
      'results.jsonl',
      'Event contract',
      '`deliver.triage.started`',
      'ci.publish.ok',
      'OSC 7501',
      'taskkill /T',
      'stop file',
      'rate limit',
      '[Bug] fix: <base> is red',
      'Retro: with `--milestone`',
      'release pull request',
      '--harness copilot',
      'harness failure',
      'handoverMinutes',
      'waiting for a handed-over PR',
    ])
      expect(loop).toContain(phrase);
  });
});
