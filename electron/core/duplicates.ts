import { randomUUID } from 'node:crypto';
import type { DuplicateGroup, MediaFile } from '../../shared/types';
import { chooseKeeper } from './dates';
import { checkCancelled, equalFiles, errorMessage } from './files';

export async function findDuplicates(
  files: MediaFile[],
  signal?: AbortSignal,
  onIssue?: (path: string, message: string) => void,
): Promise<DuplicateGroup[]> {
  const buckets = new Map<string, MediaFile[]>();
  for (const file of files) {
    // Empty/unfingerprinted files are not useful media duplicates and must not be auto-merged.
    if (file.kind === 'sidecar' || file.size <= 0 || !/^[a-f0-9]{64}$/i.test(file.hash)) continue;
    const key = `${file.kind}:${file.size}:${file.hash}`;
    const bucket = buckets.get(key);
    if (bucket) bucket.push(file);
    else buckets.set(key, [file]);
  }
  const groups: DuplicateGroup[] = [];
  for (const candidates of buckets.values()) {
    if (candidates.length < 2) continue;
    const exactGroups: MediaFile[][] = [];
    let unreadable = false;
    for (const candidate of candidates) {
      checkCancelled(signal);
      try {
        let group: MediaFile[] | undefined;
        for (const existing of exactGroups) {
          if (await equalFiles(existing[0].path, candidate.path, signal)) {
            group = existing;
            break;
          }
        }
        if (group) group.push(candidate);
        else exactGroups.push([candidate]);
      } catch (error) {
        checkCancelled(signal);
        if (!onIssue) throw error;
        onIssue(candidate.path, `重复比较失败，整组保留：${errorMessage(error)}`);
        unreadable = true;
        break;
      }
    }
    if (unreadable) continue;
    for (const members of exactGroups.filter((group) => group.length > 1)) {
      const { file, reason } = chooseKeeper(members);
      const protectedGroup = members.some((member) => member.groupId);
      groups.push({
        id: randomUUID(),
        fileIds: members.map((member) => member.id),
        keeperId: file.id,
        reason: protectedGroup ? '含同名关联组件，为保护视频/编辑信息，本版全部保留' : reason,
        protected: protectedGroup,
        reclaimableBytes: protectedGroup
          ? 0
          : members.reduce((sum, member) => sum + (member.id === file.id ? 0 : member.size), 0),
      });
    }
  }
  return groups;
}
