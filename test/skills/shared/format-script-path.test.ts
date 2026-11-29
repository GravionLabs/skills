import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Reviewers ran Format-Changed.ps1 from the folder of a <lang>-implementation skill (#1286): every text outside the
// owning skill that names the script says that it belongs to the shared skill `implementation`.
const skills = path.resolve(__dirname, '../../../skills');
const owner = path.join(skills, 'shared/implementation');
const naming = (readdirSync(skills, { recursive: true }) as string[])
  .map((file) => path.join(skills, file))
  .filter((file) => file.endsWith('.md') && !file.startsWith(owner + path.sep))
  .flatMap((file) =>
    readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => line.includes('Format-Changed.ps1'))
      .map((line) => [path.relative(skills, file), line] as const),
  );

describe('references to Format-Changed.ps1', () => {
  it('finds them', () => {
    expect(naming.length).toBeGreaterThan(0);
  });
  it.each(naming)('%s names the shared skill implementation', (_file, line) => {
    expect(line).toMatch(/shared skill `implementation`/);
    expect(line).not.toContain('<implementation-skill-dir>');
  });
  // a line with a command to run also says where the folder is
  it.each(naming.filter(([, line]) => line.includes('<implementation dir>/')))(
    '%s says how to find the folder',
    (_file, line) => {
      expect(line).toMatch(/`<implementation dir>` is the folder of the shared skill/);
      expect(line).toMatch(/`\.\.\/implementation`|-ImplementationDir/);
    },
  );
  it('code-review resolves to the script from its own folder', () => {
    const review = path.join(skills, 'shared/code-review');
    expect(readFileSync(path.join(review, 'SKILL.md'), 'utf8')).toContain(
      "`../implementation` from this skill's folder",
    );
    expect(existsSync(path.join(review, '../implementation/scripts/Format-Changed.ps1'))).toBe(
      true,
    );
  });
});
