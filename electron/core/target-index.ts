import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';
import type { MediaFile } from '../../shared/types';
import { checkCancelled, equalFiles, hashFile, isWithin } from './files';

export function targetKey(file: string) {
  return file.normalize('NFC').toLowerCase();
}

// Index only the intended month: a user's corrected archive date must not silently reuse
// an old copy from a different month. Association bundles keep their own naming/layout.
export class TargetIndex {
  private folders = new Map<string, { names: Map<string, string>; sizes: Map<number, string[]> }>();
  private hashes = new Map<string, string>();
  constructor(
    private root: string,
    private signal?: AbortSignal,
  ) {}

  private async folder(directory: string) {
    if (!isWithin(this.root, directory)) throw new Error('目标路径越界');
    if (this.folders.has(directory)) return this.folders.get(directory)!;
    const info = { names: new Map<string, string>(), sizes: new Map<number, string[]>() };
    let current = this.root;
    for (const segment of path.relative(this.root, directory).split(path.sep).filter(Boolean)) {
      current = path.join(current, segment);
      try {
        const stats = await lstat(current);
        if (!stats.isDirectory() || stats.isSymbolicLink())
          throw new Error('目标目录包含不安全的链接或路径冲突');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          this.folders.set(directory, info);
          return info;
        }
        throw error;
      }
    }
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      checkCancelled(this.signal);
      const file = path.join(directory, entry.name);
      info.names.set(targetKey(entry.name), file);
      if (!entry.isFile() || entry.isSymbolicLink() || entry.name.startsWith('.media-vault-'))
        continue;
      const stats = await lstat(file);
      if (stats.isSymbolicLink() || !stats.isFile()) continue;
      const bucket = info.sizes.get(stats.size);
      if (bucket) bucket.push(file);
      else info.sizes.set(stats.size, [file]);
    }
    for (const bucket of info.sizes.values()) bucket.sort();
    this.folders.set(directory, info);
    return info;
  }

  async existing(destination: string) {
    const directory = await this.folder(path.dirname(destination));
    return directory.names.get(targetKey(path.basename(destination)));
  }

  async identical(directory: string, source: MediaFile, reserved: Set<string>) {
    const candidates = (await this.folder(directory)).sizes.get(source.size) ?? [];
    for (const file of candidates) {
      checkCancelled(this.signal);
      if (reserved.has(targetKey(file))) continue;
      let hash = this.hashes.get(file);
      if (!hash) {
        hash = await hashFile(file, this.signal);
        this.hashes.set(file, hash);
      }
      if (hash === source.hash && (await equalFiles(source.path, file, this.signal))) return file;
    }
    return undefined;
  }
}
