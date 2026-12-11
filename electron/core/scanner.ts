import { opendir, open, stat } from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import exifr from 'exifr';
import type { Library, MediaFile, MediaKind, Progress } from '../../shared/types';
import { captureDate, googleTakeoutPhotoDate, inferFilenameDate, parseWallDate } from './dates';
import { canonicalRoots, checkCancelled, errorMessage, hashFile } from './files';
import { findDuplicates } from './duplicates';

const runFile = promisify(execFile);
const images = new Set([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'bmp',
  'tif',
  'tiff',
  'heic',
  'heif',
  'avif',
  'dng',
  'cr2',
  'cr3',
  'nef',
  'arw',
]);
const videos = new Set(['mp4', 'mov', 'm4v', 'mkv', 'avi', 'webm', '3gp', 'mts', 'm2ts', 'insv']);
const sidecars = new Set(['xmp', 'json', 'aae']);
const ignoreDirs = new Set([
  'node_modules',
  '.git',
  '.Trash',
  '.Trashes',
  '$RECYCLE.BIN',
  'System Volume Information',
  '.media-vault-quarantine',
]);
const comparisonName = (name: string) =>
  process.platform === 'win32' ? name.normalize('NFC').toLowerCase() : name.normalize('NFC');

export async function detectKind(file: string): Promise<MediaKind | null> {
  const ext = path.extname(file).slice(1).toLowerCase();
  if (sidecars.has(ext)) return 'sidecar';
  const handle = await open(file, 'r');
  const bytes = Buffer.alloc(32);
  try {
    await handle.read(bytes, 0, 32, 0);
  } finally {
    await handle.close();
  }
  if (
    (bytes[0] === 0xff && bytes[1] === 0xd8) ||
    bytes.subarray(0, 4).equals(Buffer.from([137, 80, 78, 71])) ||
    ['GIF8', 'II*\0', 'MM\0*'].includes(bytes.toString('latin1', 0, 4)) ||
    bytes.toString('ascii', 0, 2) === 'BM'
  )
    return 'image';
  if (bytes.toString('ascii', 0, 4) === 'RIFF') {
    if (bytes.toString('ascii', 8, 12) === 'WEBP') return 'image';
    if (bytes.toString('ascii', 8, 12) === 'AVI ') return 'video';
  }
  if (bytes.toString('ascii', 4, 8) === 'ftyp') {
    const brand = bytes.toString('ascii', 8, 12);
    return /heic|heix|mif1|heif|avif|avis/.test(brand) ? 'image' : 'video';
  }
  if (images.has(ext)) return 'image';
  if (videos.has(ext)) return 'video';
  return null;
}

function associationStem(file: MediaFile) {
  let stem = path.basename(file.name, path.extname(file.name));
  if (file.kind === 'sidecar') {
    stem = stem.replace(/\.supplemental-metadata$/i, '');
    const mediaExtension = path.extname(stem);
    const extension = mediaExtension.slice(1).toLowerCase();
    if (images.has(extension) || videos.has(extension))
      stem = stem.slice(0, -mediaExtension.length);
  }
  return comparisonName(path.join(path.dirname(file.path), stem));
}

export function associate(files: MediaFile[]) {
  const candidates = new Map<string, MediaFile[]>();
  for (const file of files) {
    const key = associationStem(file);
    const members = candidates.get(key);
    if (members) members.push(file);
    else candidates.set(key, [file]);
  }
  for (const [key, members] of candidates) {
    if (members.length < 2 || !members.some((f) => f.kind !== 'sidecar')) continue;
    const groupId = createHash('sha256').update(key).digest('hex').slice(0, 24);
    for (const member of members) member.groupId = groupId;
    // Same-directory stems are conservative protection, not a claim of verified Live Photo IDs.
  }
}

