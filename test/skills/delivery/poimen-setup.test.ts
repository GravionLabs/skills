import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { expectSkillHelp } from '../../helpers/skill-help';
import { parse } from '../../../skills/delivery/poimen-setup/scripts/jsonc-edit.mts';
import {
  plan,
  readConfig,
  writeConfig,
} from '../../../skills/delivery/poimen-setup/scripts/setup.mts';

const skill = path.resolve(__dirname, '../../../skills/delivery/poimen-setup');
const SCRIPT = path.join(skill, 'scripts/setup.mts');

const RUNNER = {
  name: 'deliver-loop',
  command: ['deliver-loop'],
  targets: ['milestone', 'issues'],
  watchArgs: ['--watch'],
  missingHint: 'Install it with /skills-manage delivery.',
};
const OBJECTIVE = { name: 'objective', tone: 'success', icon: 'target' };
const PBI = { name: 'pbi', tone: 'primary', icon: 'bookmark' };

type Settings = { runners: unknown; github: { leadingLabels: { name: string }[] } };

let root: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'poimen-setup-')));
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

/** A home with a fake poimen; `config` is the text of its config.json, `version: null` leaves poimen out. */
function sandbox(config?: string, version: string | null = 'poimen 0.84.0') {
  const home = fs.mkdtempSync(path.join(root, 'home-'));
  const bin = path.join(home, 'bin');
  fs.mkdirSync(bin);
  if (version !== null)
    fs.writeFileSync(path.join(bin, 'poimen'), `#!/bin/sh\necho "${version}"\n`, { mode: 0o755 });
  const dir = path.join(home, '.config/poimen');
  const file = path.join(dir, 'config.json');
  if (config !== undefined) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, config);
  }
  return { home, bin, dir, file };
}
const written = (file: string) => fs.readFileSync(file, 'utf8');
const readBack = (file: string) => parse(written(file)).value as Settings;
const runScript = (place: { home: string; bin: string }, ...args: string[]) =>
  spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    env: { HOME: place.home, PATH: place.bin, TMPDIR: process.env.TMPDIR },
  });
const names = (list: { name: string }[]) => list.map((l) => l.name);

