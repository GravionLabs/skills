// The skill calls of `skill-audit.mts` as a Mermaid flowchart: one session with its subagents, or the totals of a
// repository. Pure; every text of a log goes through `clean` into a quoted label.
import { clean } from './run-report.mts';

/** What an agent did, in order: loaded a skill, edited a file, started a subagent (`spawn`: the id of the call). */
export type Step = { skill: string } | { edit: string } | { spawn: string };

type Named = { skill: string; file: string };
export type Agent = {
  report: {
    harness: string;
    session: string;
    agent: string | null;
    parent: string | null;
    edits: number;
    missing: Named[];
    late: Named[];
  };
  spawnedBy: string | null;
  flow: Step[];
};
export type Total = {
  harness: string;
  skill: string;
  expected: number;
  inTime: number;
  late: number;
  missing: number;
  notInstalled: number;
};

const CLASSES = [
  '  classDef missing stroke:#d33,stroke-width:2px,stroke-dasharray:4 3',
  '  classDef late stroke:#e80,stroke-width:2px',
];
const EMPTY = 'flowchart LR\n  none["no matching session"]';

/** One session: `agents` are its main agent and subagents. */
export function sessionFlow(agents: Agent[]): string {
  const active = ({ flow }: Agent) => flow.some((step) => !('spawn' in step));
  const byId = new Map(agents.map((agent) => [agent.report.agent, agent]));
  // an agent without a skill or an edit is only drawn when it leads to one that has some
  const drawn = new Set<Agent>();
  for (let agent of agents.filter(active))
    while (!drawn.has(agent)) {
      drawn.add(agent);
      if (agent.report.agent === null) break;
      agent = byId.get(agent.report.parent) ?? byId.get(null) ?? agent;
    }
  if (!drawn.size) return EMPTY;

  const lines = ['flowchart LR'];
  let count = 0;
  const node = (label: string, [open, close] = ['["', '"]'], style = '') => {
    const id = `n${count++}`;
    lines.push(`  ${id}${open}${clean(label)}${close}${style && `:::${style}`}`);
    return id;
  };
  const roots = new Map<Agent, string>();
  // id of the call -> the node of the caller it was made at
  const calls = new Map<string, string>();
  for (const agent of drawn) {
    const { report, flow } = agent;
    const name = report.agent === null ? report.harness : 'subagent';
    let last = node(`${name} ${(report.agent ?? report.session).slice(0, 8)}`, ['(["', '"])']);
    roots.set(agent, last);
    const next = (id: string) => {
      lines.push(`  ${last} --> ${id}`);
      last = id;
    };
    const loaded = new Set<string>();
    const seen = new Set<string>();
    // edits without a new skill between them are one node
    let block: string[] = [];
    const flush = () => {
      if (!block.length) return;
      const files = [...new Set(block)];
      const more = files.length > 1 ? ` and ${files.length - 1} more` : '';
      next(
        node(`${block.length} edit${block.length > 1 ? 's' : ''}: ${files[0]}${more}`, [
          '[/"',
          '"/]',
        ]),
      );
      for (const { skill, file } of report.missing) {
        if (!files.includes(file) || seen.has(file)) continue;
        lines.push(`  ${last} -. missing .-> ${node(skill, undefined, 'missing')}`);
      }
      for (const file of files) seen.add(file);
      block = [];
    };
    for (const step of flow) {
      if ('edit' in step) block.push(step.edit);
      else if ('spawn' in step) {
        flush();
        calls.set(step.spawn, last);
      } else if (!loaded.has(step.skill)) {
        flush();
        loaded.add(step.skill);
        const late = report.late.some(({ skill }) => skill === step.skill);
        next(node(late ? `${step.skill} (late)` : step.skill, undefined, late ? 'late' : ''));
      }
    }
    flush();
  }
  for (const [agent, root] of roots) {
    if (agent.report.agent === null) continue;
    const call = agent.spawnedBy === null ? undefined : calls.get(agent.spawnedBy);
    const caller = byId.get(agent.report.parent) ?? byId.get(null);
    const from = call ?? (caller && roots.get(caller));
    if (from) lines.push(`  ${from} ${call ? '-->' : '-.->'} ${root}`);
  }
  return [...lines, ...CLASSES].join('\n');
}

/** The totals per client; the language skills hang at `implementation`, which dispatches to them. */
export function totalsFlow(totals: Total[]): string {
  if (!totals.length) return EMPTY;
  const lines = ['flowchart LR'];
  const harnesses = [...new Set(totals.map(({ harness }) => harness))];
  harnesses.forEach((harness, h) => {
    lines.push(`  h${h}(["${clean(harness)}"])`);
    const own = totals.filter((total) => total.harness === harness);
    const idOf = (skill: string) => `h${h}s${own.findIndex((total) => total.skill === skill)}`;
    for (const total of own) {
      const { skill, expected, inTime } = total;
      const gaps = [
        [total.missing, 'missing'],
        [total.late, 'late'],
        [total.notInstalled, 'not installed'],
      ].flatMap(([n, what]) => (n ? [`${n} ${what}`] : []));
      const style = inTime === expected ? '' : inTime === 0 ? ':::missing' : ':::late';
      const label = [clean(skill), ...gaps].join('<br/>');
      lines.push(`  ${idOf(skill)}["${label}"]${style}`);
      const from = skill === 'implementation' ? `h${h}` : idOf('implementation');
      lines.push(`  ${from} -->|"${inTime} of ${expected}"| ${idOf(skill)}`);
    }
  });
  return [...lines, ...CLASSES].join('\n');
}
