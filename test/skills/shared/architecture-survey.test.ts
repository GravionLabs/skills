import * as fs from 'fs';
import * as path from 'path';
import { parse } from 'yaml';

const root = path.resolve(__dirname, '../../..');
const dir = path.join(root, 'skills/shared/architecture-survey');
const read = (f: string): string => fs.readFileSync(path.join(dir, f), 'utf-8');
const skill = read('SKILL.md');
const vocab = read('references/vocabulary.md');
const report = read('templates/report.html');

describe('architecture-survey skill', () => {
  it('is within 100 lines and user-invoked', () => {
    expect(skill.trimEnd().split('\n').length).toBeLessThanOrEqual(100);
    const front = parse(skill.split('---')[1]) as {
      'disable-model-invocation': boolean;
      metadata: Record<string, string>;
    };
    expect(front['disable-model-invocation']).toBe(true);
    expect(front.metadata['opencode/autoinvoke']).toBe('false');
  });

  it('names only files that exist', () => {
    const named = skill.match(/(references|templates|scripts)\/[\w./-]+\.\w+/g) ?? [];
    expect(named.length).toBeGreaterThan(0);
    // a path of another skill (`github-issue`) is not checked here
    const own = named.filter((f) => f !== 'references/create-from-plan.md');
    expect(own.filter((f) => !fs.existsSync(path.join(dir, f)))).toEqual([]);
  });
});

describe('architecture-survey references and template', () => {
  it('vocabulary has the deletion test and the signs', () => {
    expect(vocab.match(/^## .+$/gm)).toEqual([
      '## Deletion test',
      '## Signs of a deepening opportunity',
    ]);
  });

  it('report template is self-contained and has before/after per candidate', () => {
    const external = report.match(/<script|<link |src=|https?:\/\//g);
    expect(external).toBeNull();
    expect(report.match(/<h3>(Before|After)<\/h3>/g)).toEqual([
      '<h3>Before</h3>',
      '<h3>After</h3>',
    ]);
  });

  it('is registered in marketplace.json, groups.json and the README', () => {
    const market = fs.readFileSync(path.join(root, '.claude-plugin/marketplace.json'), 'utf-8');
    const groups = JSON.parse(
      fs.readFileSync(
        path.join(root, 'skills/delivery/skills-manage/scripts/groups.json'),
        'utf-8',
      ),
    ) as Record<string, string[]>;
    expect(market).toContain('./skills/shared/architecture-survey');
    expect(groups.shared).toContain('architecture-survey');
    expect(fs.readFileSync(path.join(root, 'README.md'), 'utf-8')).toContain(
      '`architecture-survey`',
    );
  });
});
