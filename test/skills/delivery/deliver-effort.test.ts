// deliver: the effort of implementer and fix sessions follows their tier, `models.effort` (#1220).
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { HARNESSES } from '../../../skills/delivery/deliver/scripts/harness.mts';
import {
  type ConfigLayer,
  resolveModel,
} from '../../../skills/delivery/deliver/scripts/resolve-model.mts';
import { sessionModels } from '../../../skills/delivery/deliver/scripts/session-models.mts';
import { type Scenario, fixture, lines, loop, repo } from './deliver/run-loop';

fixture();

const layer = (source: ConfigLayer['source'], effort: unknown): ConfigLayer => ({
  source,
  file: `${source}.json`,
  config: { models: { effort } },
});
const effortOf = (tier: string, layers: ConfigLayer[] = [], harness = 'claude') =>
  resolveModel({ role: 'implement', tier, harness, layers }).effort;

describe('models.effort', () => {
  it('is low for fast only, without config', () => {
    expect(['fast', 'standard', 'strong'].map((tier) => effortOf(tier))).toEqual([
      'low',
      undefined,
      undefined,
    ]);
    expect(resolveModel({ role: 'implement', tier: 'standard' })).not.toHaveProperty('effort');
  });

  it('lets the repository override the user per value', () => {
    const layers = [
      layer('user', { standard: 'high', strong: 'max' }),
      layer('repository', { standard: 'medium' }),
    ];
    expect(['fast', 'standard', 'strong'].map((tier) => effortOf(tier, layers))).toEqual([
      'low',
      'medium',
      'max',
    ]);
  });

  it('is the effort of the implementer only', () => {
    const layers = [layer('repository', { standard: 'medium', strong: 'high' })];
    for (const role of ['review', 'retro', 'triage', 'planner'])
      expect(resolveModel({ role, layers })).not.toHaveProperty('effort');
  });

  it('refuses a value the harness does not know, naming the key', () => {
    const none = [layer('repository', { fast: 'none' })];
    // also when the call asks for another tier
    expect(() => effortOf('standard', none)).toThrow(
      /repository\.json: models\.effort\.fast is one of low, .* for harness claude: "none"/,
    );
    expect(effortOf('fast', none, 'copilot')).toBe('none');
    // a role without an effort never judges a value by its harness, a value no harness knows is refused
    expect(() => resolveModel({ role: 'review', layers: none })).not.toThrow();
    expect(() => resolveModel({ role: 'review', layers: [layer('user', { fast: 3 })] })).toThrow(
      'models.effort.fast',
    );
  });

  it('warns about an unknown tier', () => {
    const { warnings } = resolveModel({
      role: 'implement',
      layers: [layer('user', { huge: 'low' })],
    });
    expect(warnings).toEqual([expect.stringContaining('models.effort.huge ignored')]);
  });

  it('goes to the command of the harness by the tier of the issue, also with --model', () => {
    const models = sessionModels({
      layers: [],
      harness: 'copilot',
      reviewHarness: 'claude',
      model: 'mine',
    });
    const command = HARNESSES.copilot!.command({
      prompt: 'p',
      ...models.implement('Tier: fast'),
    });
    expect(command.join(' ')).toContain('--reasoning-effort low');
    expect(models.review('Tier: fast')).not.toHaveProperty('effort');
  });
});

describe('deliver loop: effort (fake harness)', () => {
  const item = (id: number, tier: string) => ({
    id,
    title: `[PBI] feat: effort ${id}`,
    body: `Tier: ${tier} — because`,
  });

  /** One run of the loop with `config` as the project config. */
  const run = async (
    scenario: Scenario,
    config: object,
    options: Parameters<typeof loop>[1] = {},
  ) => {
    const dir = path.join(repo, '.agents');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'config.json'), JSON.stringify(config));
    try {
      return await loop(scenario, options);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  // the harness command itself runs: a `claude` on PATH records its arguments (a shell script, so not on Windows)
  it.skipIf(process.platform === 'win32')(
    'starts claude with --effort low for a fast issue and without one for a standard one',
    async () => {
      const bin = path.join(repo, '..', 'effort-bin');
      mkdirSync(bin, { recursive: true });
      const argvFile = path.join(bin, 'argv.jsonl');
      const fake = pathToFileURL(path.join(__dirname, 'deliver/fake-harness.mjs')).href;
      writeFileSync(
        path.join(bin, 'claude'),
        `#!/usr/bin/env node
const args = process.argv.slice(2);
require('node:fs').appendFileSync(${JSON.stringify(argvFile)}, JSON.stringify(args) + '\\n');
process.argv.splice(2, Infinity, process.env.FAKE_DIR, args[1]);
import(${JSON.stringify(fake)});
`,
      );
      chmodSync(path.join(bin, 'claude'), 0o755);
      const out = await run(
        { items: [item(421, 'fast'), item(422, 'standard')] },
        {},
        {
          env: { DELIVER_HARNESS: '', PATH: `${bin}${path.delimiter}${process.env.PATH}` },
        },
      );
      expect(out.status).toBe(0);
      const argv = lines<string[]>(argvFile).filter((args) => args[1]!.startsWith('/deliver '));
      expect(argv.map((args) => args.join(' '))).toEqual([
        expect.stringContaining('--effort low'),
        expect.not.stringContaining('--effort'),
      ]);
      expect(readFileSync(argvFile, 'utf8')).toContain('/deliver-review 421');
    },
  );

  it.each(['legacy', 'step'])('records the effort of each session (%s flow)', async (leafFlow) => {
    const id = leafFlow === 'step' ? 424 : 423;
    const issue = item(id, 'standard');
    const out = await run(
      {
        items: [issue],
        repositories: {
          'fake/repo': {
            issues: [{ number: id, title: issue.title, labels: ['pbi'], body: issue.body }],
          },
        },
        shared: true,
        risks: { [id]: 'low' },
        verdicts: ['changes', 'approve'],
      },
      {
        deliver: { leafFlow, review: { effort: 'high' } },
        models: { effort: { standard: 'medium' } },
      },
      { args: ['--base', 'release/next'] },
    );
    expect(out.status).toBe(0);
    // implementer, review, fix, review
    expect(out.results[0]?.sessions).toMatchObject([
      { effort: 'medium' },
      { role: 'review', effort: 'high' },
      { effort: 'medium' },
      { role: 'review', effort: 'high' },
    ]);
  });

  it('exits 64 for a value the harness does not know, before any session', async () => {
    const out = await run(
      { items: [item(425, 'standard')] },
      { models: { effort: { fast: 'none' } } },
    );
    expect(out.status).toBe(64);
    expect(out.stderr).toContain('models.effort.fast');
    expect(out.sessions).toEqual([]);
  });
});
