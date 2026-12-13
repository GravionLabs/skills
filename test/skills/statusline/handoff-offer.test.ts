import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const SCRIPT = path.resolve(
  __dirname,
  '../../../skills/statusline/context-statusline/scripts/handoff-offer.sh',
);
const BASH = spawnSync('sh', ['-c', 'command -v bash'], { encoding: 'utf8' }).stdout.trim();

describe.skipIf(process.platform === 'win32')('handoff-offer hook', () => {
  let dir: string;
  let tmp: string;
  let repo: string;

  const handoff = (name: string, directory: string, ageHours = 0) => {
    const file = path.join(tmp, name);
    fs.writeFileSync(file, `# Handoff: t\n\nDate: d\nDirectory: ${directory}\n\nSECRET-BODY\n`);
    const at = new Date(Date.now() - ageHours * 3600_000);
    fs.utimesSync(file, at, at);
    return file;
  };

  const run = (payload: object, env: Record<string, string> = {}) => {
    const r = spawnSync(BASH, [SCRIPT], {
      input: JSON.stringify(payload),
      encoding: 'utf8',
      env: { ...process.env, TMPDIR: tmp, CONTEXT_HANDOFF_MAX_AGE_HOURS: '', ...env },
    });
    expect(r.status).toBe(0);
    expect(r.stderr).toBe('');
    return r.stdout.trim();
  };
  const claude = (source = 'startup', cwd = repo) => ({
    session_id: 's',
    cwd,
    hook_event_name: 'SessionStart',
    source,
  });
  const copilot = (source = 'new') => ({ timestamp: 1, cwd: repo, source });

  const noJqEnv = () => {
    const bin = path.join(dir, 'bin');
    fs.mkdirSync(bin);
    for (const tool of ['cat', 'find', 'uname', 'tr']) {
      const found = spawnSync('sh', ['-c', `command -v ${tool}`], {
        encoding: 'utf8',
      }).stdout.trim();
      fs.symlinkSync(found, path.join(bin, tool));
    }
    return { PATH: bin };
  };

  beforeEach(() => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ho-')));
    tmp = path.join(dir, 'tmp');
    repo = path.join(dir, 'my "repo"');
    fs.mkdirSync(tmp);
    fs.mkdirSync(repo);
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('offers the newest hand-off of the directory once, by path only', () => {
    const older = handoff('handoff-2026-01-01-a.md', repo, 2);
    const newest = handoff('handoff-2026-01-01-b.md', `${repo}/`, 1);
    const out = JSON.parse(run(claude()));
    expect(out.hookSpecificOutput.hookEventName).toBe('SessionStart');
    expect(out.hookSpecificOutput.additionalContext).toContain(newest);
    expect(out.hookSpecificOutput.additionalContext).not.toContain('SECRET-BODY');
    expect(out.hookSpecificOutput.additionalContext).not.toContain(older);
    expect(run(claude('clear'))).toBe('');
  });

  it.each([
    ['jq', () => ({}) as Record<string, string>],
    ['no jq', () => noJqEnv()],
  ])('answers Copilot CLI with a top-level additionalContext (%s)', (_name, env) => {
    const file = handoff('handoff-2026-01-01-c.md', repo);
    const vars = env();
    const out = JSON.parse(run(copilot(), vars));
    expect(Object.keys(out)).toEqual(['additionalContext']);
    expect(out.additionalContext).toContain(file);
    expect(run(copilot(), vars)).toBe('');
  });

  it('does not offer a hand-off of another directory, an old one, or a symlink', () => {
    handoff('handoff-other.md', path.join(dir, 'elsewhere'));
    handoff('handoff-old.md', repo, 25);
    const target = path.join(dir, 'target.md');
    fs.writeFileSync(target, `Directory: ${repo}\n`);
    fs.symlinkSync(target, path.join(tmp, 'handoff-link.md'));
    expect(run(claude())).toBe('');
    expect(run(claude(), { CONTEXT_HANDOFF_MAX_AGE_HOURS: '48' })).toContain('handoff-old.md');
  });

  it.each(['resume', 'compact'])('offers nothing to a %s session and keeps the offer', (source) => {
    handoff('handoff-d.md', repo);
    expect(run(claude(source))).toBe('');
    expect(run(claude())).toContain('handoff-d.md');
  });

  it('exits 0 and silent without a payload, a cwd or a temp directory', () => {
    handoff('handoff-e.md', repo);
    expect(run({})).toBe('');
    expect(run(claude(), { TMPDIR: path.join(dir, 'missing') })).toBe('');
  });
});
