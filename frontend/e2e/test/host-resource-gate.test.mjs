import test from 'node:test';
import assert from 'node:assert/strict';
import { createHostResourceGate } from '../host-resource-gate.mjs';

test('fails closed below pause threshold and uses recovery hysteresis', () => {
  let free = 1700;
  const published = [];
  const gate = createHostResourceGate({ readFreeMiB: () => free, publish: value => published.push(value) });
  assert.equal(gate.refresh(), 'CRITICAL');
  free = 2000;
  assert.equal(gate.refresh(), 'CRITICAL');
  free = 2304;
  assert.equal(gate.refresh(), 'NORMAL');
  free = 1791;
  assert.equal(gate.refresh(), 'CRITICAL');
  assert.deepEqual(published, ['CRITICAL', 'CRITICAL', 'NORMAL', 'CRITICAL']);
});

test('forced test pause cannot force NORMAL while host memory is unsafe', () => {
  let free = 1800;
  const gate = createHostResourceGate({ readFreeMiB: () => free, publish: () => {} });
  assert.equal(gate.forceCritical(), 'CRITICAL');
  free = 1700;
  assert.equal(gate.releaseCritical(), 'CRITICAL');
  free = 2400;
  assert.equal(gate.releaseCritical(), 'NORMAL');
});

test('unreadable host memory fails closed', () => {
  const gate = createHostResourceGate({ readFreeMiB: () => { throw new Error('unavailable'); }, publish: () => {} });
  assert.equal(gate.refresh(), 'CRITICAL');
});
