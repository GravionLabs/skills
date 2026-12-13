// planner: the chart mode and its reference (#1399), checked by structure.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { expectSkillHelp } from '../../helpers/skill-help';

const root = path.resolve(__dirname, '../../..');
const dir = path.join(root, 'skills/delivery/planner');
const conventions = path.join(root, 'skills/github/github-issue/references/decision-map.md');
const read = (file: string) => readFileSync(file, 'utf8');
const skill = read(path.join(dir, 'SKILL.md'));
const map = read(path.join(dir, 'references/map.md'));
const chart = map.split('\n## Chart\n')[1]?.split('\n## ')[0] ?? '';
const work = map.split('\n## Work\n')[1]?.split('\n## ')[0] ?? '';
const commit = (text: string) => /at commit `([0-9a-f]{7})`/.exec(text)?.[1];

describe('planner chart (#1399)', () => {
  it('map.md starts with the source line of the adapted text', () => {
    const first = map.split('\n')[2];
    expect(commit(first)).toBeDefined();
    expect(commit(first)).toBe(commit(read(conventions)));
  });

  it('has ## Chart with its limits and seven numbered steps', () => {
    expect(chart.match(/^### .+$/gm)).toEqual(['### Limits', '### Steps']);
    const steps = chart.split('### Steps\n')[1].match(/^\d+(?=\. )/gm);
    expect(steps).toEqual(['1', '2', '3', '4', '5', '6', '7']);
  });

  it('delegates to decision-map.md without repeating its sections', () => {
    expect(map.includes('`github-issue` `references/decision-map.md`')).toBe(true);
    expect(existsSync(conventions)).toBe(true);
    const headings = (text: string): string[] => text.match(/^## .+$/gm) ?? [];
    const repeated = headings(map).filter((h) => headings(read(conventions)).includes(h));
    expect(repeated).toEqual([]);
  });

  it('SKILL.md names the mode and the reference, with a description that triggers on it', () => {
    const modes = skill.split('\n## Modes\n')[1].split('\n## ')[0];
    const line = modes.split('\n').filter((l) => l.includes('`chart <nr>`'));
    expect(line.map((l) => l.includes('references/map.md'))).toEqual([true]);
    const description = /^description: '(.*)'$/m.exec(skill)?.[1] ?? '';
    expect(description.includes('chart #N')).toBe(true);
    expect(description.length).toBeLessThanOrEqual(200);
    expectSkillHelp(dir);
  });

  it('has a trigger eval for charting and is named in the group file', () => {
    const evals: { skill: string; shouldTrigger: string[] }[] = JSON.parse(
      read(path.join(root, 'evals/skill-triggers.json')),
    );
    const planner = evals.find((e) => e.skill === 'planner');
    expect(planner?.shouldTrigger.filter((p) => /chart .*map/i.test(p))).toHaveLength(1);
    const group = read(path.join(root, 'docs/agents-md-refs/delivery.md'));
    expect(group.includes('`chart <nr>`') && group.includes('references/map.md')).toBe(true);
  });
});

describe('planner work (#1400)', () => {
  const [rules = '', steps = ''] = work.split('### Steps\n');
  const step = (n: number) => steps.split(/^(?=\d+\. )/m).find((s) => s.startsWith(`${n}. `)) ?? '';
  const has = (text: string, parts: string[]) => parts.filter((part) => !text.includes(part));

  it('has ## Work with its three rules, no product code and seven numbered steps', () => {
    expect(work.match(/^### .+$/gm)).toEqual(['### Rules', '### Steps']);
    expect(steps.match(/^\d+(?=\. )/gm)).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    expect(rules.match(/^- /gm)).toHaveLength(4);
    expect(
      has(rules, ['Without a person', 'by title', '`planner work <map> <nr>`', 'No product code']),
    ).toEqual([]);
  });

  it('loads the frontier, claims first and resolves each type of decision-map.md', () => {
    expect(has(step(1), ['scripts/map.mts frontier <map>'])).toEqual([]);
    expect(has(step(2), ['before any work', 'gh issue edit <nr> --add-assignee @me'])).toEqual([]);
    const types = read(conventions).match(/(?<=^\| `)decision:[a-z]+/gm) ?? [];
    expect(types).toHaveLength(4);
    expect(step(3).match(/(?<=^ {3}- `)decision:[a-z]+/gm)).toEqual(types);
  });

  it('delegates to prototype, grill-me and map.mts, which exist', () => {
    expect(has(step(3), ['load `prototype`', 'load `grill-me`'])).toEqual([]);
    expect(has(step(4), ['scripts/map.mts resolve <map> <decision>', '--answer-file'])).toEqual([]);
    for (const file of [
      'shared/prototype/SKILL.md',
      'delivery/grill-me/SKILL.md',
      'delivery/planner/scripts/map.mts',
    ])
      expect(existsSync(path.join(root, 'skills', file))).toBe(true);
  });

  it('keeps the decision with the person and stops after one, with the hand-off', () => {
    expect(has(step(3), ['the agent never does', 'never answers its own'])).toEqual([]);
    expect(has(step(5), ['--out-of-scope', '## Not yet specified', 'after approval'])).toEqual([]);
    expect(has(step(6), ['one decision per session', 'Exception', 'decision:research'])).toEqual(
      [],
    );
    expect(has(step(7), ['`cleared`', '`planner <nr>`', 'Never continue'])).toEqual([]);
  });

  it('is a mode of SKILL.md, in help.md and in the group file', () => {
    const mode = '`work <map> [<decision>]`';
    const modes = skill.split('\n## Modes\n')[1].split('\n## ')[0];
    expect(has(modes, [mode, '`references/map.md`'])).toEqual([]);
    expect(has(read(path.join(dir, 'references/help.md')), [`/planner work <map>`])).toEqual([]);
    expect(has(read(path.join(root, 'docs/agents-md-refs/delivery.md')), [mode])).toEqual([]);
  });
});

describe('planner hand-off (#1401)', () => {
  const handOff = map.split('\n## Hand-off\n')[1]?.split('\n## ')[0] ?? '';
  const has = (text: string, parts: string[]) => parts.filter((part) => !text.includes(part));
  const line = (start: string) =>
    handOff.split('\n').find((l) => l.trimStart().startsWith(start)) ?? '';

  it('recognises a map by ## Destination and leaves decision PBIs out', () => {
    expect(has(handOff, ['body has `## Destination`', 'planned as before'])).toEqual([]);
    expect(
      has(line('- Children with a `decision:<type>` label'), [
        'leave them out',
        'never re-planned and never counted as Features',
      ]),
    ).toEqual([]);
  });

  it('refuses a map that is not cleared in both modes', () => {
    expect(
      has(line('- Not cleared'), ['open decision PBIs', '## Not yet specified', 'no plan']),
    ).toEqual([]);
    expect(has(line('- Interactive:'), ['stop', 'by title', '`planner work <nr>`'])).toEqual([]);
    expect(
      has(line('- Non-interactive:'), ['`status: "fail"`', 'count of open decisions']),
    ).toEqual([]);
    expect(has(handOff, ['scripts/map.mts frontier <nr>', '`cleared`'])).toEqual([]);
  });

  it('takes ## Decisions so far and ## Out of scope as input', () => {
    expect(
      has(line('- `## Decisions so far`'), ['already made', 'None of them', '`questions[]`']),
    ).toEqual([]);
    expect(has(line('- `## Out of scope`'), ['no item covers it'])).toEqual([]);
    expect(has(line('- Each Feature body'), ['`## Decisions`', 'by title with link'])).toEqual([]);
    expect(has(line('- `refine <nr>` of a map'), ['Features only', '`not cleared`'])).toEqual([]);
  });

  it('is named from ## Steps 3, in help.md and in the group file', () => {
    const step = skill
      .split('\n## Steps\n')[1]
      .split('\n')
      .find((l) => l.startsWith('3. '));
    expect(has(step ?? '', ['`## Destination`: read `references/map.md` `## Hand-off`'])).toEqual(
      [],
    );
    expect(skill.trimEnd().split('\n').length).toBeLessThanOrEqual(100);
    expect(read(path.join(dir, 'references/help.md'))).toMatch(/only when its map is cleared/);
    const group = read(path.join(root, 'docs/agents-md-refs/delivery.md'));
    expect(has(group, ['`references/map.md` `## Hand-off`'])).toEqual([]);
  });

  it('ready.md counts no decision PBI as a Feature and holds back an uncleared map', () => {
    const ready = read(path.join(dir, 'references/ready.md'));
    for (const level of ['Epic', 'Objective']) {
      const list = ready.split(`\n## ${level}\n`)[1]?.split('\n## ')[0] ?? '';
      expect(
        has(list, ['decision PBIs are no Features', 'open decisions is not ready to be planned']),
      ).toEqual([]);
    }
  });
});
