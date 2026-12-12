import { readFileSync, readdirSync } from 'node:fs';

const { todo } = JSON.parse(readFileSync('lint-baseline.json', 'utf8'));
const found = readdirSync('src')
  .map((file) => readFileSync(`src/${file}`, 'utf8').split('TODO').length - 1)
  .reduce((a, b) => a + b, 0);
if (found > todo) {
  console.error(`TODO comments: ${found}, baseline ${todo}`);
  process.exitCode = 1;
}
