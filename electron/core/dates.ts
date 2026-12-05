import type { MediaDate, MediaFile } from '../../shared/types';

export function parseWallDate(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const match =
    /^(\d{4})[:-](\d{2})[:-](\d{2})(?:[T ](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)?$/.exec(
      input.trim(),
    );
  if (!match) return null;
  const [, ys, ms, ds, hs = '00', mins = '00', ss = '00'] = match;
  const [y, m, d, h, min, s] = [ys, ms, ds, hs, mins, ss].map(Number);
  const date = new Date(Date.UTC(y, m - 1, d, h, min, s));
  if (
    y < 1000 ||
    y > new Date().getFullYear() + 1 ||
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d ||
    h > 23 ||
    min > 59 ||
    s > 59
  )
    return null;
  return `${ys}-${ms}-${ds}T${hs}:${mins}:${ss}`;
}

export function inferFilenameDate(name: string): MediaDate {
  const match =
    /^(?:IMG|VID|PXL|Screenshot|微信图片)[_-]?(\d{4})(\d{2})(\d{2})(?:[_-]?(\d{2})(\d{2})(\d{2}))?(?:\D|$)/i.exec(
      name,
    );
  if (match) {
    const [, y, m, d, h, min, s] = match;
    const value = parseWallDate(`${y}-${m}-${d}T${h ?? '00'}:${min ?? '00'}:${s ?? '00'}`);
    if (value)
      return {
        value,
        source: '文件名日期 · 待确认',
        confidence: 'inferred',
        precision: h ? 'second' : 'day',
      };
  }
  return { value: null, source: '未找到可靠的拍摄日期', confidence: 'unknown' };
}

export function captureDate(metadata: Record<string, unknown>, name: string): MediaDate {
  const value = parseWallDate(metadata.DateTimeOriginal);
  if (value) {
    const rawOffset = metadata.OffsetTimeOriginal;
    const offset =
      typeof rawOffset === 'string' && /^[+-](?:0\d|1[0-4]):[0-5]\d$/.test(rawOffset)
        ? rawOffset
        : undefined;
    return { value, source: 'EXIF 拍摄时间', confidence: 'capture', precision: 'second', offset };
  }
  return inferFilenameDate(name);
}

export function archiveMonth(date: MediaDate, allowInferred: boolean): string {
  if (
    !date.value ||
    date.confidence === 'unknown' ||
    (date.confidence === 'inferred' && !allowInferred)
  )
    return '日期待确认';
  const valid = parseWallDate(date.value);
  return valid ? `${valid.slice(0, 4)}/${valid.slice(0, 7)}` : '日期待确认';
}

const ranks = { confirmed: 0, capture: 1, inferred: 2, unknown: 3 };
export function chooseKeeper(files: MediaFile[]): { file: MediaFile; reason: string } {
  if (!files.length) throw new Error('保留项候选为空');
  const bestRank = files.reduce((best, file) => Math.min(best, ranks[file.date.confidence]), 3);
  const candidates = files.filter((file) => ranks[file.date.confidence] === bestRank);
  const valid = candidates.every((file) => file.date.value && parseWallDate(file.date.value));
  // Decide comparability for the whole cohort. Pairwise fallback to path can make a sort cyclic.
  const allZoned =
    valid &&
    candidates.every(
      (file) =>
        file.date.offset && Number.isFinite(Date.parse(file.date.value! + file.date.offset)),
    );
  const allLocal =
    valid && candidates.every((file) => !file.date.offset && file.root === candidates[0].root);
  const samePrecision = candidates.every(
    (file) => file.date.precision === candidates[0].date.precision,
  );
  const comparable = samePrecision && (allZoned || allLocal);
  candidates.sort((a, b) => {
    if (comparable) {
      const difference = allZoned
        ? Date.parse(a.date.value! + a.date.offset) - Date.parse(b.date.value! + b.date.offset)
        : a.date.value!.localeCompare(b.date.value!);
      if (difference) return difference;
    }
    // Stable fallback is the oldest filesystem modification time, not an invented capture date.
    const at = Number.isFinite(a.mtimeMs) ? a.mtimeMs : Infinity;
    const bt = Number.isFinite(b.mtimeMs) ? b.mtimeMs : Infinity;
    return at - bt || (a.path < b.path ? -1 : a.path > b.path ? 1 : a.id.localeCompare(b.id));
  });
  const file = candidates[0];
  const reason =
    file.date.confidence === 'unknown'
      ? '无可信拍摄日期，按最早修改时间推荐（不作为拍摄日期），并列按路径'
      : !comparable
        ? '优先日期可信等级；时区或精度不可统一比较，按最早修改时间及路径稳定推荐'
        : file.date.confidence === 'inferred'
          ? '优先最早可比较的推测日期；并列取最早修改时间，归档前需确认'
          : '优先已确认/可信日期，取最早可比较时间；并列取最早修改时间';
  return { file, reason };
}
