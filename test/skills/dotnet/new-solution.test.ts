import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const script = path.resolve(
  __dirname,
  '../../../skills/dotnet/dotnet-create-solution/scripts/New-Solution.ps1',
);
const hasPwsh = spawnSync('pwsh', ['-NoProfile', '-Command', '1']).status === 0;

// `dotnet` is a stub: no SDK, no network. `dotnet new <template> -n <name> -o <dir>` writes the project file
// with a property the script has to remove, every other call succeeds.
const stub = `#!/bin/sh
if [ "$1" = new ] && [ "$5" = -o ]; then
  mkdir -p "$6"
  echo '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup></Project>' > "$6/$4.csproj"
fi
exit 0
`;

describe.skipIf(!hasPwsh || process.platform === 'win32')('New-Solution.ps1', () => {
  let out = '';
  beforeAll(() => {
    out = mkdtempSync(path.join(tmpdir(), 'new-solution-'));
    mkdirSync(path.join(out, 'bin'));
    writeFileSync(path.join(out, 'bin/dotnet'), stub, { mode: 0o755 });
    for (const type of ['app', 'library']) {
      const args = [
        '-SolutionName',
        `Demo.${type}`,
        '-ProjectType',
        'console',
        '-OutputType',
        type,
      ];
      // a relative output directory, as the skill calls it
      execFileSync('pwsh', ['-NoProfile', '-File', script, ...args], {
        cwd: out,
        env: {
          ...process.env,
          PATH: `${path.join(out, 'bin')}${path.delimiter}${process.env.PATH}`,
        },
        stdio: 'pipe',
      });
    }
  });
  afterAll(() => rmSync(out, { recursive: true, force: true }));

  const frameworks = (type: string) => {
    const props = readFileSync(path.join(out, `Demo.${type}`, 'Directory.Build.props'), 'utf8');
    return [...props.matchAll(/<(TargetFrameworks?)>([^<]*)</g)].map((m) => [m[1], m[2]]);
  };

  it('an application targets the first framework of the library list alone', () => {
    const [[, list]] = frameworks('library');
    expect(frameworks('library')).toEqual([['TargetFrameworks', list]]);
    expect(list.split(';').length).toBeGreaterThan(1);
    expect(frameworks('app')).toEqual([['TargetFramework', list.split(';')[0]]]);
  });

  it('the project file keeps no property that Directory.Build.props sets', () => {
    const project = path.join(out, 'Demo.app/src/Demo.app/Demo.app.csproj');
    expect(readFileSync(project, 'utf8').trim()).toBe(
      '<Project Sdk="Microsoft.NET.Sdk"></Project>',
    );
  });
});
