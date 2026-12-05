import { createHash } from 'node:crypto';
import type { Stats } from 'node:fs';
import { lstat, open, realpath, stat, type FileHandle } from 'node:fs/promises';
import path from 'node:path';

export function checkCancelled(signal?: AbortSignal) {
  if (signal?.aborted) throw new Error('操作已取消');
}

export async function hashFile(file: string, signal?: AbortSignal): Promise<string> {
  checkCancelled(signal);
  const hash = createHash('sha256');
  const opened = await openStable(file);
  try {
    const buffer = Buffer.alloc(1024 * 1024);
    for (let offset = 0; offset < opened.info.size;) {
      checkCancelled(signal);
      const length = Math.min(buffer.length, opened.info.size - offset);
      await readFully(opened.handle, buffer, length, offset);
      hash.update(buffer.subarray(0, length));
      offset += length;
    }
    await verifyStable(file, opened.handle, opened.info);
    checkCancelled(signal);
    return hash.digest('hex');
  } finally {
    await opened.handle.close();
  }
}

function sameSnapshot(a: Stats, b: Stats) {
  return (
    a.isFile() &&
    b.isFile() &&
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.size === b.size &&
    a.mtimeMs === b.mtimeMs &&
    a.ctimeMs === b.ctimeMs
  );
}

async function openStable(file: string) {
  const before = await lstat(file);
  if (!before.isFile() || before.isSymbolicLink()) throw new Error('文件不是普通文件或已变为链接');
  const handle = await open(file, 'r');
  try {
    const info = await handle.stat();
    if (!sameSnapshot(before, info)) throw new Error('文件在打开时发生变化，请重新扫描');
    return { handle, info };
  } catch (error) {
    await handle.close();
    throw error;
  }
}

async function verifyStable(file: string, handle: FileHandle, before: Stats) {
  const [after, current] = await Promise.all([handle.stat(), lstat(file)]);
  if (!sameSnapshot(before, after) || !sameSnapshot(after, current) || current.isSymbolicLink())
    throw new Error('文件在读取时发生变化，请重新扫描');
}

async function readFully(handle: FileHandle, buffer: Buffer, length: number, position: number) {
  let read = 0;
  while (read < length) {
    const result = await handle.read(buffer, read, length - read, position + read);
    if (result.bytesRead === 0) throw new Error('文件在读取时被截断，请重新扫描');
    read += result.bytesRead;
  }
}

export async function equalFiles(a: string, b: string, signal?: AbortSignal): Promise<boolean> {
  checkCancelled(signal);
  const left = await openStable(a);
  const right = await openStable(b).catch(async (error) => {
    await left.handle.close();
    throw error;
  });
  try {
    if (left.info.size !== right.info.size) return false;
    const ab = Buffer.alloc(1024 * 1024),
      bb = Buffer.alloc(1024 * 1024);
    let offset = 0;
    while (offset < left.info.size) {
      checkCancelled(signal);
      const length = Math.min(ab.length, left.info.size - offset);
      await Promise.all([
        readFully(left.handle, ab, length, offset),
        readFully(right.handle, bb, length, offset),
      ]);
      if (!ab.subarray(0, length).equals(bb.subarray(0, length))) return false;
      offset += length;
    }
    await Promise.all([
      verifyStable(a, left.handle, left.info),
      verifyStable(b, right.handle, right.info),
    ]);
    checkCancelled(signal);
    return true;
  } finally {
    await Promise.all([left.handle.close(), right.handle.close()]);
  }
}

export function isWithin(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return (
    relative === '' ||
    (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
  );
}

export async function canonicalRoots(roots: string[]): Promise<string[]> {
  const canonical: string[] = [];
  for (const root of roots) {
    const resolved = await realpath(root);
    if (!(await stat(resolved)).isDirectory()) throw new Error('请选择文件夹');
    if (canonical.some((existing) => isWithin(existing, resolved))) continue;
    for (let i = canonical.length - 1; i >= 0; i--)
      if (isWithin(resolved, canonical[i])) canonical.splice(i, 1);
    canonical.push(resolved);
  }
  if (!canonical.length) throw new Error('尚未选择来源文件夹');
  return canonical;
}

export function safeName(name: string): string {
  let safe = name
    .normalize('NFC')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/[. ]+$/g, '');
  if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(safe)) safe = `_${safe}`;
  // Reserve space for extension and collision suffix; truncate by code point.
  if (Array.from(safe).length > 150) {
    const extension = path.extname(safe);
    safe =
      Array.from(safe.slice(0, -extension.length || undefined))
        .slice(0, 120)
        .join('') + extension;
  }
  return safe || '_unnamed';
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
