#!/usr/bin/env node
// deliver-loop: starts the new loop (`loop/main.mts`, ADR 0029, #1772). The launcher of `skills-manage` runs this file.
// A flag of the old loop (`deliver-loop-old.mts`, until #1774) ends with exit 64 and names its replacement, or says
// that it is gone; everything else goes to `main` unchanged.
import { EXIT, main, USAGE } from './loop/main.mts';

/** The flags of the old loop: what replaces each, or `undefined` when it is gone. */
const OLD_FLAGS: Record<string, string | undefined> = {
  milestone: 'give the milestone as an argument: deliver-loop M<nnn>',
  feature: 'give the Feature as an argument: deliver-loop <nr>',
  issues: 'give the issues as arguments: deliver-loop <nr> <nr>…',
  objective: undefined,
  tracker: undefined,
  harness: undefined,
  max: undefined,
  parallel: 'set "sessions" in the machine config (references/machine-config.md)',
  'max-sessions': 'set "sessions" in the machine config (references/machine-config.md)',
  'machine-sessions': 'set "sessions" in the machine config (references/machine-config.md)',
  'max-load': undefined,
  model: 'set "models" in .agents/config.json',
  'review-model': 'set "models" in .agents/config.json',
  'review-harness': undefined,
  'session-minutes': undefined,
  'merge-minutes': undefined,
  'handover-minutes': undefined,
  'wait-minutes': undefined,
  repair: 'start the issue again: the loop continues its open pull request',
  clean: undefined,
  'ignore-blockers': undefined,
  'allow-no-required-checks': undefined,
  'trust-authors': undefined,
  'no-retro': undefined,
};

/** The message for the first old flag in `argv`, `undefined` when there is none. */
function oldFlag(argv: string[]): string | undefined {
  for (const arg of argv) {
    if (arg === '--') return undefined;
    const name = /^--([a-z-]+)(?:=.*)?$/.exec(arg)?.[1];
    if (name === undefined || !Object.hasOwn(OLD_FLAGS, name)) continue;
    const replacement = OLD_FLAGS[name];
    return replacement === undefined
      ? `--${name} is gone with the old loop`
      : `--${name} is gone: ${replacement}`;
  }
  return undefined;
}

// no check of import.meta.url: the launcher may start this file through a symlinked skill folder
const argv = process.argv.slice(2);
const old = oldFlag(argv);
if (old !== undefined) {
  console.error(`deliver-loop: ${old}\n${USAGE}`);
  process.exit(EXIT.usage);
}
main(argv).then(
  (code) => process.exit(code),
  (error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(EXIT.failed);
  },
);
