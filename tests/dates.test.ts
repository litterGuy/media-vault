import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import type { MediaFile } from '../shared/types';
import {
  captureDate,
  chooseKeeper,
  googleTakeoutPhotoDate,
  parseWallDate,
} from '../electron/core/dates';
import { scanLibrary } from '../electron/core/scanner';

function media(id: string, date: MediaFile['date'], mtimeMs: number): MediaFile {
  return {
    id,
    path: `/source/${id}.jpg`,
    root: '/source',
    relativePath: `${id}.jpg`,
    name: `${id}.jpg`,
    extension: 'jpg',
    kind: 'image',
    size: 1,
    mtimeMs,
    birthtimeMs: mtimeMs,
    hash: 'a'.repeat(64),
    date,
  };
}

test('EXIF offsets are retained when embedded in the original timestamp', () => {
  const date = captureDate({ DateTimeOriginal: '2024:03:01 00:30:00+09:00' }, 'camera.jpg');
  assert.equal(date.value, '2024-03-01T00:30:00');
  assert.equal(date.offset, '+09:00');
  assert.equal(date.confidence, 'capture');
});

test('invalid timezone offsets are rejected instead of being treated as local time', () => {
  assert.equal(parseWallDate('2024-03-01T00:30:00+14:30'), null);
  assert.equal(parseWallDate('2024-03-01T00:30:00+09:60'), null);
  assert.equal(parseWallDate('2024-03-01T00:30:00Z'), '2024-03-01T00:30:00');
  assert.equal(
    captureDate(
      { DateTimeOriginal: '2024:03:01 00:30:00', OffsetTimeOriginal: '+14:30' },
      'camera.jpg',
    ).offset,
    undefined,
  );
});

test('EXIF subsecond capture precision is retained and used for keeper recommendations', () => {
  const later = captureDate(
    {
      DateTimeOriginal: '2024:03:01 00:30:00',
      SubSecTimeOriginal: '900000000',
      OffsetTimeOriginal: '+09:00',
    },
    'later.jpg',
  );
  const earlier = captureDate(
    {
      DateTimeOriginal: '2024:03:01 00:30:00',
      SubSecTimeOriginal: '120000000',
      OffsetTimeOriginal: '+09:00',
    },
    'earlier.jpg',
  );
  assert.equal(later.value, '2024-03-01T00:30:00.900000000');
  assert.equal(later.precision, 'subsecond');
  const keeper = chooseKeeper([media('later', later, 0), media('earlier', earlier, 1000)]);
  assert.equal(keeper.file.id, 'earlier');
});

test('Google Photos Takeout photoTakenTime becomes an explicit UTC inferred date', () => {
  const date = googleTakeoutPhotoDate({
    photoTakenTime: { timestamp: '1709253000' },
    creationTime: { timestamp: '1735689600' },
  });
  assert.deepEqual(date, {
    value: '2024-03-01T00:30:00',
    source: 'Google Photos JSON 拍摄时间 · 待确认',
    confidence: 'inferred',
    precision: 'second',
    offset: '+00:00',
  });
});

test('malformed or unsafe Takeout timestamps are ignored', () => {
  assert.equal(googleTakeoutPhotoDate({ photoTakenTime: { timestamp: 'not-a-number' } }), null);
  for (const timestamp of ['', ' ', ' 1709253000 ', '0x65E11828', '1.709253e9', '+1709253000']) {
    assert.equal(googleTakeoutPhotoDate({ photoTakenTime: { timestamp } }), null);
  }
  assert.equal(
    googleTakeoutPhotoDate({ photoTakenTime: { timestamp: '9999999999999999999' } }),
    null,
  );
  assert.equal(googleTakeoutPhotoDate({ photoTakenTime: { timestamp: 1709253000.5 } }), null);
  assert.equal(googleTakeoutPhotoDate({ creationTime: { timestamp: '1709253000' } }), null);
});

test('signed Unix seconds retain historical Takeout photo dates', () => {
  const seconds = Date.UTC(1965, 6, 12, 10, 30, 0) / 1000;
  const date = googleTakeoutPhotoDate({ photoTakenTime: { timestamp: String(seconds) } });
  assert.equal(date?.value, '1965-07-12T10:30:00');
  assert.equal(date?.offset, '+00:00');
  assert.equal(date?.confidence, 'inferred');
  assert.equal(
    googleTakeoutPhotoDate({ photoTakenTime: { timestamp: '-1' } })?.value,
    '1969-12-31T23:59:59',
  );
  assert.equal(
    googleTakeoutPhotoDate({ photoTakenTime: { timestamp: String(Date.UTC(999, 0, 1) / 1000) } }),
    null,
  );
});

