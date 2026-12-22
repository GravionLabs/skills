import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';

const root = path.resolve(__dirname, '../../..');
const dir = path.join(root, 'skills/shared/wizard');
const read = (f: string): string => fs.readFileSync(path.join(dir, f), 'utf-8');
const skill = read('SKILL.md');
const sh = read('templates/wizard.sh');
const ps1 = read('templates/wizard.ps1');

const have = (cmd: string, args: string[]): boolean =>
  spawnSync(cmd, args, { encoding: 'utf-8' }).status === 0;

describe('wizard skill', () => {
  it('is within 100 lines and model-invocable', () => {
    expect(skill.trimEnd().split('\n').length).toBeLessThanOrEqual(100);
    expect(skill).not.toContain('disable-model-invocation');
  });

  it('scopes from the repository, confirms stages and never invents UI steps', () => {
    expect(skill).toContain('`secrets.*` and `vars.*`');
    expect(skill).toMatch(/Confirm; the user may add, drop or reorder/);
    expect(skill).toMatch(/Never invent UI steps/);
  });

  it('says in the description that it is not for steps the agent can do itself', () => {
    const description = /^description: (.*)$/m.exec(skill)?.[1] ?? '';
    expect(description).toMatch(/Not for steps the agent can do itself/);
  });

  it('keeps secrets hidden, never echoed or logged', () => {
    expect(skill).toMatch(/read hidden/);
    expect(skill).toMatch(/never echoed, never logged/);
  });
});

describe('wizard name scripts', () => {
  const env = [
    'FIRST=x',
    '# comment=hidden-comment',
    'API_KEY=sk-secret-1',
    'export db_url = postgres://u:secret-2@host/db?sslmode=require',
    'EMPTY=',
    'PEM="-----BEGIN KEY-----',
    'c2VjcmV0Mw==',
    'escaped \\" secretFour=',
    '-----END KEY-----"',
    "SINGLE='first",
    'secretFive=abc',
    "last'",
    'BARE=-----BEGIN KEY-----',
    'secretSix=',
    '-----END KEY-----',
    'secret-seven-without-equals',
    'AFTER="closed-secret-8"',
  ].join('\n');
  const compose = [
    'services:',
    '  db:',
    '    image: postgres',
    '    environment:',
    '      POSTGRES_PASSWORD: secret-1',
    '      - POSTGRES_USER=secret-2',
    "      - 'QUOTED=secret-3'",
    '      - PASS_THROUGH',
    '      URL: "postgres://${DB_HOST:-secret-4}/pa$secretFive"',
  ].join('\n');
  let tmp: string;

  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wizard-'));
    fs.writeFileSync(path.join(tmp, '.env'), `\ufeff${env}`);
    fs.writeFileSync(path.join(tmp, 'docker-compose.yml'), compose);
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const shells: [string, string, string[]][] = [
    ['bash', 'bash', [path.join(dir, 'scripts/env-names.sh')]],
    ['PowerShell', 'pwsh', ['-NoProfile', '-File', path.join(dir, 'scripts/Get-EnvNames.ps1')]],
  ];

  describe.each(shells)('%s', (_shell, cmd, args) => {
    const run = (...files: string[]) =>
      spawnSync(cmd, [...args, ...files], { cwd: tmp, encoding: 'utf-8' });

    it('prints the names of .env and compose files and no value', () => {
      const r = run('.env', 'docker-compose.yml');
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout.trim().split(/\r?\n/)).toEqual([
        'FIRST',
        'API_KEY',
        'db_url',
        'EMPTY',
        'PEM',
        'SINGLE',
        'BARE',
        'AFTER',
        'POSTGRES_PASSWORD',
        'POSTGRES_USER',
        'QUOTED',
        'PASS_THROUGH',
        'DB_HOST',
        'URL',
      ]);
    });

    it('fails on a missing file', () => {
      expect(run('.env.missing').status).not.toBe(0);
    });
  });
});

describe('wizard templates', () => {
  it('carry the MIT notice and the library markers', () => {
    for (const t of [sh, ps1]) {
      expect(t).toContain('MIT License');
      expect(t).toContain('mattpocock/skills');
      expect(t).toContain('BEGIN wizard library');
      expect(t).toContain('END wizard library');
    }
  });

  it('provide the same helpers in both shells', () => {
    for (const fn of [
      'banner',
      'stage',
      'open_url',
      'ask',
      'ask_secret',
      'write_env',
      'set_secret',
      'set_var',
      'pause',
      'confirm',
      'finish',
    ]) {
      expect(sh).toMatch(new RegExp(`^${fn}\\(\\)`, 'm'));
    }
    for (const fn of [
      'Show-Banner',
      'Start-Stage',
      'Open-Url',
      'Read-Value',
      'Read-SecretValue',
      'Set-EnvValue',
      'Set-GhSecret',
      'Set-GhVariable',
      'Suspend-Wizard',
      'Confirm-Wizard',
      'Complete-Wizard',
    ]) {
      expect(ps1).toMatch(new RegExp(`^function ${fn}\\b`, 'm'));
    }
  });

  it('read secrets hidden and pass them to gh by stdin', () => {
    expect(sh).toContain('read -rs input');
    expect(sh).toContain('printf \'%s\' "$value" | gh secret set');
    expect(ps1).toContain('-AsSecureString');
    expect(ps1).toContain('$Value | & gh secret set $Name');
    expect(ps1).not.toMatch(/gh secret set \$Name --body/);
  });

  it('wizard.sh parses with bash -n', () => {
    const r = spawnSync('bash', ['-n', path.join(dir, 'templates/wizard.sh')], {
      encoding: 'utf-8',
    });
    expect(r.status, r.stderr).toBe(0);
  });

  it.skipIf(!have('shellcheck', ['--version']))('wizard.sh passes shellcheck', () => {
    const r = spawnSync('shellcheck', [path.join(dir, 'templates/wizard.sh')], {
      encoding: 'utf-8',
    });
    expect(r.status, r.stdout).toBe(0);
  });

  it.skipIf(
    !have('pwsh', [
      '-NoProfile',
      '-c',
      'Get-Module -ListAvailable PSScriptAnalyzer | Out-Null; if (-not (Get-Module -ListAvailable PSScriptAnalyzer)) { exit 1 }',
    ]),
  )(
    'wizard.ps1 passes PSScriptAnalyzer',
    () => {
      const r = spawnSync(
        'pwsh',
        [
          '-NoProfile',
          '-Command',
          `$f = Invoke-ScriptAnalyzer -Path '${path.join(dir, 'templates/wizard.ps1')}' -Settings '${path.join(root, 'PSScriptAnalyzerSettings.psd1')}'; $f | Format-List | Out-String | Write-Host; exit @($f).Count`,
        ],
        { encoding: 'utf-8' },
      );
      expect(r.status, r.stdout).toBe(0);
    },
    30000,
  );

  it('is registered in marketplace.json, groups.json and the README', () => {
    const market = fs.readFileSync(path.join(root, '.claude-plugin/marketplace.json'), 'utf-8');
    const groups = JSON.parse(
      fs.readFileSync(
        path.join(root, 'skills/delivery/skills-manage/scripts/groups.json'),
        'utf-8',
      ),
    ) as Record<string, string[]>;
    expect(market).toContain('./skills/shared/wizard');
    expect(groups.shared).toContain('wizard');
    expect(fs.readFileSync(path.join(root, 'README.md'), 'utf-8')).toContain('`wizard`');
  });
});
