import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { parse } from 'yaml';
import { PwshWorker } from '../../helpers/pwsh-worker';
import { expectSkillHelp } from '../../helpers/skill-help';

const dir = path.resolve(__dirname, '../../../skills/shared/app-verification');
const read = (f: string): string => fs.readFileSync(path.join(dir, f), 'utf-8');

describe('app-verification skill', () => {
  it('is user-invoked, within 100 lines and follows the help convention', () => {
    const skill = read('SKILL.md');
    expect(skill.trimEnd().split('\n').length).toBeLessThanOrEqual(100);
    const front = parse(skill.split('---')[1]) as Record<string, unknown>;
    expect(front['disable-model-invocation']).toBe(true);
    expectSkillHelp(dir);
  });

  it('names only files that exist', () => {
    const named = read('SKILL.md').match(/(references|templates|scripts)\/[\w./-]+\.\w+/g) ?? [];
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((f) => !fs.existsSync(path.join(dir, f)))).toEqual([]);
  });
});

/** A skill filled in from the templates, so the templates and the script cannot drift apart. */
function generated(tmp: string): string {
  const skill = path.join(fs.mkdtempSync(path.join(tmp, 'g-')), 'verify-shop');
  fs.mkdirSync(path.join(skill, 'features'), { recursive: true });
  const fill = (from: string, to: string): void =>
    fs.writeFileSync(
      path.join(skill, to),
      read(`templates/verify-app/${from}`)
        .replaceAll('<app>', 'shop')
        .replaceAll('<feature>', 'login'),
    );
  fill('SKILL.md', 'SKILL.md');
  fill('features/README.md', 'features/README.md');
  fill('features/feature.md', 'features/login.md');
  return skill;
}

describe('Test-VerifySkill.ps1', () => {
  let tmp: string;
  let worker: PwshWorker;

  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-skill-'));
    worker = new PwshWorker(path.join(dir, 'scripts/Test-VerifySkill.ps1'));
  });
  afterAll(() => {
    worker.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const edit = (skill: string, file: string, from: string | RegExp, to: string): void => {
    const p = path.join(skill, file);
    const before = fs.readFileSync(p, 'utf-8');
    const after = before.replace(from, to);
    expect(after).not.toBe(before);
    fs.writeFileSync(p, after);
  };
  const run = (skill: string) => worker.run(['-Path', skill], { cwd: tmp });

  it('exits 0 for a skill filled in from the templates', async () => {
    const r = await run(generated(tmp));
    expect(r).toMatchObject({ status: 0, stdout: expect.stringContaining('(1 feature files)') });
  });

  const gaps: [string, (skill: string) => void, string][] = [
    [
      'no frontmatter',
      (s) => edit(s, 'SKILL.md', /^---[\s\S]*?\n---\n/, ''),
      'missing frontmatter',
    ],
    [
      'a name unlike the folder',
      (s) => edit(s, 'SKILL.md', 'name: verify-shop', 'name: shop'),
      "'name' must be 'verify-shop'",
    ],
    [
      'no description',
      (s) => edit(s, 'SKILL.md', /^description: .*\n/m, ''),
      "lacks 'description'",
    ],
    ...['Launch', 'Doctor', 'Drive', 'Evidence', 'Cleanup'].map(
      (h): [string, (skill: string) => void, string] => [
        `no section ${h}`,
        (s) => edit(s, 'SKILL.md', `## ${h}\n`, ''),
        `SKILL.md: missing section '## ${h}'`,
      ],
    ),
    [
      'a section only inside a code block',
      (s) => edit(s, 'SKILL.md', '## Drive\n', '```text\n## Drive\n```\n'),
      "missing section '## Drive'",
    ],
    [
      'a listed file that does not exist',
      (s) => edit(s, 'features/README.md', /$/, '\n- [cart](cart.md)\n'),
      "lists 'cart.md', which does not exist",
    ],
    [
      'a file that is not listed',
      (s) => fs.copyFileSync(`${s}/features/login.md`, `${s}/features/cart.md`),
      "misses 'cart.md'",
    ],
    [
      'no feature map',
      (s) => fs.rmSync(`${s}/features/README.md`),
      'features/README.md: missing file',
    ],
    ...['Source', 'Sub-features', 'How to get to it', 'Driving it', 'Gotchas'].map(
      (h): [string, (skill: string) => void, string] => [
        `a feature without ${h}`,
        (s) => edit(s, 'features/login.md', `## ${h}\n`, ''),
        `features/login.md: missing section '## ${h}'`,
      ],
    ),
  ];

  it.each(gaps)('exits 1 and names the gap: %s', async (_case, breakIt, gap) => {
    const skill = generated(tmp);
    breakIt(skill);
    const r = await run(skill);
    expect(r.stdout).toContain(gap);
    expect(r.status).toBe(1);
  });

  it('exits 1 for a directory that does not exist', async () => {
    const r = await run(path.join(tmp, 'nope'));
    expect(r).toMatchObject({ status: 1, stdout: expect.stringContaining('is not a directory') });
  });
});

