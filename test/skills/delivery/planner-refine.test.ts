import * as fs from 'fs';
import * as path from 'path';

const dir = path.resolve(__dirname, '../../../skills/delivery/planner');
const skill = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf-8');
const ready = fs.readFileSync(path.join(dir, 'references/ready.md'), 'utf-8');
const refine = fs.readFileSync(path.join(dir, 'references/refine.md'), 'utf-8');
const reading = skill.split('\n## Reading an issue\n')[1].split('\n## ')[0];
const section = (h: string) => ready.split(`## ${h}\n`)[1].split('\n## ')[0];

describe('planner refine definition of ready (#891)', () => {
  it('has no heading glued to the end of a line of the body (#1663)', () => {
    expect(skill.split('\n').filter((line) => /[.:!?)]#{2,} /.test(line))).toEqual([]);
  });

  it('ready.md has a list per level', () => {
    expect(section('Epic')).toMatch(/Outcome[\s\S]*out of scope[\s\S]*Features as sub-issues/i);
    expect(section('Feature')).toMatch(/Acceptance criteria[\s\S]*blocked-by[\s\S]*Milestone/);
    expect(section('PBI')).toMatch(
      /Files and symbols[\s\S]*Out of scope[\s\S]*Size S or M[\s\S]*Tier:/,
    );
    expect(section('Bug')).toMatch(/repro steps or a failing test/);
  });

  it('Refine checks ready.md and grills only the gaps', () => {
    expect(refine).toContain('references/ready.md');
    expect(refine).toMatch(/gaps only/);
    expect(refine).toContain('grill-me');
  });

  it('Refine offers the plan for childless Epic/Feature and a split for size L', () => {
    expect(refine).toMatch(/Epic or Feature without children[\s\S]*interactive plan/);
    expect(refine).toMatch(/size L[\s\S]*split[\s\S]*after approval/);
  });

  it('Refine adds a missing Tier line with a reason and reports the changes (#325)', () => {
    expect(refine).toMatch(
      /[Mm]issing `Tier:` line[\s\S]*Tier: <tier> — <reason>[\s\S]*size S fast/,
    );
    expect(refine).toMatch(/listed in the report[\s\S]*never changed/);
  });

  it('Refine of a milestone adds missing Tier lines and reports the changed items (#325)', () => {
    expect(refine).toMatch(
      /`refine M<nnn>`[\s\S]*every open PBI and Bug[\s\S]*reports the items it changed/,
    );
    expect(section('Milestone')).toMatch(/Tier: <tier> — <reason>[\s\S]*report/);
  });

  it('Refine sets the labels and creates a missing one', () => {
    expect(refine).toMatch(/remove `needs-refinement`/);
    expect(refine).toMatch(/`needs-decision`[\s\S]*comment/);
    expect(refine).toMatch(/gh label create/);
  });

  it('the interactive plan gives created PBIs no milestone and asks once for new Features (#1071)', () => {
    const interactive = fs.readFileSync(path.join(dir, 'references/interactive.md'), 'utf-8');
    expect(interactive).toMatch(/PBIs created in step 4 get none/);
    expect(interactive).toMatch(
      /Features created from an Epic or Objective[\s\S]*ask once, optional/,
    );
    expect(interactive).not.toMatch(/else the one of the Feature/);
  });

  it('description triggers on "refine #N"', () => {
    expect(skill.split('---')[1]).toContain('refine #N');
  });

  it('trigger evals cover refine on a PBI without acceptance criteria', () => {
    const evals = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../../evals/skill-triggers.json'), 'utf-8'),
    );
    const p = evals.find((e: { skill: string }) => e.skill === 'planner');
    expect(
      p.shouldTrigger.some(
        (x: string) => /refine/i.test(x) && /PBI/.test(x) && /acceptance criteria/i.test(x),
      ),
    ).toBe(true);
  });
});

describe('planner refine of an Objective (#542)', () => {
  it('ready.md lists the Objective points', () => {
    const o = section('Objective');
    expect(o).toMatch(/Outcome present/);
    expect(o).toMatch(/Every repository[\s\S]*at least one child/);
    expect(o).toMatch(/checklist/);
    expect(o).toMatch(/No implementation details/);
    expect(o).toMatch(/SOURCE\.txt[\s\S]*Requires:/);
  });

  it('Refine routes Objective gaps through grill-me into ## Decisions', () => {
    expect(refine).toMatch(/Objective[\s\S]*## Objective[\s\S]*grill-me[\s\S]*## Decisions/);
  });
});

describe('planner ready mark (#1370)', () => {
  it('Refine sets the mark with ready-mark.mts and removes ready on a gap', () => {
    expect(refine).toMatch(/ready-mark\.mts set <nr>/);
    expect(refine).toMatch(/`ready` removed/);
  });

  it('ready.md describes the mark, the marker comment and who sets it; help.md names it', () => {
    const mark = section('Ready mark');
    expect(mark).toContain('<!-- ready: sha256=<hash> -->');
    expect(mark).toMatch(/Who may set it/);
    expect(fs.readFileSync(path.join(dir, 'references/help.md'), 'utf-8')).toContain(
      'ready-mark.mts',
    );
  });
});

describe('planner refine shows one summary and sets ready on the answer (#1420)', () => {
  const summary = section('Ready summary');
  const help = fs.readFileSync(path.join(dir, 'references/help.md'), 'utf-8');
  const questions = fs.readFileSync(path.join(dir, 'references/questions.md'), 'utf-8');

  it('shows per passing leaf the id, title, risk cause and protected paths, failing leaves below', () => {
    expect(summary).toMatch(/one summary/);
    expect(summary).toMatch(/id, title, `Level:` with the cause sentence[\s\S]*protected paths/);
    expect(summary).toMatch(/fail are listed below with their gaps and get no `ready`/);
  });

  it('notes that the merge of a .github/workflows/ leaf goes to the owner', () => {
    expect(summary).toMatch(/`\.github\/workflows\/`[\s\S]*"the merge goes to you"/);
  });

  it('asks all, these or none and sets the mark on the chosen leaves only', () => {
    expect(summary).toMatch(/\*\*all\*\*[\s\S]*\*\*these\*\*[\s\S]*\*\*none\*\*/);
    expect(summary).toMatch(/`ready-mark\.mts set <nr>` runs for the chosen leaves only/);
    expect(summary).toMatch(/`refine <nr>` of a single PBI or Bug shows the same summary/);
    expect(refine).toMatch(/all, these or none[\s\S]*chosen leaf only/);
  });

  it('sets no label and no marker without an answer', () => {
    expect(summary).toMatch(
      /non-interactive[\s\S]*one `questions\[\]` entry[\s\S]*no label and no marker/,
    );
    expect(refine).toMatch(
      /Non-interactive: return the summary as one `questions\[\]` entry and set nothing/,
    );
    expect(refine).not.toMatch(/accepted by the owner: `node/);
  });

  it('names the owner as the one who sets ready in ready.md, help.md and questions.md', () => {
    expect(section('Ready mark')).toContain("only after the owner's answer");
    expect(help).toMatch(/`ready` is set only by your answer/);
    expect(help).toContain('the merge goes to you');
    expect(questions).toContain('## Ready answer');
  });
});

describe('planner refine of a decision PBI (#1400)', () => {
  it('Refine changes nothing and names planner work', () => {
    const rule = reading.split('\n').filter((line) => line.includes('`decision:<type>`'));
    expect(rule).toHaveLength(1);
    expect(
      ['change nothing', 'reply one line', '`planner work <map> <nr>`'].filter(
        (part) => !rule[0].includes(part),
      ),
    ).toEqual([]);
  });
});
