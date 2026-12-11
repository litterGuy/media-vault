import type { MediaDate, MediaFile } from '../../shared/types';

export function parseWallDate(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const normalized = input.trim();
  const match =
    /^(\d{4})[:-](\d{2})[:-](\d{2})(?:[T ](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)?$/.exec(
      normalized,
    );
  if (!match) return null;
  const [, ys, ms, ds, hs = '00', mins = '00', ss = '00'] = match;
  const zone = /(?:Z|([+-]\d{2}:\d{2}))$/.exec(normalized);
  if (zone?.[1]) {
    const [hours, minutes] = zone[1].slice(1).split(':').map(Number);
    if (hours > 14 || minutes > 59 || (hours === 14 && minutes !== 0)) return null;
  }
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

function parseOffset(input: unknown): string | undefined {
  if (typeof input !== 'string') return undefined;
  const match = /^(Z|[+-]\d{2}:\d{2})$/.exec(input.trim());
  if (!match) return undefined;
  if (match[1] === 'Z') return '+00:00';
  const [hours, minutes] = match[1].slice(1).split(':').map(Number);
  return hours <= 14 && minutes <= 59 && !(hours === 14 && minutes !== 0) ? match[1] : undefined;
}

function dateOffset(input: unknown): string | undefined {
  if (typeof input !== 'string') return undefined;
  const match = /(?:^|T|\s)(?:\d{2}:){2}\d{2}(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/.exec(input.trim());
  return parseOffset(match?.[1]);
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
  const raw = metadata.DateTimeOriginal;
  const value = parseWallDate(raw);
  if (value) {
    const offset = parseOffset(metadata.OffsetTimeOriginal) ?? dateOffset(raw);
    const embeddedFraction =
      typeof raw === 'string'
        ? /\.(\d{1,9})(?=(?:Z|[+-]\d{2}:\d{2})?$)/.exec(raw.trim())?.[1]
        : undefined;
    const separateFraction =
      typeof metadata.SubSecTimeOriginal === 'string' &&
      /^\d{1,9}$/.test(metadata.SubSecTimeOriginal)
        ? metadata.SubSecTimeOriginal
        : undefined;
    const fraction = embeddedFraction ?? separateFraction;
    return {
      value: fraction ? `${value}.${fraction}` : value,
      source: 'EXIF 拍摄时间',
      confidence: 'capture',
      precision: fraction ? 'subsecond' : 'second',
      offset,
    };
  }
  return inferFilenameDate(name);
}

/**
 * Google Photos Takeout writes the original media timestamp to a sibling
 * `.json` file. The value is an epoch timestamp in seconds and is explicitly
 * UTC, so retain the UTC offset while keeping the wall-clock representation.
 */
export function googleTakeoutPhotoDate(metadata: unknown): MediaDate | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const photoTaken = (metadata as { photoTakenTime?: unknown }).photoTakenTime;
  if (!photoTaken || typeof photoTaken !== 'object') return null;
  const timestamp = (photoTaken as { timestamp?: unknown }).timestamp;
  if (typeof timestamp !== 'string' && typeof timestamp !== 'number') return null;
  if (typeof timestamp === 'string' && !/^-?\d+$/.test(timestamp)) return null;
  const seconds = typeof timestamp === 'number' ? timestamp : Number(timestamp);
  if (!Number.isSafeInteger(seconds)) return null;
  const instant = new Date(seconds * 1000);
  if (!Number.isFinite(instant.getTime())) return null;
  const parts = [
    instant.getUTCFullYear().toString().padStart(4, '0'),
    (instant.getUTCMonth() + 1).toString().padStart(2, '0'),
    instant.getUTCDate().toString().padStart(2, '0'),
    instant.getUTCHours().toString().padStart(2, '0'),
    instant.getUTCMinutes().toString().padStart(2, '0'),
    instant.getUTCSeconds().toString().padStart(2, '0'),
  ];
  const value = `${parts[0]}-${parts[1]}-${parts[2]}T${parts[3]}:${parts[4]}:${parts[5]}`;
  if (!parseWallDate(value)) return null;
  return {
    value,
    source: 'Google Photos JSON 拍摄时间 · 待确认',
    confidence: 'inferred',
    precision: 'second',
    offset: '+00:00',
  };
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
function compareFractionalSeconds(left: string, right: string) {
  const leftFraction = /\.(\d{1,9})$/.exec(left)?.[1] ?? '';
  const rightFraction = /\.(\d{1,9})$/.exec(right)?.[1] ?? '';
  return leftFraction.padEnd(9, '0').localeCompare(rightFraction.padEnd(9, '0'));
}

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
        : a.date.value!.slice(0, 19).localeCompare(b.date.value!.slice(0, 19));
      if (difference) return difference;
      const fractionalDifference = compareFractionalSeconds(a.date.value!, b.date.value!);
      if (fractionalDifference) return fractionalDifference;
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
