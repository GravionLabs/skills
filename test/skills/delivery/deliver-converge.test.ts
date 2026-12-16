import * as fs from 'fs';
import * as path from 'path';

const skills = path.resolve(__dirname, '../../../skills');
const read = (file: string) =>
  fs.readFileSync(path.join(skills, file), 'utf-8').replaceAll('\r\n', '\n');
const skill = read('delivery/deliver/SKILL.md');
const converge = read('delivery/deliver/references/converge.md');
const prSkill = read('github/github-pull-request/SKILL.md');
const specRules = read('shared/implementation/references/specs.md');
const planner = read('delivery/planner/references/governance.md');

const section = (text: string, heading: string) =>
  text.split(`\n## ${heading}\n`)[1]?.split('\n## ')[0] ?? '';
const steps = section(skill, 'Steps').split('\n');
const step = (marker: string) => steps.findIndex((l) => l.includes(marker));
const code = (text: string) => [...text.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]);
const lineForms = (text: string) =>
  code(text).filter((c) => /^(no spec change needed|converged):/.test(c));

const convergeStep = step('](references/converge.md)');
const prStep = step('Open the pull request into');

describe('deliver converge step (#1391)', () => {
  it('is one step of SKILL.md, before the pull request step and conditional on specMap', () => {
    expect(convergeStep).toBeGreaterThan(-1);
    expect(convergeStep).toBeLessThan(prStep);
    expect(code(steps[convergeStep])).toEqual(['governance.specMap', '.agents/config.json']);
    expect(skill.split('\n').length).toBeLessThanOrEqual(100);
  });

  it('the fix round names the converge step', () => {
    const number = steps[convergeStep].split('.')[0];
    const fixRound = skill.split('\n').find((l) => l.startsWith('Fix round')) ?? '';
    expect(/step (\d+) again/.exec(fixRound)?.[1]).toBe(number);
  });

  it('the reference states scope, checks, gaps, rounds and the pull request lines', () => {
    const headings = [...converge.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    expect(headings).toEqual(['Scope', 'Checks', 'Gaps', 'Rounds', 'Pull request lines']);
    expect(section(converge, 'Checks').match(/^\d\. /gm)).toHaveLength(3);
  });

  it('scopes on the criterion form of planner and on a script that exists', () => {
    const form = /Scenario \([a-z|]+\):/.exec(planner)?.[0] ?? 'missing';
    const scope = section(converge, 'Scope');
    expect(code(scope)).toContain(form);
    const script = /<implementation-dir>\/(scripts\/[\w-]+\.ps1) -Base origin\/<base>/.exec(scope);
    expect(script?.[1]).toBe('scripts/Get-SpecScenarios.ps1');
    expect(fs.existsSync(path.join(skills, 'shared/implementation', script![1]))).toBe(true);
  });

  it('ends after three rounds as a question, a result SKILL.md knows', () => {
    const rounds = section(converge, 'Rounds');
    expect(/At most (\w+) rounds/.exec(rounds)?.[1]).toBe('three');
    const schema = JSON.parse(
      fs.readFileSync(
        path.join(skills, 'delivery/deliver/schema/worker-result.schema.json'),
        'utf8',
      ),
    ) as { properties: { result: { enum: string[] } } };
    const results = schema.properties.result.enum;
    const ends = code(rounds).filter((c) => results.includes(c));
    expect(ends).toEqual([results[1]]);
    expect(code(section(skill, 'Result'))).toEqual(expect.arrayContaining(ends));
  });

  it('the pull request body and github-pull-request agree on both kinds of spec_notes', () => {
    const forms = lineForms(section(converge, 'Pull request lines'));
    const input = prSkill.split('\n').find((l) => l.startsWith('- `spec_notes`')) ?? '';
    const name = code(input)[0];
    expect(forms).toHaveLength(2);
    expect(lineForms(input)).toEqual(forms);
    expect(code(specRules)).toContain(forms[0]);
    const body = steps[prStep + 1];
    expect(code(body)).toContain(name);
    expect(lineForms(body)).toEqual(forms.map((f) => `${f.split(':')[0]}:`));
  });
});
