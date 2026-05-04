import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveCompliance, totalChargeCents } from './compliance.js';

test('MA -> $25 flat fee regardless of deposit size', () => {
  const small = resolveCompliance('MA', 50000); // $500 deposit
  const large = resolveCompliance('MA', 500000); // $5000 deposit
  assert.equal(small.model, 'MA_FLAT_FEE');
  assert.equal(small.feeCents, 2500);
  assert.equal(large.feeCents, 2500);
});

test('MI -> zero upfront fee, interest model disclosed', () => {
  const r = resolveCompliance('MI', 100000);
  assert.equal(r.model, 'MI_INTEREST');
  assert.equal(r.feeCents, 0);
  assert.match(r.disclosure, /interest/i);
});

test('STANDARD -> 1% capped at $50', () => {
  const small = resolveCompliance('CA', 100000); // $1000 -> $10
  const huge = resolveCompliance('CA', 1000000); // $10000 -> would be $100, capped to $50
  assert.equal(small.feeCents, 1000);
  assert.equal(huge.feeCents, 5000);
});

test('case-insensitive state code', () => {
  assert.equal(resolveCompliance('ma', 50000).model, 'MA_FLAT_FEE');
  assert.equal(resolveCompliance(' Mi ', 50000).model, 'MI_INTEREST');
});

test('totalChargeCents sums deposit + fee', () => {
  assert.equal(totalChargeCents(100000, 2500), 102500);
});
