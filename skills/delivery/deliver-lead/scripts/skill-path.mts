// The skill files of the installation this lead runs from (#1243). A worker cannot invoke `deliver`,
// `deliver-review` or `deliver-lead` (they set `disable-model-invocation`), and a brief is not expanded as a slash
// command, so the brief names the absolute `SKILL.md` of each skill next to the lead: a worker never picks another,
// older copy it finds on disk. Two layouts: a checkout (`skills/<group>/<name>/`) and a flat installation
// (`<root>/<name>/`).
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The directory of the skill `deliver-lead` (this file is `<it>/scripts/skill-path.mts`). */
export const LEAD_SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Where the skills next to `leadDir` live: the folder of a skill `<name>` is `<root>/<name>` or `<root>/<group>/<name>`. */
export function skillLayout(leadDir = LEAD_SKILL_DIR): { root: string; grouped: boolean } {
  const parent = path.dirname(leadDir);
  const grand = path.dirname(parent);
  // a checkout keeps the group folder `delivery` between the skills root and the skill
  const grouped = path.basename(parent) === 'delivery' && existsSync(path.join(grand, 'shared'));
  return { root: grouped ? grand : parent, grouped };
}

/** The absolute `SKILL.md` of the skill `name` of the installation of `leadDir`; undefined when it has none. */
export function skillFile(name: string, leadDir = LEAD_SKILL_DIR): string | undefined {
  const { root, grouped } = skillLayout(leadDir);
  const direct = path.join(root, name, 'SKILL.md');
  if (!grouped) return existsSync(direct) ? direct : undefined;
  for (const group of readdirSync(root, { withFileTypes: true })) {
    const file = path.join(root, group.name, name, 'SKILL.md');
    if (group.isDirectory() && existsSync(file)) return file;
  }
  return undefined;
}

/**
 * The lines of a brief that bind a worker to the skill `name` (and the skills it loads by name, `uses`) of this
 * installation. `command` is the input, kept as `run \`<command>\`` so the loop's `commandOf` still finds it.
 */
export function skillBrief(
  name: string,
  command: string,
  uses: string[],
  leadDir = LEAD_SKILL_DIR,
): string[] {
  const { root, grouped } = skillLayout(leadDir);
  const own = skillFile(name, leadDir) ?? path.join(path.dirname(leadDir), name, 'SKILL.md');
  const found = uses.flatMap((use) => {
    const file = skillFile(use, leadDir);
    return file ? [`\`${use}\` ${file}`] : [];
  });
  return [
    `Read the skill file ${own} (skill \`${name}\`) and follow it as if you were asked to run \`${command}\`. Its relative paths start at its folder. Do not look for it in your skill list or wait for a slash command.`,
    `Every skill it or a skill it follows names is read from the same installation, never from another copy on disk: ${[...found, `any other \`<name>\` ${path.join(root, grouped ? '<group>' : '', '<name>', 'SKILL.md')}`].join('; ')}.`,
  ];
}
