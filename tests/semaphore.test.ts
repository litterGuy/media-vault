import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Semaphore } from '../electron/core/semaphore';

test('semaphore keeps queued work within the configured concurrency limit', async () => {
  const semaphore = new Semaphore(2);
  let active = 0;
  let peak = 0;
  const tasks = Array.from({ length: 12 }, (_, index) =>
    semaphore.run(async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, index % 3));
      active--;
      return index;
    }),
  );

  assert.deepEqual(
    await Promise.all(tasks),
    Array.from({ length: 12 }, (_, index) => index),
  );
  assert.equal(peak, 2);
});

test('semaphore rejects an invalid concurrency limit', async () => {
  const semaphore = new Semaphore(0);
  await assert.rejects(
    semaphore.run(async () => 1),
    /至少为 1/,
  );
});
