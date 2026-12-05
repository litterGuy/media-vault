import { constants } from 'node:fs';
import {
  copyFile,
  link,
  lstat,
  mkdir,
  open,
  realpath,
  stat,
  statfs,
  unlink,
  utimes,
} from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import type {
  ArchiveOptions,
  ArchivePlan,
  DeduplicatedFile,
  Library,
  MediaFile,
  Progress,
} from '../../shared/types';
import { archiveMonth, chooseKeeper } from './dates';
import { checkCancelled, equalFiles, errorMessage, hashFile, isWithin, safeName } from './files';
import { writeTask } from './storage';
import { TargetIndex, targetKey } from './target-index';

async function exists(file: string) {
  try {
    await lstat(file);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

async function assertSource(
  file: { source: string; size: number; mtimeMs: number; hash: string },
  signal?: AbortSignal,
) {
  const info = await lstat(file.source);
  if (
    !info.isFile() ||
    info.isSymbolicLink() ||
    info.size !== file.size ||
    info.mtimeMs !== file.mtimeMs ||
    (await hashFile(file.source, signal)) !== file.hash
  )
    throw new Error('来源文件已变化，请重新扫描并生成计划');
}

export async function validateTarget(roots: string[], target: string): Promise<string> {
  const resolved = await realpath(target);
  if (!(await stat(resolved)).isDirectory()) throw new Error('目标必须是已存在的文件夹');
  for (const root of roots) {
    const source = await realpath(root);
    if (isWithin(source, resolved) || isWithin(resolved, source))
      throw new Error('来源与目标目录不能相同或互相包含，请选择独立的归档目录');
  }
  return resolved;
}

export async function createPlan(
  library: Library,
  options: ArchiveOptions,
  signal?: AbortSignal,
): Promise<ArchivePlan> {
  const target = await validateTarget(library.roots, options.target);
  const skip = new Set<string>();
  const omitted: Omit<DeduplicatedFile, 'destination'>[] = [];
  const byId = new Map(library.files.map((file) => [file.id, file]));
  let savedBytes = 0;
  // Recheck exact duplicates before omitting any source from the output.
  for (const group of library.duplicates.filter((g) => !g.protected)) {
    if (group.fileIds.some((id) => byId.get(id)?.groupId)) continue;
    const keeper = byId.get(group.keeperId);
    if (!keeper) throw new Error('保留项已不存在，请重新扫描');
    if (!group.fileIds.includes(keeper.id)) throw new Error('重复组保留项不正确，请重新扫描');
    await assertSource({ ...keeper, source: keeper.path }, signal);
    for (const id of group.fileIds.filter((id) => id !== keeper.id)) {
      const duplicate = byId.get(id);
      if (
        !duplicate ||
        skip.has(id) ||
        duplicate.size <= 0 ||
        duplicate.kind !== keeper.kind ||
        duplicate.hash !== keeper.hash
      )
        throw new Error('重复组内容或成员不正确，请重新扫描');
      await assertSource({ ...duplicate, source: duplicate.path }, signal);
      if (!(await equalFiles(keeper.path, duplicate.path, signal)))
        throw new Error('重复项内容已变化，请重新扫描');
      skip.add(id);
      savedBytes += duplicate.size;
      omitted.push({
        fileId: duplicate.id,
        source: duplicate.path,
        size: duplicate.size,
        mtimeMs: duplicate.mtimeMs,
        hash: duplicate.hash,
        keeperId: keeper.id,
        reason: group.reason,
      });
    }
  }
  const units = new Map<string, MediaFile[]>();
  for (const file of library.files.filter((f) => !skip.has(f.id))) {
    const key = file.groupId ?? file.id;
    const members = units.get(key);
    if (members) members.push(file);
    else units.set(key, [file]);
  }
  const plan: ArchivePlan = {
    id: randomUUID(),
    libraryId: library.id,
    target,
    createdAt: new Date().toISOString(),
    items: [],
    duplicateCount: skip.size,
    savedBytes,
    uncertainCount: 0,
    totalBytes: 0,
    folders: [],
    deduplicated: [],
    reuseCount: 0,
    reusedBytes: 0,
    bytesToCopy: 0,
    status: 'ready',
  };
  const reserved = new Set<string>();
  const counts = new Map<string, number>();
  const normalize = targetKey;
  const targetIndex = new TargetIndex(target, signal);
  for (const members of units.values()) {
    checkCancelled(signal);
    const primary = chooseKeeper(
      members.filter((f) => f.kind !== 'sidecar').length
        ? members.filter((f) => f.kind !== 'sidecar')
        : members,
    ).file;
    const folder = archiveMonth(primary.date, options.allowInferred);
    if (folder === '日期待确认')
      plan.uncertainCount += members.filter((f) => f.kind !== 'sidecar').length;
    let destinations: string[] = [];
    // Stable content identity, independent of random scan IDs or source enumeration order.
    const unitHash = createHash('sha256')
      .update(
        members
          .map((file) => `${file.kind}:${safeName(file.name)}:${file.hash}`)
          .sort()
          .join('\n'),
      )
      .digest('hex');
    const memberNames: string[] = [];
    const memberKeys = new Set<string>();
    for (const file of members) {
      let name = safeName(file.name);
      for (let attempt = 1; memberKeys.has(normalize(name)); attempt++)
        name = `${file.hash.slice(0, 12)}-${attempt}__${safeName(file.name)}`;
      memberNames.push(name);
      memberKeys.add(normalize(name));
    }
    for (let attempt = 0; ; attempt++) {
      const prefix = attempt ? `${unitHash.slice(0, 12)}${attempt > 1 ? `-${attempt}` : ''}__` : '';
      destinations = memberNames.map((name) => path.join(target, folder, prefix + name));
      let collision = new Set(destinations.map(normalize)).size !== destinations.length;
      for (let index = 0; index < members.length; index++) {
        const destination = destinations[index];
        if (reserved.has(normalize(destination))) {
          collision = true;
          break;
        }
        const existing = await targetIndex.existing(destination);
        if (existing) {
          const info = await lstat(existing);
          if (
            info.isSymbolicLink() ||
            !info.isFile() ||
            !(await equalFiles(members[index].path, existing, signal))
          ) {
            collision = true;
            break;
          }
          destinations[index] = existing;
        }
      }
      if (!collision) break;
      if (attempt > 1000) throw new Error('目标文件名冲突过多，请选择其他目录');
    }
    // Reuse differently named exact copies in the intended month for standalone media only.
    if (members.length === 1 && !members[0].groupId && members[0].kind !== 'sidecar') {
      const identical = await targetIndex.identical(
        path.join(target, folder),
        members[0],
        reserved,
      );
      if (identical) destinations[0] = identical;
    }
    for (let index = 0; index < members.length; index++) {
      const file = members[index];
      await assertSource({ ...file, source: file.path }, signal);
      const reuseExisting = await exists(destinations[index]);
      if (reuseExisting) {
        plan.reuseCount!++;
        plan.reusedBytes! += file.size;
      } else plan.bytesToCopy! += file.size;
      reserved.add(normalize(destinations[index]));
      plan.items.push({
        fileId: file.id,
        source: file.path,
        destination: destinations[index],
        hash: file.hash,
        size: file.size,
        mtimeMs: file.mtimeMs,
        reuseExisting,
        status: 'pending',
      });
      plan.totalBytes += file.size;
    }
    counts.set(folder, (counts.get(folder) ?? 0) + members.length);
  }
  plan.folders = [...counts]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([folder, count]) => ({ path: folder, count }));
  const destinations = new Map(plan.items.map((item) => [item.fileId, item.destination]));
  plan.deduplicated = omitted.map((file) => {
    const destination = destinations.get(file.keeperId);
    if (!destination) throw new Error('重复组交叉或保留项缺失，请重新扫描');
    return { ...file, destination };
  });
  return plan;
}

async function verifyOmitted(plan: ArchivePlan, signal?: AbortSignal, verifyDestinations = false) {
  const items = new Map(plan.items.map((item) => [item.fileId, item]));
  for (const omitted of plan.deduplicated ?? []) {
    checkCancelled(signal);
    await assertSource(omitted, signal);
    const keeper = items.get(omitted.keeperId);
    if (!keeper || !(await equalFiles(omitted.source, keeper.source, signal)))
      throw new Error(`重复副本已变化，不能继续合并，请重新扫描：${omitted.source}`);
    if (verifyDestinations && !(await equalFiles(omitted.source, keeper.destination, signal)))
      throw new Error(`保留项归档内容不一致：${keeper.destination}`);
  }
}

// Inspect each path segment; a changed month folder must never redirect writes via a symlink.
async function safeDirectory(target: string, directory: string) {
  if (!isWithin(target, directory)) throw new Error('目标路径越界');
  let current = target;
  for (const part of path.relative(target, directory).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    try {
      await mkdir(current);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    const info = await lstat(current);
    if (!info.isDirectory() || info.isSymbolicLink() || !isWithin(target, await realpath(current)))
      throw new Error('目标目录包含不安全的链接或路径冲突');
  }
}

export async function executePlan(
  plan: ArchivePlan,
  dataDir: string,
  progress: (p: Progress) => void,
  signal?: AbortSignal,
): Promise<ArchivePlan> {
  if (signal?.aborted) {
    plan.status = 'cancelled';
    await writeTask(dataDir, plan);
    return plan;
  }
  if (plan.duplicateCount > 0 && plan.deduplicated?.length !== plan.duplicateCount) {
    plan.validationError = '此旧计划缺少重复副本核验清单，请重新扫描并生成预览';
    plan.status = 'partial';
    await writeTask(dataDir, plan);
    throw new Error(plan.validationError);
  }
  // A moved/replaced target should require a fresh preview.
  if ((await realpath(plan.target)) !== plan.target)
    throw new Error('目标目录已变化，请重新生成计划');
  // Omitted sources are still part of the plan: editing one must not silently discard a new variant.
  try {
    await verifyOmitted(plan, signal);
  } catch (error) {
    if (signal?.aborted) {
      plan.status = 'cancelled';
      await writeTask(dataDir, plan);
      return plan;
    }
    plan.validationError = `重复项复核失败：${errorMessage(error)}`;
    plan.status = 'partial';
    await writeTask(dataDir, plan);
    throw new Error(plan.validationError);
  }
  delete plan.validationError;
  let pendingBytes = 0,
    largestItem = 0;
  for (const item of plan.items) {
    if (signal?.aborted) {
      plan.status = 'cancelled';
      await writeTask(dataDir, plan);
      return plan;
    }
    if (!(await exists(item.destination))) {
      pendingBytes += item.size;
      largestItem = Math.max(largestItem, item.size);
    }
  }
  const capacity = await statfs(plan.target);
  if (
    Number(capacity.bavail) * Number(capacity.bsize) <
    pendingBytes + largestItem + 8 * 1024 * 1024
  )
    throw new Error('目标磁盘剩余空间不足（需要为校验临时文件保留余量）');
  plan.status = 'running';
  await writeTask(dataDir, plan);
  for (let index = 0; index < plan.items.length; index++) {
    if (signal?.aborted) {
      plan.status = 'cancelled';
      break;
    }
    const item = plan.items[index];
    progress({
      operation: 'archive',
      phase: '复制并校验原件',
      current: index,
      total: plan.items.length,
      file: item.source,
    });
    let temporary: string | undefined;
    try {
      await safeDirectory(plan.target, path.dirname(item.destination));
      await assertSource(item, signal);
      if (await exists(item.destination)) {
        const targetInfo = await lstat(item.destination);
        if (
          !targetInfo.isFile() ||
          targetInfo.isSymbolicLink() ||
          !(await equalFiles(item.source, item.destination, signal))
        )
          throw new Error('目标出现不同内容，已停止此项；请重新生成计划，软件不会覆盖');
        item.status = item.status === 'copied' ? 'copied' : 'reused';
      } else {
        temporary = path.join(
          path.dirname(item.destination),
          `.media-vault-${plan.id}-${index}.partial`,
        );
        // A previous partial is not trusted; do not overwrite it or a newly created file.
        if (await exists(temporary)) temporary += `-${randomUUID()}`;
        await copyFile(item.source, temporary, constants.COPYFILE_EXCL);
        checkCancelled(signal);
        if (
          (await hashFile(temporary, signal)) !== item.hash ||
          !(await equalFiles(item.source, temporary, signal))
        )
          throw new Error('复制后内容校验失败');
        await assertSource(item, signal);
        const handle = await open(temporary, 'r+');
        try {
          await handle.sync();
        } finally {
          await handle.close();
        }
        // A hard link publishes the verified file atomically without replacing an existing path.
        // FAT/exFAT may not support links: exclusive copy is recoverable but not atomic.
        try {
          await link(temporary, item.destination);
        } catch (error) {
          const code = (error as NodeJS.ErrnoException).code;
          if (!['ENOTSUP', 'EOPNOTSUPP', 'EPERM', 'EXDEV', 'EINVAL', 'ENOSYS'].includes(code ?? ''))
            throw error;
          await copyFile(temporary, item.destination, constants.COPYFILE_EXCL);
        }
        if (!(await equalFiles(temporary, item.destination, signal)))
          throw new Error('目标提交后校验失败，保留现场并可重试');
        await utimes(item.destination, new Date(), new Date(item.mtimeMs)).catch(() => undefined);
        item.status = 'copied';
      }
      delete item.error;
    } catch (error) {
      item.status = 'failed';
      item.error = errorMessage(error);
      if (signal?.aborted) plan.status = 'cancelled';
    } finally {
      // Only remove our unique temporary file inside the validated target; never touch a source.
      if (temporary && isWithin(plan.target, temporary))
        await unlink(temporary).catch(() => undefined);
    }
    await writeTask(dataDir, plan);
    if (plan.status === 'cancelled') break;
  }
  if (plan.status !== 'cancelled')
    plan.status = plan.items.some((item) => item.status === 'failed') ? 'partial' : 'completed';
  if (plan.status === 'completed') {
    try {
      await verifyOmitted(plan, signal, true);
    } catch (error) {
      plan.status = signal?.aborted ? 'cancelled' : 'partial';
      plan.validationError = `归档后重复项复核失败：${errorMessage(error)}`;
    }
  }
  await writeTask(dataDir, plan);
  progress({
    operation: 'archive',
    phase: plan.status === 'completed' ? '归档完成' : '任务已停止，可继续',
    current: plan.items.length,
    total: plan.items.length,
  });
  return plan;
}
