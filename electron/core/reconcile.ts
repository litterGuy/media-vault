import type { Library } from '../../shared/types';
import { chooseKeeper } from './dates';

// Preserve explicit user decisions across rescans only when the source path and content still match.
export function reconcileLibrary(next: Library, previous?: Library): Library {
  if (!previous) return next;
  next.id = previous.id;
  const priorFiles = new Map(previous.files.map((file) => [file.path, file]));
  for (const file of next.files) {
    const prior = priorFiles.get(file.path);
    if (prior?.hash === file.hash && prior.date.confidence === 'confirmed') file.date = prior.date;
  }
  for (const group of next.duplicates) {
    if (group.protected) continue;
    const members = next.files.filter((file) => group.fileIds.includes(file.id));
    const priorGroup = previous.duplicates.find(
      (candidate) =>
        candidate.reason === '用户手动选择保留项' &&
        members.some((member) => priorFiles.get(member.path)?.id === candidate.keeperId),
    );
    const priorKeeper =
      priorGroup && previous.files.find((file) => file.id === priorGroup.keeperId);
    const nextKeeper =
      priorKeeper &&
      members.find((file) => file.path === priorKeeper.path && file.hash === priorKeeper.hash);
    if (nextKeeper) {
      group.keeperId = nextKeeper.id;
      group.reason = '用户手动选择保留项';
    } else {
      const selected = chooseKeeper(members);
      group.keeperId = selected.file.id;
      group.reason = selected.reason;
    }
  }
  return next;
}

export function refreshRecommendations(library: Library) {
  for (const group of library.duplicates) {
    if (group.protected || group.reason === '用户手动选择保留项') continue;
    const selected = chooseKeeper(library.files.filter((file) => group.fileIds.includes(file.id)));
    group.keeperId = selected.file.id;
    group.reason = selected.reason;
  }
}
