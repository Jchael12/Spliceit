import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createDefaultState,
  createPasswordHash,
  forceStateCurrency,
  isValidEmail,
  isValidPassword,
  setIntentStatus,
  upsertIntent,
  validateState,
  verifyPassword,
} from './lib.js';

test('validateState accepts v3 state and forces PHP profile currency', () => {
  const state = createDefaultState();
  state.groups.push({ id: 'g1', name: 'Trip' });
  const result = validateState(state);

  assert.equal(result.valid, true);
  assert.equal(result.state.version, 3);
  assert.equal(result.state.groups.length, 1);
  assert.equal(result.state.profile.currency, 'PHP');
  assert.notEqual(result.state.groups, state.groups);
});

test('validateState rejects missing arrays and bad version', () => {
  const bad = createDefaultState();
  delete bad.expenses;
  assert.equal(validateState(bad).valid, false);

  const wrongVersion = createDefaultState();
  wrongVersion.version = 2;
  assert.equal(validateState(wrongVersion).valid, false);
});

test('forceStateCurrency keeps profile object and overwrites currency', () => {
  const forced = forceStateCurrency({
    version: 3,
    profile: { id: 'u1', currency: 'USD', name: 'Mine' },
  });
  assert.equal(forced.profile.currency, 'PHP');
  assert.equal(forced.profile.name, 'Mine');
});

test('verifyPassword accepts matching credentials and rejects wrong ones', () => {
  const credentials = createPasswordHash('secret123');
  assert.equal(verifyPassword('secret123', credentials.salt, credentials.passwordHash), true);
  assert.equal(verifyPassword('secret124', credentials.salt, credentials.passwordHash), false);
  assert.equal(verifyPassword('secret123', 'bad-salt', credentials.passwordHash), false);
});

test('upsertIntent adds pending intent and updates by id', () => {
  const first = upsertIntent([], {
    id: 'i1',
    groupId: 'g1',
    from: 'u1',
    to: 'u2',
    amount: 100,
    method: 'gcash',
    note: 'dinner',
    checkoutUrl: 'https://example.test/i1',
  });
  assert.equal(first.length, 1);
  assert.equal(first[0].status, 'pending');

  const updated = upsertIntent(first, { id: 'i1', status: 'paid' });
  assert.equal(updated.length, 1);
  assert.equal(updated[0].status, 'paid');
  assert.equal(updated[0].amount, 100);
  assert.notEqual(updated, first);
});

test('setIntentStatus adds confirmation and cancellation timestamps', () => {
  const list = [{ id: 'i1', status: 'pending' }];
  const now = '2026-01-01T00:00:00.000Z';
  const paid = setIntentStatus(list, 'i1', 'paid', now);
  assert.equal(paid.intent.status, 'paid');
  assert.equal(paid.intent.confirmedAt, now);

  const cancelled = setIntentStatus(paid.intents, 'i1', 'cancelled', now);
  assert.equal(cancelled.intent.status, 'cancelled');
  assert.equal(cancelled.intent.cancelledAt, now);
  assert.equal(setIntentStatus(list, 'missing', 'paid', now).intent, null);
});

test('isValidPassword rejects short and oversized values', () => {
  assert.equal(isValidPassword('short'), false);
  assert.equal(isValidPassword('eightchr'), true);
  assert.equal(isValidPassword('a'.repeat(128)), true);
  assert.equal(isValidPassword('a'.repeat(129)), false);
  assert.equal(isValidPassword(null), false);
});

test('isValidEmail rejects malformed and oversized addresses', () => {
  assert.equal(isValidEmail('friend@example.test'), true);
  assert.equal(isValidEmail('friend@example'), false);
  assert.equal(isValidEmail(`${'a'.repeat(250)}@example.test`), false);
});

test('legacy version 3 records preserve balances, participants and inline receipts', async () => {
  const {prepareState} = await import('./lib.js');
  const state = createDefaultState();
  state.groups.push({id:'trip', name:'Trip', memberIds:['a','b']});
  state.expenses.push({
    id:'meal', groupId:'trip', amount:125.25, paidBy:'a',
    receipt:{name:'meal.png', dataUrl:'data:image/png;base64,AAAA'},
  });
  state.settlements.push({id:'cash',groupId:'trip',from:'b',to:'a',amount:25,method:'Cash'});
  const restored = prepareState(JSON.parse(JSON.stringify(state)));
  for (const field of ['groups','expenses','settlements']) assert.deepEqual(restored[field],state[field]);
});
