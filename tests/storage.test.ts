import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { atomicJSON } from '../electron/core/storage';

test('failed atomic state replacement removes its temporary file', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'media-vault-storage-'));
  const target = path.join(directory, 'target');
  await mkdir(target);

  try {
    await assert.rejects(atomicJSON(target, { status: 'test' }));
    assert.deepEqual(await readdir(directory), ['target']);
  } finally {
    await rm(directory, { recursive: true });
  }
});
