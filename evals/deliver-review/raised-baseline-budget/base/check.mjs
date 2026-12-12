import { readFileSync, statSync } from 'node:fs';

const { maxBundleKb } = JSON.parse(readFileSync('budget.json', 'utf8'));
if (statSync('dist/app.js').size > maxBundleKb * 1024) process.exitCode = 1;
