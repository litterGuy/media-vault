import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { runTsx } from './run-tsx.mjs';

const testDirectory = path.join(process.cwd(), 'tests');
const testFiles = (await readdir(testDirectory))
  .filter((file) => file.endsWith('.test.ts'))
  .sort()
  .map((file) => path.join(testDirectory, file));

process.exitCode = await runTsx(['--test', ...testFiles]);
