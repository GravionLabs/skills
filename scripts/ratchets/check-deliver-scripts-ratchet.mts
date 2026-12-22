// Ratchet: the lines of skills/delivery/deliver/scripts/, all files together (#1774). The loop was deleted once
// because it had grown to 19,600 lines: above the ceiling a new rule pays with lines (#1894).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import * as path from 'node:path';

// Counted below the working directory.
const DIR = 'skills/delivery/deliver/scripts';
const CEILING = 5700;

function lines(dir: string): number {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .reduce((sum, entry) => {
      const text = readFileSync(path.join(entry.parentPath, entry.name), 'utf8');
      return sum + (text.match(/\n/g)?.length ?? 0) + (text && !text.endsWith('\n') ? 1 : 0);
    }, 0);
}

function main(): number {
  if (!existsSync(DIR)) {
    console.error(`${DIR} does not exist`);
    return 2;
  }
  const count = lines(DIR);
  if (count <= CEILING) return 0;
  console.error(`${DIR}: ${count} lines, the ceiling is ${CEILING}: remove lines`);
  return 1;
}

process.exitCode = main();
