import * as fs from 'fs';
import * as path from 'path';

const dir = path.resolve(__dirname, '../../../skills/delivery/planner');
const skill = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf-8');
const ready = fs.readFileSync(path.join(dir, 'references/ready.md'), 'utf-8');
const refine = skill.split('\n## Refine\n')[1].split('\n## ')[0];
const section = (h: string) => ready.split(`## ${h}\n`)[1].split('\n## ')[0];

describe('planner refine definition of ready (#891)', () => {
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
    expect(refine).toMatch(/Epic or Feature without children[\s\S]*## Interactive/);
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

  it('Refine gives created PBIs no milestone and asks once for new Features (#1071)', () => {
    expect(refine).toMatch(/PBIs created in `## Interactive` step 4 get none/);
    expect(refine).toMatch(/Features created from an Epic or Objective[\s\S]*ask once, optional/);
    expect(refine).not.toMatch(/else the one of the Feature/);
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
