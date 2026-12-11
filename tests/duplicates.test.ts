import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { appendFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import type { MediaFile } from '../shared/types';
import { findDuplicates } from '../electron/core/duplicates';
import { chooseKeeper } from '../electron/core/dates';
import { equalFiles, hashFile } from '../electron/core/files';
import { createPlan, executePlan } from '../electron/core/archive';
import { scanLibrary } from '../electron/core/scanner';
import { readTask } from '../electron/core/storage';

let temporary: string;
before(async () => {
  temporary = await mkdtemp(path.join(os.tmpdir(), 'media-vault-review-'));
});
after(async () => {
  if (
    path.dirname(temporary) === os.tmpdir() &&
    path.basename(temporary).startsWith('media-vault-review-')
  )
    await rm(temporary, { recursive: true });
});
const noop = () => undefined;
async function setup(name: string) {
  const source = path.join(temporary, name, 'source'),
    target = path.join(temporary, name, 'target'),
    data = path.join(temporary, name, 'data');
  await Promise.all([source, target, data].map((folder) => mkdir(folder, { recursive: true })));
  const file = path.join(source, 'photo.jpg');
  await sharp({ create: { width: 40, height: 30, channels: 3, background: '#416c50' } })
    .withExif({ IFD2: { DateTimeOriginal: '2021:06:01 12:30:00' } })
    .jpeg()
    .toFile(file);
  return { source, target, data, file };
}
async function record(file: string, overrides: Partial<MediaFile> = {}): Promise<MediaFile> {
  const info = await stat(file);
  return {
    id: randomUUID(),
    name: path.basename(file),
    path: file,
    root: path.dirname(file),
    relativePath: path.basename(file),
    extension: path.extname(file).slice(1),
    kind: 'image',
    size: info.size,
    mtimeMs: info.mtimeMs,
    birthtimeMs: info.birthtimeMs,
    hash: await hashFile(file),
    date: { value: null, source: 'unknown', confidence: 'unknown' },
    ...overrides,
  };
}
function permutations<T>(values: T[]): T[][] {
  if (!values.length) return [[]];
  return values.flatMap((value, index) =>
    permutations(values.filter((_, position) => position !== index)).map((rest) => [
      value,
      ...rest,
    ]),
  );
}

test('hash collisions or poisoned fingerprints cannot merge unequal bytes', async () => {
  const f = await setup('collision');
  const a = path.join(f.source, 'a.jpg'),
    b = path.join(f.source, 'b.jpg');
  await writeFile(a, '123456');
  await writeFile(b, '654321');
  const first = await record(a);
  const second = await record(b, { hash: first.hash });
  assert.equal((await findDuplicates([first, second])).length, 0);
});
test('empty or missing-fingerprint files are not auto-merged', async () => {
  const f = await setup('empty');
  const a = path.join(f.source, 'a.jpg'),
    b = path.join(f.source, 'b.jpg');
  await writeFile(a, '');
  await writeFile(b, '');
  assert.equal((await findDuplicates([await record(a), await record(b)])).length, 0);
  const original = await record(f.file);
  assert.equal(
    (
      await findDuplicates([
        { ...original, hash: '' },
        { ...original, id: 'other', hash: '' },
      ])
    ).length,
    0,
  );
});
test('read errors while comparing one bucket preserve that entire bucket and continue', async () => {
  const f = await setup('unreadable');
  const original = await record(f.file);
  const missing = { ...original, id: 'missing', path: path.join(f.source, 'gone.jpg') };
  const issues: string[] = [];
  assert.equal(
    (await findDuplicates([original, missing], undefined, (_path, message) => issues.push(message)))
      .length,
    0,
  );
  assert.equal(issues.length, 1);
  assert.match(issues[0], /整组保留/);
});
test('changing EXIF while retaining identical decoded pixels does not qualify as exact duplication', async () => {
  const f = await setup('metadata');
  const a = path.join(f.source, 'a.png'),
    b = path.join(f.source, 'b.png');
  for (const [file, description] of [
    [a, 'Original'],
    [b, 'Edited metadata'],
  ])
    await sharp({ create: { width: 30, height: 20, channels: 3, background: '#aabbcc' } })
      .withExif({ IFD0: { ImageDescription: description } })
      .png()
      .toFile(file);
  assert.deepEqual(await sharp(a).raw().toBuffer(), await sharp(b).raw().toBuffer());
  assert.notEqual(await hashFile(a), await hashFile(b));
  assert.equal((await findDuplicates([await record(a), await record(b)])).length, 0);
});
test('keeper recommendations are invariant under input order for mixed zones and precision', async () => {
  const f = await setup('ordering');
  const base = await record(f.file);
  const files: MediaFile[] = [
    {
      ...base,
      id: 'a',
      path: '/x/a',
      mtimeMs: 300,
      date: {
        value: '2024-01-01T00:00:00',
        confidence: 'capture',
        source: 'EXIF',
        precision: 'second',
        offset: '+09:00',
      },
    },
    {
      ...base,
      id: 'b',
      path: '/x/b',
      mtimeMs: 100,
      date: {
        value: '2023-01-01T00:00:00',
        confidence: 'capture',
        source: 'EXIF',
        precision: 'day',
      },
    },
    {
      ...base,
      id: 'c',
      path: '/x/c',
      root: '/other',
      mtimeMs: 200,
      date: {
        value: '2022-01-01T00:00:00',
        confidence: 'capture',
        source: 'EXIF',
        precision: 'second',
      },
    },
  ];
  assert.deepEqual(
    [...new Set(permutations(files).map((order) => chooseKeeper(order).file.id))],
    ['b'],
  );
  assert.match(chooseKeeper(files).reason, /不可统一比较/);
});
test('unknown capture dates use oldest modification time without promoting it to capture time', async () => {
  const f = await setup('fallback');
  const base = await record(f.file);
  const chosen = chooseKeeper([
    { ...base, id: 'new', mtimeMs: 200 },
    { ...base, id: 'old', mtimeMs: 100 },
  ]);
  assert.equal(chosen.file.id, 'old');
  assert.equal(chosen.file.date.value, null);
  assert.match(chosen.reason, /不作为拍摄日期/);
});
test('target copies with a different filename are reused only after exact verification', async () => {
  const f = await setup('renamed-target');
  const folder = path.join(f.target, '2021', '2021-06');
  await mkdir(folder, { recursive: true });
  const renamed = path.join(folder, 'already-renamed.jpg');
  await copyFile(f.file, renamed);
  const lib = await scanLibrary([f.source], noop);
  const plan = await createPlan(lib, { target: f.target, allowInferred: false });
  assert.equal(plan.items[0].destination, renamed);
  assert.equal(plan.reuseCount, 1);
  assert.equal(plan.bytesToCopy, 0);
  const result = await executePlan(plan, f.data, noop);
  assert.equal(result.items[0].status, 'reused');
  assert.deepEqual(await readdir(folder), ['already-renamed.jpg']);
});
test('a target copy in another month does not silently override an explicit archive date', async () => {
  const f = await setup('different-month');
  const wrong = path.join(f.target, '2020', '2020-01');
  await mkdir(wrong, { recursive: true });
  await copyFile(f.file, path.join(wrong, 'photo.jpg'));
  const plan = await createPlan(await scanLibrary([f.source], noop), {
    target: f.target,
    allowInferred: false,
  });
  assert.match(plan.items[0].destination, /2021[\\/]2021-06/);
  assert.equal(plan.reuseCount, 0);
});
test('collision filenames remain stable across fresh scans with new random IDs', async () => {
  const f = await setup('stable-conflict');
  const folder = path.join(f.target, '2021', '2021-06');
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, 'photo.jpg'), 'unrelated');
  const firstLib = await scanLibrary([f.source], noop);
  const first = await createPlan(firstLib, { target: f.target, allowInferred: false });
  await executePlan(first, f.data, noop);
  const secondLib = await scanLibrary([f.source], noop);
  assert.notEqual(firstLib.files[0].id, secondLib.files[0].id);
  const second = await createPlan(secondLib, { target: f.target, allowInferred: false });
  assert.equal(second.items[0].destination, first.items[0].destination);
  assert.equal((await executePlan(second, f.data, noop)).items[0].status, 'reused');
  assert.equal((await readdir(folder)).length, 2);
});
test('plans record every omitted duplicate and refuse a changed omitted file before copying', async () => {
  const f = await setup('stale-omitted');
  await copyFile(f.file, path.join(f.source, 'copy.jpg'));
  const plan = await createPlan(await scanLibrary([f.source], noop), {
    target: f.target,
    allowInferred: false,
  });
  assert.equal(plan.deduplicated?.length, 1);
  assert.equal(plan.deduplicated![0].destination, plan.items[0].destination);
  const omitted = plan.deduplicated![0];
  const content = await readFile(omitted.source);
  content[content.length - 1] ^= 1;
  await writeFile(omitted.source, content);
  await utimes(omitted.source, new Date(), new Date(omitted.mtimeMs));
  await assert.rejects(executePlan(plan, f.data, noop), /重复项复核失败/);
  assert.deepEqual(await readdir(f.target), []);
  assert.equal((await readTask(f.data, plan.id))?.status, 'partial');
});
test('changes to an omitted copy during execution prevent a success report', async () => {
  const f = await setup('omitted-during-copy');
  await copyFile(f.file, path.join(f.source, 'copy.jpg'));
  const plan = await createPlan(await scanLibrary([f.source], noop), {
    target: f.target,
    allowInferred: false,
  });
  let changed = false;
  const result = await executePlan(plan, f.data, () => {
    if (!changed) {
      changed = true;
      writeFileSync(plan.deduplicated![0].source, 'edited while copying');
    }
  });
  assert.equal(result.status, 'partial');
  assert.match(result.validationError!, /归档后重复项复核失败/);
});
test('duplicate photos with different XMP companions preserve both complete bundles', async () => {
  const f = await setup('companions');
  const second = path.join(f.source, 'other');
  await mkdir(second);
  await copyFile(f.file, path.join(second, 'photo.jpg'));
  await writeFile(path.join(f.source, 'photo.xmp'), '<rating>1</rating>');
  await writeFile(path.join(second, 'photo.xmp'), '<rating>5</rating>');
  const lib = await scanLibrary([f.source], noop);
  assert.equal(lib.duplicates.length, 1);
  assert.equal(lib.duplicates[0].protected, true);
  const plan = await createPlan(lib, { target: f.target, allowInferred: false });
  assert.equal(plan.items.length, 4);
  assert.equal(plan.duplicateCount, 0);
  const result = await executePlan(plan, f.data, noop);
  assert.equal(result.status, 'completed');
  for (const item of result.items)
    assert.equal(await equalFiles(item.source, item.destination), true);
});
test('cancellation still applies to zero-byte hashes and exact comparisons', async () => {
  const f = await setup('abort-empty');
  const empty = path.join(f.source, 'empty.jpg');
  await writeFile(empty, '');
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(hashFile(empty, controller.signal), /取消/);
  await assert.rejects(equalFiles(empty, empty, controller.signal), /取消/);
});
test('legacy plans missing omitted-source snapshots require a fresh preview', async () => {
  const f = await setup('legacy');
  await copyFile(f.file, path.join(f.source, 'copy.jpg'));
  const plan = await createPlan(await scanLibrary([f.source], noop), {
    target: f.target,
    allowInferred: false,
  });
  delete plan.deduplicated;
  await assert.rejects(executePlan(plan, f.data, noop), /旧计划缺少/);
  assert.deepEqual(await readdir(f.target), []);
});
test('files growing during an exact comparison cannot be reported as identical', async () => {
  const f = await setup('growth');
  const a = path.join(f.source, 'a.bin'),
    b = path.join(f.source, 'b.bin');
  await writeFile(a, Buffer.alloc(2 * 1024 * 1024, 7));
  await copyFile(a, b);
  let checks = 0;
  const signal = {
    get aborted() {
      if (++checks === 3) appendFileSync(b, 'new-data');
      return false;
    },
  } as AbortSignal;
  await assert.rejects(equalFiles(a, b, signal), /发生变化/);
});
test('files changing during hashing cannot receive a trusted fingerprint', async () => {
  const f = await setup('hash-growth');
  const file = path.join(f.source, 'a.bin');
  await writeFile(file, Buffer.alloc(2 * 1024 * 1024, 7));
  let checks = 0;
  const signal = {
    get aborted() {
      if (++checks === 3) appendFileSync(file, 'new-data');
      return false;
    },
  } as AbortSignal;
  await assert.rejects(hashFile(file, signal), /发生变化/);
});
test('conflicting companion bundles remain stable across fresh scans', async () => {
  const f = await setup('stable-bundles');
  const nested = path.join(f.source, 'other');
  await mkdir(nested);
  await copyFile(f.file, path.join(nested, 'photo.jpg'));
  await writeFile(path.join(f.source, 'photo.xmp'), 'one');
  await writeFile(path.join(nested, 'photo.xmp'), 'two');
  const first = await createPlan(await scanLibrary([f.source], noop), {
    target: f.target,
    allowInferred: false,
  });
  await executePlan(first, f.data, noop);
  const next = await createPlan(await scanLibrary([f.source], noop), {
    target: f.target,
    allowInferred: false,
  });
  assert.deepEqual(
    next.items.map((item) => item.destination).sort(),
    first.items.map((item) => item.destination).sort(),
  );
  assert.equal(next.reuseCount, 4);
  assert.equal(next.bytesToCopy, 0);
});
