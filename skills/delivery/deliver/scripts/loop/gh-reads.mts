// Which `gh` calls only read, and which repository a route or query names: the loop (`github.mts`) and the `gh`
// wrapper (`../gh-wrapper.mts`, #1565) share these rules.

/** The `gh` subcommands that only read. */
const READ_COMMANDS =
  /^(pr (view|list|checks|diff)|issue (view|list)|repo view|run (view|list)|label list|search \S+)$/;

// Flags that make `gh api` write (a field turns the default method into POST).
const WRITE_FLAGS = ['-X', '--method', '-f', '-F', '--field', '--raw-field', '--input'];
const writes = (args: string[]): boolean =>
  args.some((a) => WRITE_FLAGS.includes(a) || a.startsWith('--method='));

/**
 * Whether a `gh` call of the tracker only reads, so it may be repeated (#1617): `api` without a method or field flag
 * (`WRITE_FLAGS`), or a reading subcommand. Anything else counts as a write.
 */
export function isRead(args: string[]): boolean {
  if (args[0] === 'api' && args[1] === 'graphql')
    return args.some((a) => /^query=\s*(query\b|\{)/.test(a));
  if (args[0] === 'api') return !writes(args);
  return READ_COMMANDS.test(`${args[0]} ${args[1]}`);
}

/** The repository a route or a GraphQL query names: owner and name. */
export const REPO_OF = /(?:^repos\/|repository\(owner:")([^/?"\n]+)(?:\/|",name:")([^/?"\n]+)/m;
