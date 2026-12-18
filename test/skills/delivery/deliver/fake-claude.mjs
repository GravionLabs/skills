#!/usr/bin/env node
// The `claude` program of the session tests (#1769): prints a Claude Code stream-json session as FAKE_SESSION
// (JSON) says and records its argv and environment in $FAKE_SESSION_DIR/record.json.
// Fields: id (init record), result (text), structured (structured_output), error (is_error), exit, hang, linger,
// child (starts a process that outlives it; its pid goes to child.pid), ignoreTerm (SIGTERM does nothing).
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const scenario = JSON.parse(process.env.FAKE_SESSION ?? '{}');
const dir = process.env.FAKE_SESSION_DIR;
writeFileSync(
  path.join(dir, 'record.json'),
  JSON.stringify({
    argv: process.argv.slice(2),
    tmpdir: process.env.TMPDIR ?? null,
    tmpdirExists: !!process.env.TMPDIR && existsSync(process.env.TMPDIR),
    hidden: Object.keys(process.env).filter((name) => /^DELIVER_(SESSION_TOKEN|APP_)/.test(name)),
    ghWrapper: process.env.DELIVER_GH_WRAPPER ?? null,
  }),
);
if (process.env.TMPDIR) writeFileSync(path.join(process.env.TMPDIR, 'left'), 'x');
if (scenario.ignoreTerm) process.on('SIGTERM', () => {});
if (scenario.child) {
  // like a build a tool call started: it shares the output and outlives the session
  const child = spawn(
    process.execPath,
    ['-e', 'process.on("SIGTERM",()=>{});setInterval(()=>{},1000)'],
    {
      stdio: 'inherit',
    },
  );
  writeFileSync(path.join(dir, 'child.pid'), String(child.pid));
  child.unref();
}
const out = (record) => console.log(JSON.stringify(record));
if (scenario.id) out({ type: 'system', subtype: 'init', session_id: scenario.id });
out({ type: 'assistant', message: { content: [{ type: 'text', text: 'working' }] } });
console.error('a line on stderr');
const forever = () => setInterval(() => {}, 1000);
if (scenario.hang) forever();
else {
  if (scenario.error) out({ type: 'result', subtype: 'error_max_turns', is_error: true });
  else if (scenario.structured !== undefined)
    out({
      type: 'result',
      is_error: false,
      result: 'done',
      structured_output: scenario.structured,
    });
  else if (scenario.result !== undefined)
    out({ type: 'result', is_error: false, result: scenario.result });
  if (scenario.linger) forever();
  else process.exitCode = scenario.exit ?? 0;
}