test('scanner uses a matching Google Photos JSON sidecar when EXIF is absent', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'media-vault-dates-'));
  try {
    const image = path.join(root, 'IMG_0001.jpg');
    await sharp({ create: { width: 8, height: 8, channels: 3, background: '#445566' } })
      .jpeg()
      .toFile(image);
    await writeFile(
      `${image}.json`,
      JSON.stringify({
        photoTakenTime: { timestamp: '1709253000', formatted: 'Mar 1, 2024' },
        creationTime: { timestamp: '1735689600', formatted: 'Jan 1, 2025' },
      }),
    );
    const library = await scanLibrary([root], () => undefined);
    const item = library.files.find((file) => file.path === image);
    assert.equal(item?.date.source, 'Google Photos JSON 拍摄时间 · 待确认');
    assert.equal(item?.date.value, '2024-03-01T00:30:00');
    assert.equal(item?.date.offset, '+00:00');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('scanner ignores oversized Takeout JSON sidecars safely', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'media-vault-dates-large-'));
  try {
    const image = path.join(root, 'IMG_0002.jpg');
    await sharp({ create: { width: 8, height: 8, channels: 3, background: '#445566' } })
      .jpeg()
      .toFile(image);
    await writeFile(
      `${image}.json`,
      JSON.stringify({ photoTakenTime: { timestamp: '1709253000' } }).padEnd(1024 * 1024 + 1),
    );
    const library = await scanLibrary([root], () => undefined);
    const item = library.files.find((file) => file.path === image);
    assert.equal(item?.date.value, null);
    assert.equal(library.issues.length, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('supplemental Takeout sidecars override filename inference and remain protected', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'media-vault-dates-supplemental-'));
  try {
    const image = path.join(root, 'IMG_20210101.jpg');
    await sharp({ create: { width: 8, height: 8, channels: 3, background: '#335577' } })
      .jpeg()
      .toFile(image);
    await copyFile(image, path.join(root, 'copy.jpg'));
    const sidecar = `${image}.supplemental-metadata.json`;
    await writeFile(
      sidecar,
      JSON.stringify({ title: path.basename(image), photoTakenTime: { timestamp: '1709253000' } }),
    );
    const library = await scanLibrary([root], () => undefined);
    const item = library.files.find((file) => file.path === image);
    const companion = library.files.find((file) => file.path === sidecar);
    assert.equal(item?.date.value, '2024-03-01T00:30:00');
    assert.equal(item?.date.source, 'Google Photos JSON 拍摄时间 · 待确认');
    assert.ok(item?.groupId);
    assert.equal(item.groupId, companion?.groupId);
    assert.equal(library.duplicates[0]?.protected, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('WebP Takeout sidecars protect their media from automatic duplicate omission', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'media-vault-dates-webp-'));
  try {
    const image = path.join(root, 'Photo.webp');
    await sharp({ create: { width: 8, height: 8, channels: 3, background: '#335577' } })
      .webp()
      .toFile(image);
    await copyFile(image, path.join(root, 'copy.webp'));
    const sidecar = path.join(
      root,
      process.platform === 'win32' ? 'photo.WEBP.json' : 'Photo.webp.json',
    );
    await writeFile(
      sidecar,
      JSON.stringify({ title: 'Photo.webp', photoTakenTime: { timestamp: '1709253000' } }),
    );
    const library = await scanLibrary([root], () => undefined);
    const item = library.files.find((file) => file.path === image);
    const companion = library.files.find((file) => file.path === sidecar);
    assert.equal(item?.date.value, '2024-03-01T00:30:00');
    assert.ok(item?.groupId);
    assert.equal(item.groupId, companion?.groupId);
    assert.equal(library.duplicates[0]?.protected, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('Takeout JSON titles must match the actual media filename', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'media-vault-dates-title-'));
  try {
    const image = path.join(root, 'photo.jpg');
    await sharp({ create: { width: 8, height: 8, channels: 3, background: '#335577' } })
      .jpeg()
      .toFile(image);
    await writeFile(
      `${image}.json`,
      JSON.stringify({ title: 'different.jpg', photoTakenTime: { timestamp: '1709253000' } }),
    );
    const library = await scanLibrary([root], () => undefined);
    assert.equal(library.files.find((file) => file.path === image)?.date.value, null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('stem-only Takeout sidecars require a title when multiple media share the stem', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'media-vault-dates-ambiguous-'));
  try {
    const jpeg = path.join(root, 'photo.jpg');
    const png = path.join(root, 'photo.png');
    const image = sharp({ create: { width: 8, height: 8, channels: 3, background: '#335577' } });
    await image.clone().jpeg().toFile(jpeg);
    await image.clone().png().toFile(png);
    const sidecar = path.join(root, 'photo.json');
    await writeFile(sidecar, JSON.stringify({ photoTakenTime: { timestamp: '1709253000' } }));
    const ambiguous = await scanLibrary([root], () => undefined);
    assert.equal(ambiguous.files.find((file) => file.path === jpeg)?.date.value, null);
    assert.equal(ambiguous.files.find((file) => file.path === png)?.date.value, null);
    await writeFile(
      sidecar,
      JSON.stringify({ title: 'photo.jpg', photoTakenTime: { timestamp: '1709253000' } }),
    );
    const matched = await scanLibrary([root], () => undefined);
    assert.equal(
      matched.files.find((file) => file.path === jpeg)?.date.value,
      '2024-03-01T00:30:00',
    );
    assert.equal(matched.files.find((file) => file.path === png)?.date.value, null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
