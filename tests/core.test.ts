import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import type { Library, MediaFile } from '../shared/types';
import {
  archiveMonth,
  captureDate,
  chooseKeeper,
  inferFilenameDate,
  parseWallDate,
} from '../electron/core/dates';
import { equalFiles, hashFile, isWithin, safeName } from '../electron/core/files';
import { createPlan, executePlan } from '../electron/core/archive';
import { scanLibrary } from '../electron/core/scanner';
import { readState, readTask, writeState } from '../electron/core/storage';
import { reconcileLibrary } from '../electron/core/reconcile';

let temp: string;
before(async () => {
  temp = await mkdtemp(path.join(os.tmpdir(), 'media-vault-test-'));
});
after(async () => {
  if (
    temp &&
    path.dirname(temp) === os.tmpdir() &&
    path.basename(temp).startsWith('media-vault-test-')
  )
    await rm(temp, { recursive: true });
});
const noop = () => undefined;
function media(overrides: Partial<MediaFile> = {}): MediaFile {
  return {
    id: 'a',
    path: '/source/a.jpg',
    root: '/source',
    relativePath: 'a.jpg',
    name: 'a.jpg',
    extension: 'jpg',
    kind: 'image',
    size: 10,
    mtimeMs: 0,
    birthtimeMs: 0,
    hash: 'hash',
    date: { value: null, source: 'unknown', confidence: 'unknown' },
    ...overrides,
  };
}
async function fixture(label: string) {
  const folder = path.join(temp, label);
  const source = path.join(folder, 'source');
  const target = path.join(folder, 'target');
  const data = path.join(folder, 'data');
  await Promise.all([
    mkdir(source, { recursive: true }),
    mkdir(target, { recursive: true }),
    mkdir(data, { recursive: true }),
  ]);
  const file = path.join(source, 'photo.jpg');
  await sharp({ create: { width: 32, height: 24, channels: 3, background: '#446644' } })
    .withExif({ IFD2: { DateTimeOriginal: '2021:06:01 12:30:00' } })
    .jpeg()
    .toFile(file);
  return { source, target, data, file };
}

