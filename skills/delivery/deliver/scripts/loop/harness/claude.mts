// Claude Code as the harness of a session (#1769): `claude -p` with its stream-json output. The init record names
// the session id; the result record ends the session, with `structured_output` when a schema was given.
import type { Harness, OutputLine } from './index.mts';

type Record = {
  type?: unknown;
  subtype?: unknown;
  session_id?: unknown;
  is_error?: unknown;
  result?: unknown;
  structured_output?: unknown;
};

const record = (line: string): Record | undefined => {
  const text = line.trim();
  if (!text.startsWith('{')) return undefined;
  try {
    const value = JSON.parse(text) as unknown;
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record)
      : undefined;
  } catch {
    return undefined;
  }
};

/**
 * The schema as `--json-schema` takes it (#1772). Claude Code refuses a `$schema` of draft 2020-12 ("no schema with
 * key or ref"), and the API a top-level `oneOf`, `anyOf` or `allOf` ("input_schema does not support oneOf, allOf, or
 * anyOf at the top level"): either ends every session with exit 1 at once. Both are left out; the parsers of
 * `results.mts` check the rules of the combinators.
 */
export function claudeSchema(schema: string): string {
  try {
    const value = JSON.parse(schema) as unknown;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return schema;
    const {
      $schema: _draft,
      oneOf: _one,
      anyOf: _any,
      allOf: _all,
      ...rest
    } = value as { [key: string]: unknown };
    return JSON.stringify(rest);
  } catch {
    return schema;
  }
}

export const claude: Harness = {
  name: 'claude',
  command: ({ prompt, model, effort, schema, deny = [] }) => [
    'claude',
    '-p',
    prompt,
    ...(model ? ['--model', model] : []),
    ...(effort ? ['--effort', effort] : []),
    ...(schema ? ['--json-schema', claudeSchema(schema)] : []),
    '--permission-mode',
    'auto',
    '--output-format',
    'stream-json',
    '--verbose',
    // a wakeup keeps the process alive after the result
    '--disallowedTools',
    'ScheduleWakeup',
    'CronCreate',
    ...deny.map((command) => `Bash(${command}:*)`),
  ],
  read(line: string): OutputLine {
    const value = record(line);
    if (value?.type === 'system' && value.subtype === 'init')
      return typeof value.session_id === 'string' && value.session_id !== ''
        ? { sessionId: value.session_id }
        : {};
    if (value?.type !== 'result') return {};
    if (value.is_error === true)
      return {
        final: {
          error: `the session ended with an error: ${
            typeof value.subtype === 'string' ? value.subtype : JSON.stringify(value.result ?? null)
          }`,
        },
      };
    if (value.structured_output !== undefined && value.structured_output !== null)
      return { final: { content: JSON.stringify(value.structured_output) } };
    if (typeof value.result === 'string') return { final: { content: value.result } };
    return { final: { error: 'the result record holds no result' } };
  },
};
