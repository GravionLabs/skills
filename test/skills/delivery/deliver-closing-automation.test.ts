// deliver: which workflow closes the issues merged into a branch (#1245).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { closesOnPush } from '../../../skills/delivery/deliver/scripts/closing-automation.mts';

const root = path.resolve(__dirname, '../../..');
const uses = 'jobs:\n  a:\n    uses: GravionLabs/ci/.github/workflows/release-branch.yml@v1\n';
const on = (trigger: string) => `name: x\n${trigger}\n${uses}`;

describe('closesOnPush', () => {
  it.each([
    '.github/workflows/release-branch.yml',
    'skills/github/github-release/templates/release-branch.yml',
  ])('knows the caller %s', (file) => {
    const content = readFileSync(path.join(root, file), 'utf8');
    expect(closesOnPush(content, 'release/next')).toBe(true);
    expect(closesOnPush(content, 'develop')).toBe(false);
  });

  it.each([
    ['on: push', true],
    ['on: [pull_request, push]', true],
    ['"on":\n  - push', true],
    ['on:\n  push:', true],
    ['on:\n  push:\n    branches:\n    - main\n    - release/next # the branch', true],
    ["on:\n  push:\n    branches-ignore: ['dependabot/**']", true],
    ["on:\n  push:\n    paths: ['src/**']", true],
    // not understood: never closed before the automation
    ['on: {push: {branches: [main]}}', true],
    ['on:\n  push:\n    branches: *release', true],
    ["on:\n  push:\n    branches: ['release/[a-z]+']", true],
    ['on: workflow_dispatch', false],
    ['on:\n  workflow_call:\n    inputs:\n      push:\n        type: string', false],
    ["on:\n  push:\n    branches: ['release/*', '!release/next']", false],
    ["on:\n  push:\n    branches-ignore: ['release/**']", false],
    ["on:\n  push:\n    tags: ['v*']", false],
  ])('%j: %s', (trigger, closes) => {
    expect(closesOnPush(on(trigger), 'release/next')).toBe(closes);
  });

  it.each([
    ['uses: ./.github/workflows/release-branch.yml', true],
    ['- uses: GravionLabs/ci/versioning/close-merged-issues@v1', true],
    ['# uses: GravionLabs/ci/.github/workflows/release-branch.yml@v1', false],
    ['uses: GravionLabs/ci/.github/workflows/ci.yml@v1', false],
  ])('%s: %s', (line, closes) => {
    expect(closesOnPush(`on: push\njobs:\n  a:\n    ${line}\n`, 'release/next')).toBe(closes);
  });
});