describe('Get-FeatureMap.ps1', () => {
  let tmp: string;
  let worker: PwshWorker;

  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feature-map-'));
    worker = new PwshWorker(path.join(dir, 'scripts/Get-FeatureMap.ps1'));
  });
  afterAll(() => {
    worker.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const run = (skill: string) => worker.run(['-Path', skill], { cwd: tmp });

  it('prints name, file and source globs of every feature, without the index', async () => {
    const skill = generated(tmp);
    fs.writeFileSync(
      path.join(skill, 'features/cart.md'),
      [
        '## Source',
        '',
        '<!-- - `commented/**` -->',
        '- `src/cart/**` (`CartPage`)',
        '- `src/a.ts`, `src/b.ts`',
        '- api/cart.cs',
        '',
        '## Gotchas',
        '',
        '- `not/a/source`',
      ].join('\r\n'),
    );
    const r = await run(skill);
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual([
      {
        name: 'cart',
        file: 'features/cart.md',
        source: ['src/cart/**', 'src/a.ts', 'src/b.ts', 'api/cart.cs'],
      },
      { name: 'login', file: 'features/login.md', source: ['<path or glob>'] },
    ]);
  });

  it('prints an array also for one feature, and [] for none', async () => {
    const skill = generated(tmp);
    expect(JSON.parse((await run(skill)).stdout)).toHaveLength(1);
    fs.rmSync(path.join(skill, 'features/login.md'));
    expect(JSON.parse((await run(skill)).stdout)).toEqual([]);
  });

  it.each([
    ['a directory that does not exist', 'nope', 'is not a directory'],
    ['a skill without features/', '.', 'has no features/ folder'],
  ])('exits 1 for %s', async (_case, skill, message) => {
    const r = await run(path.join(tmp, skill));
    expect(r).toMatchObject({ status: 1, stdout: expect.stringContaining(message) });
  });
});

describe('Get-TouchedFeatures.ps1', () => {
  let tmp: string;
  let skill: string;
  let worker: PwshWorker;

  const feature = (name: string, ...sources: string[]): void =>
    fs.writeFileSync(
      path.join(skill, `features/${name}.md`),
      [`# ${name}`, '', '## Source', '', ...sources.map((s) => `- \`${s}\``), ''].join('\n'),
    );

  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'touched-features-'));
    worker = new PwshWorker(path.join(dir, 'scripts/Get-TouchedFeatures.ps1'));
    skill = path.join(tmp, 'verify-shop');
    fs.mkdirSync(path.join(skill, 'features'), { recursive: true });
    feature('cart', 'src/cart/**', './api/cart.cs');
    feature('login', 'src/auth/', 'src/pages/[id]/*.{ts,tsx}');
    feature('search', 'src/**/search?.ts');
  });
  afterAll(() => {
    worker.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const run = (...files: string[]) =>
    worker.run(['-Path', skill, '-Files', ...files], { cwd: tmp });
  const names = async (...files: string[]): Promise<string[]> => {
    const r = await run(...files);
    expect(r.status).toBe(0);
    return (JSON.parse(r.stdout) as { name: string }[]).map((f) => f.name);
  };

  it.each<[string, string[], string[]]>([
    ['a file below a ** glob', ['src/cart/ui/a.ts'], ['cart']],
    ['a plain path, listed with ./', ['api/cart.cs'], ['cart']],
    ['a file below a folder', ['src/auth/a/b.ts'], ['login']],
    ['literal brackets and braces', ['src/pages/[id]/view.tsx'], ['login']],
    ['** over no folder, ? one character', ['src/search2.ts'], ['search']],
    ['several files, backslashes', ['src\\auth\\a.ts', './src/x/search1.ts'], ['login', 'search']],
    ['comma-separated files', ['api/cart.cs,src/auth/a.ts'], ['cart', 'login']],
  ])('prints the matching features: %s', async (_case, files, expected) => {
    expect(await names(...files)).toEqual(expected);
  });

  it('prints name, file and source of a match', async () => {
    expect(JSON.parse((await run('src/cart/a.ts')).stdout)).toEqual([
      { name: 'cart', file: 'features/cart.md', source: ['src/cart/**', './api/cart.cs'] },
    ]);
  });

  it.each([
    ['an unrelated file', 'README.md'],
    ['* does not cross folders', 'src/pages/[id]/a/view.ts'],
    ['another case', 'SRC/cart/a.ts'],
    ['a longer file name', 'api/cart.csproj'],
    ['no file', ''],
  ])('prints [] for %s', async (_case, file) => {
    const r = await run(file);
    expect(r).toMatchObject({ status: 0 });
    expect(JSON.parse(r.stdout)).toEqual([]);
  });

  it('passes on the error of the feature map', async () => {
    const r = await worker.run(['-Path', path.join(tmp, 'nope'), '-Files', 'a'], { cwd: tmp });
    expect(r).toMatchObject({ status: 1, stdout: expect.stringContaining('is not a directory') });
  });
});
