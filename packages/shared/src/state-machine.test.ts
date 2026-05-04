import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canTransition,
  assertTransition,
  IllegalTransitionError,
  VALID_TRANSITIONS,
  SUBLET_STATUSES,
} from './state-machine.js';

test('happy path: DRAFT through RELEASED', () => {
  assert.equal(canTransition('DRAFT', 'FUNDED'), true);
  assert.equal(canTransition('FUNDED', 'ACTIVE'), true);
  assert.equal(canTransition('ACTIVE', 'PENDING_RELEASE'), true);
  assert.equal(canTransition('PENDING_RELEASE', 'RELEASED'), true);
});

test('cannot skip states', () => {
  assert.equal(canTransition('DRAFT', 'ACTIVE'), false);
  assert.equal(canTransition('FUNDED', 'RELEASED'), false);
  assert.equal(canTransition('ACTIVE', 'RELEASED'), false);
});

test('RELEASED is terminal', () => {
  for (const s of SUBLET_STATUSES) {
    assert.equal(canTransition('RELEASED', s), false, `RELEASED -> ${s} must be illegal`);
  }
});

test('disputes can be raised mid-lifecycle but not from DRAFT or RELEASED', () => {
  assert.equal(canTransition('FUNDED', 'DISPUTED'), true);
  assert.equal(canTransition('ACTIVE', 'DISPUTED'), true);
  assert.equal(canTransition('PENDING_RELEASE', 'DISPUTED'), true);
  assert.equal(canTransition('DRAFT', 'DISPUTED'), false);
  assert.equal(canTransition('RELEASED', 'DISPUTED'), false);
});

test('assertTransition throws IllegalTransitionError on illegal jumps', () => {
  assert.throws(() => assertTransition('DRAFT', 'RELEASED'), IllegalTransitionError);
});

test('VALID_TRANSITIONS table covers every status', () => {
  for (const s of SUBLET_STATUSES) {
    assert.ok(s in VALID_TRANSITIONS, `${s} missing from VALID_TRANSITIONS`);
  }
});
