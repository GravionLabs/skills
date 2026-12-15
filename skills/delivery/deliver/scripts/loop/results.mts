// The results of `/deliver --json` and `/deliver-review --json`: one parser per result, equal to its schema in
// `schema/` (the same examples run against both). No npm dependency: the installed skill has none.

export type WorkerResult = { result: 'pr' | 'question' | 'blocked'; text: string };
export type ReviewVerdict = {
  verdict: 'approve' | 'changes';
  findings: { file: string; summary: string; source: 'PBI' | 'Feature' | 'rubric' }[];
  unmet: string[];
  head: string;
  comment: string;
};

const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const only = (value: Record<string, unknown>, keys: string[]) =>
  Object.keys(value).every((key) => keys.includes(key));

const json = (content: string): unknown => {
  try {
    return JSON.parse(content);
  } catch {
    return undefined;
  }
};

/** The result of the last message of `/deliver --json`, `undefined` for anything the schema refuses. */
export function parseWorkerResult(content: string): WorkerResult | undefined {
  const value = json(content);
  if (!object(value) || !only(value, ['result', 'text'])) return undefined;
  const { result, text: body } = value;
  if (result !== 'pr' && result !== 'question' && result !== 'blocked') return undefined;
  if (!text(body)) return undefined;
  return { result, text: body };
}

const SOURCES = ['PBI', 'Feature', 'rubric'];

/** The verdict of the last message of `/deliver-review --json`, `undefined` for anything the schema refuses. */
export function parseReviewVerdict(content: string): ReviewVerdict | undefined {
  const value = json(content);
  if (!object(value) || !only(value, ['verdict', 'findings', 'unmet', 'head', 'comment']))
    return undefined;
  const { verdict, findings, unmet, head, comment } = value;
  if (verdict !== 'approve' && verdict !== 'changes') return undefined;
  if (!Array.isArray(findings) || !Array.isArray(unmet)) return undefined;
  const valid = findings.every(
    (f) =>
      object(f) &&
      only(f, ['file', 'summary', 'source']) &&
      text(f.file) &&
      text(f.summary) &&
      typeof f.source === 'string' &&
      SOURCES.includes(f.source),
  );
  if (!valid || !unmet.every(text)) return undefined;
  if (typeof head !== 'string' || !/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(head)) return undefined;
  if (!text(comment)) return undefined;
  if ((findings.length + unmet.length === 0) !== (verdict === 'approve')) return undefined;
  return { verdict, findings, unmet, head, comment } as ReviewVerdict;
}
