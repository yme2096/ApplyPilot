import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDurableJsonStore } from '../durable-json-store.mjs';

test('serializes concurrent receipt updates without losing confirmations', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'applypilot-store-test-'));
  try {
    const store = createDurableJsonStore(join(dir, 'receipts.json'));
    await Promise.all(Array.from({ length: 50 }, (_, index) => store.update(receipts => {
      receipts[`task-${index}`] = { confirmationId: `confirmation-${index}` };
    })));
    const receipts = await store.read();
    assert.equal(Object.keys(receipts).length, 50);
    assert.equal(receipts['task-49'].confirmationId, 'confirmation-49');
    assert.deepEqual((await readdir(dir)).sort(), ['receipts.json']);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('idempotent receipt update keeps the first durable confirmation', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'applypilot-store-test-'));
  try {
    const store = createDurableJsonStore(join(dir, 'receipts.json'));
    const results = await Promise.all(Array.from({ length: 12 }, () => store.update(receipts => {
      receipts['same-task'] ??= { idempotencyKey: 'same-task', confirmationId: 'first-confirmation' };
      return receipts['same-task'];
    })));
    assert.equal(new Set(results.map(result => result.confirmationId)).size, 1);
    assert.deepEqual(await store.read(), { 'same-task': { idempotencyKey: 'same-task', confirmationId: 'first-confirmation' } });
  } finally { await rm(dir, { recursive: true, force: true }); }
});