describe.skipIf(process.platform === 'win32')('poimen-setup script', () => {
  it('shows every setting in a dry run and writes nothing', () => {
    const box = sandbox();
    const r = runScript(box);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('runners (deliver-loop): add');
    expect(r.stdout).toContain('github.leadingLabels: add');
    expect(r.stdout).toContain('the default of poimen is epic, feature, task, bug, issue');
    expect(r.stdout).toContain('runs.needsYouLabels: add');
    expect(r.stdout).toContain('nothing written');
    expect(fs.existsSync(box.dir)).toBe(false);
  });

  it('creates a missing file and starts unset lists from the defaults of poimen', () => {
    const box = sandbox();
    expect(runScript(box, '--apply').status).toBe(0);
    expect(JSON.parse(written(box.file))).toEqual({
      runners: [RUNNER],
      github: {
        leadingLabels: [
          OBJECTIVE,
          { name: 'epic', tone: 'accent' },
          { name: 'feature', tone: 'warning' },
          PBI,
          { name: 'task', tone: 'primary' },
          { name: 'bug', tone: 'danger' },
          { name: 'issue', tone: 'neutral' },
        ],
      },
      runs: { needsYouLabels: ['needs-decision', 'interactive', 'release-test'] },
    });
    expect(fs.readdirSync(box.dir)).toEqual(['config.json']);
  });

  it('changes nothing in a second run', () => {
    const box = sandbox('{ "theme": "dark" }');
    runScript(box, '--apply');
    const first = written(box.file);
    const r = runScript(box, '--apply');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('nothing to write');
    expect(r.stdout.match(/: unchanged/g)).toHaveLength(3);
    expect(written(box.file)).toBe(first);
  });

  it('merges into the lists of the user and keeps every comment', () => {
    const box = sandbox(`// my settings
{
  "theme": "dark", // at night
  "github": {
    "leadingLabels": [
      // the big ones
      { "name": "Story", "tone": "primary" },
      { "name": "Feature", "tone": "danger" }, // red on purpose
      { "name": "chore" } // last
    ],
    "hosts": ["github.com"]
  },
  "runs": { "needsYouLabels": ["Interactive", "help"] },
  /* tools */
  "runners": [
    { "name": "mine", "command": ["mine"], "targets": ["issues"] } // my own
  ]
}
`);
    const r = runScript(box, '--apply');
    expect(r.stdout).toContain('github.leadingLabels: merge');
    expect(written(box.file)).toBe(`// my settings
{
  "theme": "dark", // at night
  "github": {
    "leadingLabels": [
      { "name": "objective", "tone": "success", "icon": "target" },
      // the big ones
      { "name": "Story", "tone": "primary" },
      { "name": "Feature", "tone": "danger" }, // red on purpose
      { "name": "pbi", "tone": "primary", "icon": "bookmark" },
      { "name": "chore" } // last
    ],
    "hosts": ["github.com"]
  },
  "runs": { "needsYouLabels": ["Interactive", "help", "release-test"] },
  /* tools */
  "runners": [
    { "name": "mine", "command": ["mine"], "targets": ["issues"] }, // my own
    {
      "name": "deliver-loop",
      "command": ["deliver-loop"],
      "targets": ["milestone", "issues"],
      "watchArgs": ["--watch"],
      "missingHint": "Install it with /skills-manage delivery."
    }
  ]
}
`);
  });

  it('warns about comments only when the file has some', () => {
    const plain = runScript(sandbox('{}'));
    const commented = runScript(sandbox('{ /* mine */ }'));
    expect(plain.stdout).not.toContain('has comments');
    expect(commented.stdout).toContain('warning: the file has comments');
    expect(commented.status).toBe(0);
  });

  it('puts pbi at the end without a feature level and leaves labels in another case alone', () => {
    const box = sandbox('{"github":{"leadingLabels":[{"name":"OBJECTIVE"},{"name":"epic"}]}}');
    runScript(box, '--apply');
    expect(names(readBack(box.file).github.leadingLabels)).toEqual(['OBJECTIVE', 'epic', 'pbi']);
  });

  it('keeps an own deliver-loop entry and replaces it only with its flag', () => {
    const ownRunner = { ...RUNNER, command: ['/opt/deliver-loop'] };
    const customBox = sandbox(JSON.stringify({ runners: [ownRunner, { name: 'x' }] }));
    const kept = runScript(customBox, '--apply');
    expect(kept.stdout).toContain('runners (deliver-loop): differs');
    expect(kept.stdout).toContain('/opt/deliver-loop');
    expect(readBack(customBox.file).runners).toEqual([ownRunner, { name: 'x' }]);
    expect(runScript(customBox, '--apply', '--replace-runner').status).toBe(0);
    expect(readBack(customBox.file).runners).toEqual([RUNNER, { name: 'x' }]);
  });

  it.each([
    ['no JSON', '{ "theme": '],
    ['a trailing comma', '{ "theme": "dark", }'],
    ['an empty file', ''],
    ['a list', '[]'],
    ['github is a string', '{ "github": "x" }'],
    ['runners is an object', '{ "runners": {} }'],
    ['a label that is a number', '{ "runs": { "needsYouLabels": [1] } }'],
  ])('stops without a write: %s', (_name, text) => {
    const box = sandbox(text);
    const r = runScript(box, '--apply');
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('config.json was not changed: ');
    expect(written(box.file)).toBe(text);
  });

  it('writes the target of a symlink, with its mode, and keeps the link', () => {
    const box = sandbox();
    const target = path.join(path.dirname(path.dirname(box.dir)), 'dotfiles.json');
    fs.writeFileSync(target, '{}');
    fs.chmodSync(target, 0o666); // more than a usual umask leaves
    fs.mkdirSync(box.dir, { recursive: true });
    fs.symlinkSync(target, box.file);
    expect(runScript(box, '--apply').status).toBe(0);
    expect(fs.readlinkSync(box.file)).toBe(target);
    expect(JSON.parse(fs.readFileSync(target, 'utf8')).runners).toEqual([RUNNER]);
    expect(fs.statSync(target).mode & 0o777).toBe(0o666);
  });

  it.each([
    ['without poimen', null, 'poimen is not on PATH'],
    ['with an old poimen', 'poimen 0.9.12', 'does not know the setting runners'],
  ])('writes nothing %s', (_name, version, reason) => {
    const box = sandbox('{}', version);
    const r = runScript(box, '--apply');
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(reason);
    expect(written(box.file)).toBe('{}');
  });

  it('refuses --replace-runner without --apply and unknown flags', () => {
    const box = sandbox('{}');
    expect(runScript(box, '--replace-runner').status).toBe(2);
    expect(runScript(box, '--force').status).toBe(2);
  });

  it('does not overwrite a file that changed since it was read', () => {
    const box = sandbox('{}');
    const before = readConfig(box.file);
    fs.writeFileSync(box.file, '{ "theme": "light" }');
    expect(() => writeConfig(box.file, before, '{ "x": 1 }')).toThrow('changed in the meantime');
    expect(written(box.file)).toBe('{ "theme": "light" }');
    expect(fs.readdirSync(box.dir)).toEqual(['config.json']);
  });
});

describe('poimen-setup text edits', () => {
  // plan() compares its own result with the expected values; here: the comments and line breaks around an insert
  it.each([
    ['compact', '{"runs":{"needsYouLabels":["a"]}}', '["a", "interactive", "release-test"]'],
    ['a comment behind the last entry', '{"runs":{"needsYouLabels":["a" /* b */]}}', '/* b */'],
    ['only a comment in the list', '{"runs":{"needsYouLabels":[ // none\n]}}', '// none\n'],
    ['only a comment in the object', '{"runs":{ /* none */ }}', '/* none */'],
    [
      'a comma on the next line',
      '{"github":{"leadingLabels":[{"name":"feature"} // f\n, {"name":"b"}]}}',
      '// f\n',
    ],
    ['strings that look like syntax', '{"a":"// \\"] /*","runners":[]}', '"// \\"] /*"'],
    ['Windows line breaks', '{\r\n\t"runs": {\r\n\t}\r\n}\r\n', '\r\n\t"runners": ['],
  ])('%s', (_name, text, kept) => {
    const result = plan(text);
    expect(result.text).toContain(kept);
    expect(plan(result.text).text).toBe(result.text);
    if (text.includes('\r\n')) expect(result.text).not.toMatch(/[^\r]\n/);
  });
});

it('poimen-setup follows the help convention', () => {
  expectSkillHelp(skill);
});
