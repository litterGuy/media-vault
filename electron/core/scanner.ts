import { opendir, open, stat } from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import exifr from 'exifr';
import type { Library, MediaFile, MediaKind, Progress } from '../../shared/types';
import { captureDate, inferFilenameDate, parseWallDate } from './dates';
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
  if (file.kind === 'sidecar')
    stem = stem
      .replace(/\.supplemental-metadata$/i, '')
      .replace(/\.(?:jpe?g|heic|png|mov|mp4)$/i, '');
  return path.join(path.dirname(file.path), stem).normalize('NFC');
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
