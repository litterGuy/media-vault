import type { MediaDate } from '../../shared/types';

export function bytes(value: number) {
  if (!value) return '0 B';
  const index = Math.min(3, Math.floor(Math.log(value) / Math.log(1024)));
  return `${(value / 1024 ** index).toFixed(index > 0 ? 1 : 0)} ${['B', 'KB', 'MB', 'GB'][index]}`;
}
export function dateLabel(date: MediaDate) {
  return date.value ? date.value.slice(0, 10).replaceAll('-', '.') : '日期待确认';
}
export function dateTimeLabel(date: MediaDate) {
  if (!date.value) return '日期待确认';
  const datePart = dateLabel(date);
  return date.precision === 'day' ? datePart : `${datePart} ${date.value.slice(11)}`;
}
export function monthKey(date: MediaDate) {
  return date.value?.slice(0, 7) ?? 'unknown';
}
export function monthLabel(key: string) {
  return key === 'unknown' ? '日期待确认' : `${key.slice(0, 4)} 年 ${Number(key.slice(5, 7))} 月`;
}
export function duration(value?: number) {
  return value
    ? `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`
    : '视频';
}
export const confidenceLabel = {
  confirmed: '已确认',
  capture: '拍摄时间',
  inferred: '推测日期',
  unknown: '日期缺失',
};
