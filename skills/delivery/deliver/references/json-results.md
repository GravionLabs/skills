# JSON results (`--json`)

With `--json` the last message of the session is one JSON object and nothing else: no prose, no code fence, no `result:` line. A flag decides, not a schema: a session does not see how it was started. Without the flag both skills behave as before (result line, verdict file).

## `/deliver --json`

Schema: `schema/worker-result.schema.json`, parser `parseWorkerResult` in `scripts/loop/results.mts`.

```json
{ "result": "pr", "text": "https://github.com/owner/repo/pull/12" }
```

- `result`: `pr` (open and pushed; `text` is the URL), `question` (unclear criterion or undescribed work; `text` is the question), `blocked` (`text` is the reason).
- `question`: set no label and write no comment on the issue; the caller does both. Open no pull request.
- Everything else of `/deliver` is unchanged.

## `/deliver-review --json`

Schema: `schema/review-verdict.schema.json`, parser `parseReviewVerdict`.

```json
{
  "verdict": "changes",
  "findings": [{ "file": "src/a.ts", "summary": "…", "source": "PBI" }],
  "unmet": ["<acceptance criterion>"],
  "head": "<full sha of the reviewed commit>",
  "comment": "<review text>"
}
```

- `source`: `PBI`, `Feature` or `rubric`. Every finding blocks: no `severity`; notes go into `comment`.
- `approve` has empty `findings` and `unmet`, `changes` at least one entry in one of them.
- The review posts no comment and writes no file: the caller posts `comment`.

## Fix round

`--review-file <path>` holds one of: a verdict of the schema above, a failed check with its log tail, or a conflict with the base. Fix each finding, red check or conflict within the issue's scope.
