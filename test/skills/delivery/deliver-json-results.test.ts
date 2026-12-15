// deliver: the JSON results of --json: schema files and parsers accept and refuse the same examples (#1768).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  parseReviewVerdict,
  parseWorkerResult,
} from '../../../skills/delivery/deliver/scripts/loop/results.mts';
import { parseVerdict } from '../../../skills/delivery/deliver/scripts/review.mts';

const dir = path.resolve(__dirname, '../../../skills/delivery/deliver/schema');
const load = (name: string) => JSON.parse(readFileSync(path.join(dir, name), 'utf8'));

type Schema = Record<string, any>;
const isObject = (v: unknown): v is Record<string, any> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

/** A small validator of the keywords the two schemas use, so the schema files are run without a dependency. */
function valid(schema: Schema, value: unknown): boolean {
  if ('const' in schema && value !== schema.const) return false;
  if (schema.enum && !schema.enum.includes(value)) return false;
  if (schema.type === 'string') {
    if (typeof value !== 'string') return false;
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) return false;
  }
  if (schema.type === 'array' && !Array.isArray(value)) return false;
  if (Array.isArray(value)) {
    if (schema.maxItems !== undefined && value.length > schema.maxItems) return false;
    if (schema.minItems !== undefined && value.length < schema.minItems) return false;
    if (schema.items && !value.every((v) => valid(schema.items, v))) return false;
  }
  if (schema.type === 'object' || schema.properties) {
    if (!isObject(value)) return false;
    if (schema.required?.some((k: string) => !(k in value))) return false;
    if (
      schema.additionalProperties === false &&
      Object.keys(value).some((k) => !(k in schema.properties))
    ) {
      return false;
    }
    for (const [k, sub] of Object.entries<Schema>(schema.properties ?? {})) {
      if (k in value && !valid(sub, value[k])) return false;
    }
  }
  if (schema.oneOf && schema.oneOf.filter((s: Schema) => valid(s, value)).length !== 1)
    return false;
  if (schema.anyOf && !schema.anyOf.some((s: Schema) => valid(s, value))) return false;
  return true;
}

const head = 'a'.repeat(40);
const finding = { file: 'src/a.ts', summary: 'breaks', source: 'PBI' };
const review = (over: Record<string, unknown>) => ({
  verdict: 'changes',
  findings: [finding],
  unmet: [],
  head,
  comment: 'text',
  ...over,
});

describe('deliver --json: worker result', () => {
  const schema = load('worker-result.schema.json');
  const cases: [string, unknown, boolean][] = [
    ['pr', { result: 'pr', text: 'https://example.test/pull/1' }, true],
    ['question', { result: 'question', text: 'Which one?' }, true],
    ['blocked', { result: 'blocked', text: 'workflows permission' }, true],
    ['unknown result', { result: 'done', text: 'x' }, false],
    ['empty text', { result: 'pr', text: ' ' }, false],
    ['missing text', { result: 'pr' }, false],
    ['extra field', { result: 'pr', text: 'x', more: 1 }, false],
    ['array', [], false],
    ['text not a string', { result: 'pr', text: 3 }, false],
  ];
  it.each(cases)('%s: schema and parser agree', (_name, value, ok) => {
    expect(valid(schema, value)).toBe(ok);
    expect(parseWorkerResult(JSON.stringify(value)) !== undefined).toBe(ok);
  });
  it('returns the result and undefined for non-JSON', () => {
    expect(parseWorkerResult('{"result":"pr","text":"u"}')).toEqual({ result: 'pr', text: 'u' });
    expect(parseWorkerResult('result: pr u')).toBeUndefined();
  });
});

describe('deliver-review --json: review verdict', () => {
  const schema = load('review-verdict.schema.json');
  const cases: [string, unknown, boolean][] = [
    ['changes with a finding', review({}), true],
    ['changes with an unmet criterion', review({ findings: [], unmet: ['c'] }), true],
    ['approve', review({ verdict: 'approve', findings: [], unmet: [] }), true],
    ['approve with a finding', review({ verdict: 'approve' }), false],
    [
      'approve with an unmet criterion',
      review({ verdict: 'approve', findings: [], unmet: ['c'] }),
      false,
    ],
    ['changes with neither', review({ findings: [] }), false],
    ['unknown source', review({ findings: [{ ...finding, source: 'me' }] }), false],
    ['finding without file', review({ findings: [{ summary: 's', source: 'PBI' }] }), false],
    ['finding with severity', review({ findings: [{ ...finding, severity: 'blocking' }] }), false],
    ['short head', review({ head: 'abc' }), false],
    ['missing comment', review({ comment: undefined }), false],
    ['unknown verdict', review({ verdict: 'maybe' }), false],
    ['empty unmet text', review({ findings: [], unmet: [''] }), false],
  ];
  it.each(cases)('%s: schema and parser agree', (_name, value, ok) => {
    expect(valid(schema, value)).toBe(ok);
    expect(parseReviewVerdict(JSON.stringify(value)) !== undefined).toBe(ok);
  });
  it('returns undefined for non-JSON', () => {
    expect(parseReviewVerdict('nope')).toBeUndefined();
  });
  it('the verdict file of today is still accepted by parseVerdict', () => {
    const file = JSON.stringify({
      verdict: 'changes',
      findings: [{ severity: 'blocking', file: 'a', summary: 's' }],
      unmet: [],
      head,
    });
    expect(parseVerdict(file)?.verdict).toBe('changes');
  });
});
