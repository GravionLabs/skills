// The skill files of the installation deliver-loop runs from (#1243). A worker cannot invoke `deliver` or
// `deliver-review` (they set `disable-model-invocation`), and a brief is not expanded as a slash command, so the brief
// names the absolute `SKILL.md` of each skill next to `deliver`: a worker never picks another, older copy it finds on
// disk. A missing skill stops the step (`fail`) before a worker starts. Two layouts: a checkout
// (`skills/<group>/<name>/`) and a flat installation (`<root>/<name>/`).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The directory of the skill `deliver` (this file is `<it>/scripts/skill-path.mts`). */
export const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Where the skills next to `ownDir` live: the folder of a skill `<name>` is `<root>/<name>` or `<root>/<group>/<name>`. */
export function skillLayout(ownDir = SKILL_DIR): { root: string; grouped: boolean } {
  const parent = path.dirname(ownDir);
  const grand = path.dirname(parent);
  // a checkout keeps the group folder `delivery` between the skills root and the skill
  const grouped = path.basename(parent) === 'delivery' && existsSync(path.join(grand, 'shared'));
  return { root: grouped ? grand : parent, grouped };
}

/** The absolute `SKILL.md` of the skill `name` of the installation of `ownDir`; undefined when it has none. */
export function skillFile(name: string, ownDir = SKILL_DIR): string | undefined {
  const { root, grouped } = skillLayout(ownDir);
  const direct = path.join(root, name, 'SKILL.md');
  if (!grouped) return existsSync(direct) ? direct : undefined;
  for (const group of readdirSync(root, { withFileTypes: true })) {
    const file = path.join(root, group.name, name, 'SKILL.md');
    if (group.isDirectory() && existsSync(file)) return file;
  }
  return undefined;
}

/** The folders a skill folder `<name>` sits in: the root of a flat installation, each group folder of a checkout. */
export function skillFolders(ownDir = SKILL_DIR): string[] {
  const { root, grouped } = skillLayout(ownDir);
  if (!grouped) return [root];
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(root, entry.name))
    .sort();
}

/** `[skill, SKILL.md]` of each of `names`; throws when one is missing: a worker without its skill file would search the disk. */
function skillFiles(names: string[], ownDir: string): (readonly [string, string])[] {
  const files = names.map((skill) => [skill, skillFile(skill, ownDir)] as const);
  const missing = files.filter(([, file]) => !file).map(([skill]) => skill);
  if (missing.length > 0)
    throw new Error(
      `the installation of deliver (${path.dirname(ownDir)}) lacks the skill ${missing.join(', ')}: install it next to deliver, then call the step again`,
    );
  return files as (readonly [string, string])[];
}

/**
 * The lines of a brief that bind a worker to the skill `name` (and the skills it loads by name, `uses`) of this
 * installation. `command` is the input, kept as `run \`<command>\`` so the loop's `commandOf` still finds it.
 */
export function skillBrief(
  name: string,
  command: string,
  uses: string[],
  ownDir = SKILL_DIR,
): string[] {
  const files = skillFiles([name, ...uses], ownDir);
  const [, own] = files[0]!;
  const folders = skillFolders(ownDir)
    .map((folder) => `\`${folder}\``)
    .join(', ');
  return [
    `Read the skill file \`${own}\` (skill \`${name}\`) and follow it as if you were asked to run \`${command}\`. Its relative paths start at its folder. Do not look for it in your skill list or wait for a slash command.`,
    `Read every skill it or a skill it follows names from this installation only: ${files
      .slice(1)
      .map(([skill, file]) => `\`${skill}\` \`${file}\``)
      .join(
        '; ',
      )}; any other skill \`<name>\` is the \`<name>/SKILL.md\` of one of ${folders}. This overrides a skill text that points at \`~/.claude/skills\`, \`.claude/skills\` or \`.agents/skills\`, and the Skill tool for these skills; never use another copy on disk.`,
  ];
}

