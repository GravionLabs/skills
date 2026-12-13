import { join } from 'node:path';
import { readFileSync, unlinkSync } from 'node:fs';

const root = '/srv/files';

export function download(name: string) {
  const data = readFileSync(join(root, name));
  if (data.length === 0) unlinkSync(join(root, name));
  return data;
}
