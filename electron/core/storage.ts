import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { AppState, ArchivePlan } from '../../shared/types';

export async function atomicJSON(file: string, value: unknown) {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(value), { encoding: 'utf8', flag: 'wx' });
    await rename(temporary, file);
  } catch (error) {
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
}

export async function readState(dataDir: string): Promise<AppState> {
  try {
    const parsed = JSON.parse(await readFile(path.join(dataDir, 'state.json'), 'utf8')) as AppState;
    if (!Array.isArray(parsed.libraries) || !Array.isArray(parsed.tasks))
      throw new Error('媒体库索引格式不正确');
    return parsed;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { libraries: [], tasks: [] };
    throw new Error('无法读取本地索引，请保留 state.json 并检查文件；软件不会覆盖损坏的索引。', {
      cause: error,
    });
  }
}

export function writeState(dataDir: string, state: AppState) {
  return atomicJSON(path.join(dataDir, 'state.json'), state);
}
export function taskPath(dataDir: string, id: string) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('无效任务编号');
  return path.join(dataDir, 'tasks', `${id}.json`);
}
export function writeTask(dataDir: string, plan: ArchivePlan) {
  return atomicJSON(taskPath(dataDir, plan.id), plan);
}
export async function readTask(dataDir: string, id: string): Promise<ArchivePlan | null> {
  try {
    return JSON.parse(await readFile(taskPath(dataDir, id), 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}