/** The references a review follows, put whole into its brief with the skill texts (#1804). */
const REVIEW_REFERENCES = [
  'deliver-review/references/rubric.md',
  'code-review/references/smells.md',
  'code-review/references/test-antipatterns.md',
  'code-review/references/ux-review.md',
  'code-review/references/governance.md',
  'code-review/references/rule-proposal.md',
  'implementation/references/no-background-persistence.md',
];

/** A markdown file without its frontmatter; with `heading`, only that `## ` section (without its heading line). */
export function skillText(file: string, heading?: string): string {
  const text = readFileSync(file, 'utf8').replace(/^---\n[\s\S]*?\n---\n/, '');
  if (!heading) return text.trim();
  const rest = text.split(new RegExp(`^## ${heading}\\s*$`, 'm'))[1] ?? '';
  return rest.slice(0, rest.search(/^## |(?![\s\S])/m)).trim();
}

/**
 * The brief of a review session (#1804), read from this installation at run time so the reviewer reads no skill file:
 * the texts of `deliver-review` and `code-review`, the references they load and the `## Review rules` of every
 * language skill. With `merge`, a short review of a head that differs from the approved one only by a merge of the
 * base: the verdict format and the rules of `deliver-review` only.
 */
export function reviewBrief(
  command: string,
  ownDir = SKILL_DIR,
  merge?: { approved: string; head: string; base: string },
): string[] {
  const files = skillFiles(['deliver-review', 'code-review', 'implementation', 'lessons'], ownDir);
  const dir = Object.fromEntries(files.map(([skill, file]) => [skill, path.dirname(file)]));
  const own = files[0]![1];
  if (merge)
    return [
      `Run \`${command}\` as a short review. The commit ${merge.approved} was reviewed and approved; ${merge.head} differs from it only by a merge of origin/${merge.base}: no line of the diff of the pull request changed. Review only that merge, \`git diff ${merge.approved} ${merge.head}\`: conflict markers, a change of ${merge.base} lost or altered by the merge, code of the two sides that no longer fits together. Read no skill file and judge no acceptance criterion again. A clean merge is an \`approve\`; each defect of the merge is a finding of source \`PBI\`.`,
      `# Verdict\n\n${skillText(own, 'Verdict')}`,
      `# Rules\n\n${skillText(own, 'Rules')}`,
    ];
  const languages = skillFolders(ownDir)
    .flatMap((folder) => readdirSync(folder).map((name) => path.join(folder, name, 'SKILL.md')))
    .filter((file) => /-(implementation|test)\/SKILL\.md$/.test(file) && existsSync(file))
    .map(
      (file) => `## \`${path.basename(path.dirname(file))}\`\n\n${skillText(file, 'Review rules')}`,
    )
    .filter((text) => !text.endsWith('\n\n'));
  return [
    `Run \`${command}\`: review by the skill \`deliver-review\`, which reviews with \`code-review\`. Both skill texts, every reference they load and the review rules of the languages are in this brief: read no SKILL.md and no file under references/, also not one a text below names and this brief leaves out, do not load \`detect-techstack\` or a language skill, and never use the Skill tool. Steps 1 and 2 of \`code-review\`: the languages are those of the files of the diff, their rules are below. A reference applies only when its condition holds. The result is the \`## Verdict\` of \`deliver-review\`; \`references/reviewer-contract.md\` of \`code-review\` does not apply. A script or template a skill names by a relative path lies in its folder: ${files.map(([skill]) => `\`${skill}\` \`${dir[skill]}\``).join(', ')}.`,
    `# Skill \`deliver-review\`\n\n${skillText(own)}`,
    `# Skill \`code-review\`\n\n${skillText(files[1]![1])}`,
    ...REVIEW_REFERENCES.map((ref) => {
      const [skill, ...rest] = ref.split('/');
      return `# \`${skill}\` \`${rest.join('/')}\`\n\n${skillText(path.join(dir[skill!]!, ...rest))}`;
    }),
    `# Review rules of the languages\n\n${languages.join('\n\n')}`,
  ];
}
