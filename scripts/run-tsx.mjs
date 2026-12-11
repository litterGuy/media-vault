import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export async function runTsx(args) {
  const root = process.cwd();
  const temporaryDirectory = path.join(root, '.local', 'test-tmp');
  await mkdir(temporaryDirectory, { recursive: true });

  const environment = {
    ...process.env,
    TEMP: temporaryDirectory,
    TMP: temporaryDirectory,
    TMPDIR: temporaryDirectory,
  };
  const runner = spawn(
    process.execPath,
    [path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'), ...args],
    { cwd: root, env: environment, stdio: 'inherit' },
  );

  return await new Promise((resolve) => {
    runner.once('error', (error) => {
      console.error(error);
      resolve(1);
    });
    runner.once('exit', (code) => resolve(code ?? 1));
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (!process.argv[2]) throw new Error('请提供要运行的 TypeScript 文件');
  process.exitCode = await runTsx(process.argv.slice(2));
}
