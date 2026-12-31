import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ng = path.resolve(__dirname, '../../../skills/ng');
const root = path.join(ng, 'ng-helix');
const read = (file: string) => readFileSync(file, 'utf8');
const skill = read(path.join(root, 'SKILL.md'));
const references = readdirSync(path.join(root, 'references')).map((name) =>
  read(path.join(root, 'references', name)),
);

describe('ng-helix skill', () => {
  it('has the reference files of its table', () => {
    const files = [...skill.matchAll(/^\|[^|]+\| `(references\/[^`]+)`/gm)].map(([, f]) => f);
    expect(files).toEqual([
      'references/controls.md',
      'references/lint.md',
      'references/components.md',
      'references/recipes.md',
      'references/desktop.md',
      'references/migration.md',
      'references/testing.md',
      'references/theming.md',
    ]);
    for (const file of files) expect(existsSync(path.join(root, file)), file).toBe(true);
  });
  it('loads the desktop reference for shell, status bar, Tauri and updates', () => {
    const row = skill.split('\n').find((line) => line.includes('`references/desktop.md`'));
    for (const word of ['app shell', 'status bar', 'Tauri', 'updates']) expect(row).toContain(word);
  });
  it('names the desktop exports and invents no window controls', () => {
    const desktop = read(path.join(root, 'references/desktop.md'));
    const names = [
      'HxAppShell HxAppToolbar HxActivityBar HxMobileShell HxBottomBar HxStatusBar HxStatusItem',
      'HxStatusPopover HxStatusVersion HxStatusZoom HelixView getHxPlatform setHxPlatform',
      'HxUpdateService HX_UPDATE_BACKEND tauriUpdateBackend HxStatusUpdate HxStatusAppVersion',
      'provideHxAppInfo providePlatform isTauri provideTauriUpdater provideTauriAppInfo',
    ]
      .join(' ')
      .split(' ');
    for (const name of names) expect(desktop, name).toContain(name);
    expect(desktop).toContain('no window controls and no title bar');
  });
  it('imports in the desktop recipe only exports of the current Helix packages', () => {
    // Checked against the public APIs of GravionLabs/helix `main`.
    const exported: Record<string, string[]> = {
      '@gravionlabs/helix-app': ['HxUpdateService'],
      '@gravionlabs/helix-app/frame': [
        'HxActivityBar',
        'HxActivityBarItem',
        'HxAppShell',
        'HxStatusAppVersion',
        'HxStatusBar',
        'HxStatusUpdate',
      ],
      '@gravionlabs/helix-tauri': ['providePlatform', 'provideTauriAppInfo', 'provideTauriUpdater'],
    };
    const desktop = read(path.join(root, 'references/desktop.md'));
    const imports = [...desktop.matchAll(/^import \{([^}]*)\} from '(@gravionlabs\/[^']+)';$/gm)];
    expect([...new Set(imports.map(([, , from]) => from))].sort()).toEqual(Object.keys(exported));
    for (const [, list, from] of imports)
      for (const name of list.split(',').map((n) => n.replace('type ', '').trim()))
        if (name) expect(exported[from], `${name} from ${from}`).toContain(name);
  });
  it('loads the migration reference for migration, lint preset and allowlist', () => {
    const row = skill.split('\n').find((line) => line.includes('`references/migration.md`'));
    for (const word of ['Migrating an app', 'lint preset', 'allowlist'])
      expect(row).toContain(word);
  });
  it('gives each migration step a check and names the lint exports', () => {
    const migration = read(path.join(root, 'references/migration.md'));
    const steps = migration.split(/^## (?=\d\. )/m).slice(1);
    expect(steps).toHaveLength(5);
    for (const step of steps) expect(step, step.split('\n')[0]).toMatch(/^Check: /m);
    const names = [
      '`helixAllow({ files, rules, reason })`',
      '`helix/no-raw-control`',
      '@gravionlabs/helix-lint/eslint',
      '@gravionlabs/helix-lint/stylelint',
    ];
    for (const name of names) expect(migration, name).toContain(name);
    expect(migration).not.toContain('pnpm add');
  });
  it('loads the testing reference for tests and links ng-test and the Helix testing page', () => {
    const row = skill.split('\n').find((line) => line.includes('`references/testing.md`'));
    expect(row).toContain('Tests of Helix-based components');
    const testing = read(path.join(root, 'references/testing.md'));
    expect(testing).toContain('`ng-test`');
    expect(testing).toContain(
      'https://github.com/GravionLabs/helix/blob/main/docs/components/testing.md',
    );
  });
  it('loads a field harness and a dialog harness from the testing entry point', () => {
    const testing = read(path.join(root, 'references/testing.md'));
    const headings = testing.split('\n').filter((line) => line.startsWith('## '));
    expect(headings).toEqual(expect.arrayContaining(['## Harness or role query', '## Harnesses']));
    const section = testing.split('## Harnesses\n')[1].split('\n## ')[0];
    const code = [
      "from '@gravionlabs/helix-ui/testing'",
      'TestbedHarnessEnvironment.loader(fixture)',
      'TestbedHarnessEnvironment.documentRootLoader(fixture)',
      'getHarness(HxFieldHarness.with(',
      'getHarness(HxDialogHarness.with(',
    ];
    for (const call of code) expect(section, call).toContain(call);
  });
  it.each([
    ['references/recipes.md', ['FormField', 'form', 'required', 'submit', 'validate']],
    ['references/testing.md', ['FormField', 'form', 'required', 'submit']],
  ])('imports the forms of %s from Signal Forms only', (file, names) => {
    const imports = new Map(
      [...read(path.join(root, file)).matchAll(/^import \{([^}]*)\} from '([^']+)';$/gm)].map(
        ([, list, from]) => [from, list.split(',').map((name) => name.trim())],
      ),
    );
    expect(imports.get('@angular/forms/signals')).toEqual(names);
    expect(imports.get('@angular/forms')).toBeUndefined();
  });
  it('selects no element by a Helix class or CSS query in any example', () => {
    const testing = read(path.join(root, 'references/testing.md'));
    const examples = [...testing.matchAll(/```ts\n([\s\S]*?)```/g)].map(([, code]) => code);
    expect(examples.length).toBeGreaterThan(0);
    for (const code of examples)
      expect(code).not.toMatch(/\.hx-|querySelector|By\.css|getElementsByClassName/);
  });
  it('loads the theming reference for colors, sizes, dark mode and density', () => {
    const row = skill.split('\n').find((line) => line.includes('`references/theming.md`'));
    for (const word of ['Colors', 'spacing', 'font sizes', 'dark mode', 'density'])
      expect(row).toContain(word);
  });
  it('indexes each component with class, entry point and Helix page, without API columns', () => {
    const rows = read(path.join(root, 'references/components.md'))
      .split('\n')
      .filter((line) => line.startsWith('|'))
      .map((line) =>
        line
          .split('|')
          .slice(1, -1)
          .map((cell) => cell.trim()),
      );
    expect(rows[0]).toEqual(['Need or component', 'Class', 'Entry point', 'Page']);
    const page = /\]\(https:\/\/github\.com\/GravionLabs\/helix\/blob\/main\/docs\/[^)]+\.md/;
    expect(rows.slice(2).filter((row) => !page.test(row[3]))).toEqual([]);
  });
  it('keeps surface roles and replacements but no token values in theming', () => {
    const lines = read(path.join(root, 'references/theming.md')).split('\n');
    expect(lines.filter((line) => line.startsWith('## '))).toEqual(
      expect.arrayContaining([
        '## Surface roles',
        '## Type scale and spacing',
        '## Replacing hard-coded values',
        '## Overriding a token',
      ]),
    );
    const headers = lines.filter((line, i) => /^\|[ -]+\|/.test(lines[i + 1] ?? ''));
    expect(headers.map((line) => line.split('|').length - 2)).toEqual([2, 2]);
  });
  it('links the UX rules and the style guide of the project', () => {
    expect(skill).toContain('https://github.com/GravionLabs/helix/blob/main/docs/UX-RULES.md');
    expect(skill).toContain('`docs/STYLEGUIDE.md`');
  });
  it('names a Helix selector in every row of the mapping table', () => {
    // selectors of @gravionlabs/helix-ui 22.7
    const selector =
      /`(button\[hx-button\]|(input|textarea)\[hx-input\]|input\[type="checkbox"\]\[hx-(checkbox|switch)\]|hx-(select|list|input-group|message|fieldset|progress-bar)|hxDialogFooter)`/;
    // body rows: without the header and the delimiter row
    const rows = read(path.join(root, 'references/controls.md'))
      .split('\n')
      .filter((line) => line.startsWith('|'))
      .slice(2)
      .map((line) => line.split('|').map((cell) => cell.trim()));
    expect(rows.length).toBeGreaterThan(0);
    for (const [, need, use] of rows) expect(use, need).toMatch(selector);
  });
  it('lists the rules of the lint preset in its table, one name per rule', () => {
    const lint = read(path.join(root, 'references/lint.md'));
    const rows = lint
      .split('\n')
      .filter((line) => line.startsWith('|'))
      .slice(2, 12)
      .map((line) => line.split('|').map((cell) => cell.trim()));
    const names = rows.flatMap(([, rule]) => [...rule.matchAll(/`([^`]+)`/g)].map(([, n]) => n));
    expect(names).toEqual([
      'color-no-hex',
      'function-disallowed-list',
      'declaration-property-value-allowed-list',
      'selector-disallowed-list',
      'property-disallowed-list',
      'helix/no-raw-control',
      'helix/form-directive',
      'helix/button-look',
      'helix/one-primary-button',
      'tauri/csp',
      'tauri/style-src',
      'tauri/window-min-size',
    ]);
    const links = [...lint.matchAll(/\]\(([^)]+)\)/g)].map(([, target]) => target);
    expect(
      links.some((target) =>
        target.startsWith('https://github.com/GravionLabs/helix/blob/main/docs/LINT.md'),
      ),
    ).toBe(true);
  });
  it('limits the color rule of controls to a Stylelint rule with a way out', () => {
    const lint = read(path.join(root, 'references/lint.md'));
    const rows = lint
      .split('\n')
      .filter((line) => line.startsWith('|'))
      .map((line) => line.split('|').map((cell) => cell.trim()));
    const colorRow = rows.find(([, rule]) => rule === '`property-disallowed-list`');
    expect(colorRow?.[2]).toBe('Stylelint');
    expect(lint.includes('helixAllow({ files, rules, reason })')).toBe(true);
  });
  it('links only reference files that exist, from the controls and the review rules', () => {
    const controls = read(path.join(root, 'references/controls.md'));
    const targets = [...controls.matchAll(/\]\(([^)#]+)\)/g)]
      .map(([, target]) => target)
      .filter((target) => !target.startsWith('http'));
    for (const target of targets)
      expect(existsSync(path.join(root, 'references', target)), target).toBe(true);
    const redColor = skill.split('\n').filter((line) => line.startsWith('- 🔴'));
    expect(redColor.some((line) => line.includes('references/controls.md'))).toBe(true);
  });
  it('has fast checks that parse as JSON', () => {
    const lint = read(path.join(root, 'references/lint.md'));
    const config = JSON.parse(lint.split('```json\n')[1].split('```')[0]) as {
      checks: { command: string; fast: boolean }[];
    };
    expect(config.checks).toHaveLength(2);
    expect(config.checks.every((check) => check.command && check.fast)).toBe(true);
  });
  it('has only relative links that resolve', () => {
    const files = [
      path.join(root, 'SKILL.md'),
      ...readdirSync(path.join(root, 'references')).map((name) =>
        path.join(root, 'references', name),
      ),
      path.join(ng, 'ng-implementation/references/style-lint.md'),
    ];
    for (const file of files)
      for (const [, target] of read(file).matchAll(/\]\((?!https?:|#)([^)#]+)[^)]*\)/g))
        expect(existsSync(path.resolve(path.dirname(file), target)), `${file}: ${target}`).toBe(
          true,
        );
  });
});