test('calendar validation handles leap years and rejects impossible/future dates', () => {
  assert.equal(parseWallDate('2024:02:29 23:59:59'), '2024-02-29T23:59:59');
  for (const invalid of [
    '2023:02:29 12:00:00',
    '2024-13-01',
    '0000:00:00',
    '2099-01-01',
    '2024-01-01T24:00:00',
  ])
    assert.equal(parseWallDate(invalid), null);
});
test('filename dates remain inferred and unknown dates never acquire invented capture dates', () => {
  assert.equal(inferFilenameDate('IMG_20240203_142500.jpg').confidence, 'inferred');
  assert.equal(inferFilenameDate('photo_1234567890.jpg').value, null);
  assert.equal(archiveMonth(inferFilenameDate('IMG_20240203.jpg'), false), '日期待确认');
  assert.equal(archiveMonth(inferFilenameDate('IMG_20240203.jpg'), true), '2024/2024-02');
});
test('capture date keeps wall-clock and offset without silently converting month', () => {
  const date = captureDate(
    { DateTimeOriginal: '2024:03:01 00:30:00', OffsetTimeOriginal: '+09:00' },
    'x.jpg',
  );
  assert.equal(date.offset, '+09:00');
  assert.equal(archiveMonth(date, false), '2024/2024-03');
});
test('keeper chooses reliable date before older file time and compares zoned instants', () => {
  const a = media({
    id: 'a',
    date: { value: '1990-01-01T00:00:00', source: 'name', confidence: 'inferred' },
  });
  const b = media({
    id: 'b',
    date: { value: '2021-06-01T00:00:00', source: 'EXIF', confidence: 'capture' },
  });
  assert.equal(chooseKeeper([a, b]).file.id, 'b');
  const c = media({
    id: 'c',
    date: {
      value: '2021-06-01T01:00:00',
      offset: '+09:00',
      source: 'EXIF',
      confidence: 'capture',
      precision: 'second',
    },
  });
  const d = media({
    id: 'd',
    date: {
      value: '2021-06-01T00:30:00',
      offset: '+00:00',
      source: 'EXIF',
      confidence: 'capture',
      precision: 'second',
    },
  });
  assert.equal(chooseKeeper([d, c]).file.id, 'c');
});
test('safe names and containment do not allow reserved paths or sibling prefix confusion', () => {
  assert.equal(safeName('CON.jpg'), '_CON.jpg');
  assert.equal(safeName('bad:name?.jpg'), 'bad_name_.jpg');
  assert.equal(isWithin(path.resolve('/test'), path.resolve('/test-sibling')), false);
  assert.equal(isWithin(path.resolve('/test'), path.resolve('/test/a')), true);
});
test('scanner reads actual EXIF, detects disguised JPEG, protects same-stem sidecars', async () => {
  const f = await fixture('scan');
  await copyFile(f.file, path.join(f.source, 'different-name.bin'));
  await writeFile(path.join(f.source, 'photo.xmp'), '<xmp/>');
  await writeFile(path.join(f.source, 'ignore.txt'), 'not media');
  const library = await scanLibrary([f.source, f.source], noop);
  assert.equal(library.files.length, 3);
  assert.equal(library.roots.length, 1);
  assert.equal(
    library.files.find((file) => file.name === 'photo.jpg')?.date.value,
    '2021-06-01T12:30:00',
  );
  assert.equal(library.duplicates.length, 1);
  assert.equal(library.duplicates[0].protected, true);
  assert.equal(library.skipped, 1);
});
test('archive deduplicates byte-identical files, preserves source and is idempotent', async () => {
  const f = await fixture('archive');
  const duplicate = path.join(f.source, 'duplicate.jpg');
  await copyFile(f.file, duplicate);
  const sourceHash = await hashFile(f.file);
  const library = await scanLibrary([f.source], noop);
  const plan = await createPlan(library, { target: f.target, allowInferred: false });
  assert.equal(plan.items.length, 1);
  assert.equal(plan.duplicateCount, 1);
  assert.match(plan.items[0].destination, /2021[\\/]2021-06/);
  const result = await executePlan(plan, f.data, noop);
  assert.equal(result.status, 'completed');
  assert.equal(await hashFile(f.file), sourceHash);
  assert.equal(await hashFile(duplicate), sourceHash);
  const again = await executePlan(
    await createPlan(library, { target: f.target, allowInferred: false }),
    f.data,
    noop,
  );
  assert.equal(again.items[0].status, 'reused');
  assert.equal(await equalFiles(f.file, result.items[0].destination), true);
});
test('same-name different contents never overwrite, including target changes after preview', async () => {
  const f = await fixture('conflicts');
  const library = await scanLibrary([f.source], noop);
  const month = path.join(f.target, '2021', '2021-06');
  await mkdir(month, { recursive: true });
  const existing = path.join(month, 'photo.jpg');
  await writeFile(existing, 'original target');
  const plan = await createPlan(library, { target: f.target, allowInferred: false });
  assert.notEqual(plan.items[0].destination, existing);
  await writeFile(plan.items[0].destination, 'concurrent writer');
  const result = await executePlan(plan, f.data, noop);
  assert.equal(result.status, 'partial');
  assert.equal(await readFile(existing, 'utf8'), 'original target');
  assert.equal(await readFile(plan.items[0].destination, 'utf8'), 'concurrent writer');
});
test('changed source is rejected without emitting a verified target', async () => {
  const f = await fixture('changed');
  const library = await scanLibrary([f.source], noop);
  const plan = await createPlan(library, { target: f.target, allowInferred: false });
  await writeFile(f.file, 'changed');
  const result = await executePlan(plan, f.data, noop);
  assert.equal(result.status, 'partial');
  assert.equal(result.items[0].status, 'failed');
});
test('source-target nesting is rejected in both directions', async () => {
  const f = await fixture('nesting');
  const library = await scanLibrary([f.source], noop);
  await assert.rejects(createPlan(library, { target: f.source, allowInferred: false }), /不能/);
  const nested = path.join(f.source, 'nested');
  await mkdir(nested);
  await assert.rejects(createPlan(library, { target: nested, allowInferred: false }), /不能/);
  await assert.rejects(
    createPlan(library, { target: path.dirname(f.source), allowInferred: false }),
    /不能/,
  );
});
test('cancelled archive is journalled and can resume', async () => {
  const f = await fixture('cancel');
  const library = await scanLibrary([f.source], noop);
  const plan = await createPlan(library, { target: f.target, allowInferred: false });
  const controller = new AbortController();
  controller.abort();
  assert.equal((await executePlan(plan, f.data, noop, controller.signal)).status, 'cancelled');
  const journal = await readTask(f.data, plan.id);
  assert.equal(journal?.status, 'cancelled');
  assert.equal((await executePlan(journal!, f.data, noop)).status, 'completed');
});
test('a target month directory replaced with a junction cannot redirect output', async () => {
  const f = await fixture('junction');
  const library = await scanLibrary([f.source], noop);
  const plan = await createPlan(library, { target: f.target, allowInferred: false });
  const outside = path.join(temp, 'outside-target');
  await mkdir(outside);
  await symlink(
    outside,
    path.join(f.target, '2021'),
    process.platform === 'win32' ? 'junction' : 'dir',
  );
  const result = await executePlan(plan, f.data, noop);
  assert.equal(result.status, 'partial');
  assert.match(result.items[0].error!, /不安全/);
  await assert.rejects(readFile(path.join(outside, '2021-06', 'photo.jpg')), { code: 'ENOENT' });
});
test('rescan preserves explicit dates only for unchanged content', () => {
  const original = media({
    date: { value: '2001-01-01T00:00:00', confidence: 'confirmed', source: 'manual' },
  });
  const lib = (files: MediaFile[]): Library => ({
    id: 'old',
    name: 'test',
    files,
    roots: [],
    scannedAt: '',
    duplicates: [],
    issues: [],
    skipped: 0,
  });
  const same = reconcileLibrary(lib([media({ id: 'new' })]), lib([original]));
  assert.equal(same.files[0].date.confidence, 'confirmed');
  const changed = reconcileLibrary(lib([media({ hash: 'different' })]), lib([original]));
  assert.equal(changed.files[0].date.confidence, 'unknown');
});
test('corrupt persistent state raises an error instead of resetting the library', async () => {
  const data = path.join(temp, 'persistence');
  await mkdir(data);
  await writeState(data, { libraries: [], tasks: [] });
  assert.equal((await readState(data)).libraries.length, 0);
  await writeFile(path.join(data, 'state.json'), '{broken');
  await assert.rejects(readState(data), /不会覆盖/);
  assert.equal(await readFile(path.join(data, 'state.json'), 'utf8'), '{broken');
});
