import * as fs from 'fs';
import * as path from 'path';

export type GhCall = {
  args: string[];
  query?: string;
  variables?: Record<string, any>;
  body?: any;
};

// A fake `gh` on PATH (POSIX sh wrapper around a node handler): it records every call (argv plus the GraphQL body read from
// stdin) as a JSON line and answers with what `handlerSource` returns. The handler is the body of
// `(call, ctx) => data` where call = {args, query, variables, body} (body: the parsed `--input` JSON, also for REST) and ctx.count(key) numbers repeated calls (1, 2, ...).
// Returned `{data}` is wrapped as GraphQL data; `{rest}` is printed as JSON (a string `rest` verbatim, e.g. paginated `--jq` lines); throwing prints the message to stderr and exits 1.
// `{raw, stderr?, exit?}` writes `raw` and `stderr` byte for byte and exits with `exit` (default 0), e.g. the head and body of `gh api -i`.
export function createFakeGh(dir: string, handlerSource: string) {
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  const log = path.join(dir, 'gh-calls.jsonl');
  fs.writeFileSync(
    path.join(dir, 'gh-handler.js'),
    `const fs = require('fs');
const dir = ${JSON.stringify(dir)};
const args = process.argv.slice(2);
let query, variables, body;
if (args.includes('--input')) {
  body = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  query = body.query; variables = body.variables;
}
const call = { args, query, variables, body };
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(call) + '\\n');
const ctx = { count(key) {
  const f = dir + '/count-' + key.replace(/[^a-z0-9]/gi, '_');
  const n = (fs.existsSync(f) ? Number(fs.readFileSync(f, 'utf8')) : 0) + 1;
  fs.writeFileSync(f, String(n)); return n; } };
try {
  const out = (${handlerSource})(call, ctx);
  if (out && out.raw !== undefined) {
    process.stdout.write(out.raw);
    if (out.stderr) process.stderr.write(out.stderr);
    process.exitCode = out.exit ?? 0;
  } else if (out && typeof out.rest === 'string') console.log(out.rest);
  else if (out && out.rest !== undefined) console.log(JSON.stringify(out.rest));
  else console.log(JSON.stringify({ data: out }));
} catch (e) { console.error(String(e.message || e)); process.exit(1); }
`,
  );
  fs.writeFileSync(
    path.join(bin, 'gh'),
    `#!/bin/sh\nexec node ${JSON.stringify(path.join(dir, 'gh-handler.js'))} "$@"\n`,
    { mode: 0o755 },
  );
  return {
    bin,
    // The terminal selectors are blanked so a developer's terminal (poimen, herdr) never leaks into a case. Get-TerminalBackend
    // checks poimen before herdr, so a local POIMEN_TERMINAL_ID+POIMEN_SOCKET would win over a case's own HERDR_ENV=1.
    env: (base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv => ({
      ...base,
      HERDR_ENV: '',
      POIMEN_TERMINAL_ID: '',
      POIMEN_SOCKET: '',
      DELIVER_TERMINAL_BACKEND: '',
      PATH: `${bin}${path.delimiter}${base.PATH ?? ''}`,
    }),
    calls: (): GhCall[] =>
      fs.existsSync(log)
        ? fs
            .readFileSync(log, 'utf8')
            .split('\n')
            .filter(Boolean)
            .map((l) => JSON.parse(l))
        : [],
  };
}