export async function scanLibrary(
  input: string[],
  progress: (p: Progress) => void,
  signal?: AbortSignal,
): Promise<Library> {
  const roots = await canonicalRoots(input);
  const discovered: { file: string; root: string; kind: MediaKind }[] = [];
  const issues: Library['issues'] = [];
  let skipped = 0;
  async function walk(directory: string, root: string) {
    checkCancelled(signal);
    try {
      for await (const entry of await opendir(directory)) {
        checkCancelled(signal);
        const file = path.join(directory, entry.name);
        if (entry.isSymbolicLink()) {
          skipped++;
          continue;
        }
        if (entry.isDirectory()) {
          if (!ignoreDirs.has(entry.name)) await walk(file, root);
          else skipped++;
        } else if (entry.isFile()) {
          try {
            const kind = await detectKind(file);
            if (kind) discovered.push({ file, root, kind });
            else skipped++;
          } catch (error) {
            issues.push({ path: file, message: errorMessage(error) });
          }
          if ((discovered.length + skipped) % 25 === 0)
            progress({
              operation: 'scan',
              phase: '发现文件',
              current: discovered.length,
              total: 0,
              file,
            });
        }
      }
    } catch (error) {
      checkCancelled(signal);
      issues.push({ path: directory, message: errorMessage(error) });
    }
  }
  for (const root of roots) await walk(root, root);
  const sidecarPaths = new Map(
    discovered
      .filter((entry) => entry.kind === 'sidecar')
      .map((entry) => [comparisonName(path.normalize(entry.file)), entry.file]),
  );
  const mediaByStem = new Map<string, number>();
  for (const entry of discovered) {
    if (entry.kind === 'sidecar') continue;
    const stem = comparisonName(
      entry.file.slice(0, entry.file.length - path.extname(entry.file).length),
    );
    mediaByStem.set(stem, (mediaByStem.get(stem) ?? 0) + 1);
  }
  async function takeoutDateFor(file: string): Promise<ReturnType<typeof googleTakeoutPhotoDate>> {
    const extension = path.extname(file);
    const stem = extension ? file.slice(0, -extension.length) : file;
    const candidates = [`${file}.json`, `${file}.supplemental-metadata.json`, `${stem}.json`].map(
      (candidate) => path.normalize(candidate),
    );
    for (const candidate of candidates) {
      const sidecar = sidecarPaths.get(comparisonName(candidate));
      if (!sidecar) continue;
      let handle: Awaited<ReturnType<typeof open>> | undefined;
      try {
        handle = await open(sidecar, 'r');
        const details = await handle.stat();
        const maxBytes = 1024 * 1024;
        if (!details.isFile() || details.size > maxBytes) continue;
        const bytes = Buffer.alloc(Math.min(details.size + 1, maxBytes + 1));
        let length = 0;
        while (length < bytes.length) {
          const result = await handle.read(bytes, length, bytes.length - length, length);
          if (!result.bytesRead) break;
          length += result.bytesRead;
        }
        const after = await handle.stat();
        if (
          length > maxBytes ||
          length !== details.size ||
          after.size !== details.size ||
          after.mtimeMs !== details.mtimeMs
        )
          continue;
        const metadata = JSON.parse(bytes.subarray(0, length).toString('utf8')) as unknown;
        if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) continue;
        const title = (metadata as { title?: unknown }).title;
        if (title !== undefined) {
          if (
            typeof title !== 'string' ||
            comparisonName(title) !== comparisonName(path.basename(file))
          )
            continue;
        } else if (
          comparisonName(candidate) === comparisonName(`${stem}.json`) &&
          (mediaByStem.get(comparisonName(stem)) ?? 0) > 1
        ) {
          continue;
        }
        const date = googleTakeoutPhotoDate(metadata);
        if (date) return date;
      } catch {
        // A malformed sidecar must not make an otherwise usable media file disappear.
      } finally {
        await handle?.close();
      }
    }
    return null;
  }
  const files: MediaFile[] = [];
  let probeAvailable = true;
  for (let index = 0; index < discovered.length; index++) {
    checkCancelled(signal);
    const { file, root, kind } = discovered[index];
    progress({
      operation: 'scan',
      phase: '读取日期与内容指纹',
      current: index,
      total: discovered.length,
      file,
    });
    try {
      const before = await stat(file);
      const item: MediaFile = {
        id: randomUUID(),
        path: file,
        root,
        relativePath: path.relative(root, file),
        name: path.basename(file),
        extension: path.extname(file).slice(1).toLowerCase(),
        kind,
        size: before.size,
        mtimeMs: before.mtimeMs,
        birthtimeMs: before.birthtimeMs,
        hash: '',
        date: inferFilenameDate(path.basename(file)),
      };
      if (kind === 'image') {
        try {
          const metadata =
            (await exifr.parse(file, {
              tiff: true,
              exif: true,
              gps: false,
              reviveValues: false,
            })) ?? {};
          item.date = captureDate(metadata, item.name);
          item.width = metadata.ExifImageWidth ?? metadata.ImageWidth;
          item.height = metadata.ExifImageHeight ?? metadata.ImageHeight;
          item.camera = [metadata.Make, metadata.Model].filter(Boolean).join(' ');
        } catch {
          item.warning = '部分元数据无法读取，原文件仍会保留';
        }
      } else if (kind === 'video' && probeAvailable) {
        try {
          const { stdout } = await runFile(
            'ffprobe',
            ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', file],
            { timeout: 12000, maxBuffer: 2 * 1024 * 1024, windowsHide: true },
          );
          const metadata = JSON.parse(stdout);
          const stream = metadata.streams?.find(
            (s: { codec_type: string }) => s.codec_type === 'video',
          );
          item.width = stream?.width;
          item.height = stream?.height;
          item.duration = Number(metadata.format?.duration) || undefined;
          const appleDate = metadata.format?.tags?.['com.apple.quicktime.creationdate'];
          const creation =
            appleDate ?? metadata.format?.tags?.creation_time ?? stream?.tags?.creation_time;
          const value = parseWallDate(creation);
          if (value) {
            const zone = /([+-]\d{2}:\d{2}|Z)$/.exec(creation)?.[1];
            item.date = {
              value,
              precision: 'second',
              source: appleDate ? 'QuickTime 拍摄字段' : '视频容器创建时间 · 待确认',
              confidence: appleDate && zone ? 'capture' : 'inferred',
              offset: zone === 'Z' ? '+00:00' : zone,
            };
          }
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') probeAvailable = false;
          item.warning = '视频探测不可用，仍可按原文件归档';
        }
      }
      if (
        kind !== 'sidecar' &&
        (item.date.confidence === 'unknown' || item.date.confidence === 'inferred')
      ) {
        const takeoutDate = await takeoutDateFor(file);
        if (takeoutDate) item.date = takeoutDate;
      }
      item.hash = await hashFile(file, signal);
      const after = await stat(file);
      if (before.size !== after.size || before.mtimeMs !== after.mtimeMs)
        throw new Error('文件在扫描时发生变化，请重新扫描');
      files.push(item);
    } catch (error) {
      checkCancelled(signal);
      issues.push({ path: file, message: errorMessage(error) });
    }
  }
  associate(files);
  progress({
    operation: 'scan',
    phase: '精确比较重复文件',
    current: files.length,
    total: discovered.length,
  });
  const duplicates = await findDuplicates(files, signal, (file, message) =>
    issues.push({ path: file, message }),
  );
  return {
    id: randomUUID(),
    name:
      roots.length === 1
        ? path.basename(roots[0])
        : `${path.basename(roots[0])} 等 ${roots.length} 个目录`,
    roots,
    scannedAt: new Date().toISOString(),
    files,
    duplicates,
    issues,
    skipped,
  };
}
