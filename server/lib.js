import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const STATE_VERSION = 3;
export const DEFAULT_CURRENCY = 'PHP';
export const BODY_LIMIT_BYTES = 6 * 1024 * 1024;

const STATE_ARRAY_KEYS = [
  'groups',
  'expenses',
  'settlements',
  'activity',
  'notifications',
  'paymentIntents',
];

const INTENT_KEYS = [
  'id',
  'groupId',
  'from',
  'to',
  'amount',
  'method',
  'note',
  'checkoutUrl',
];

export function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function createDefaultState() {
  return {
    version: STATE_VERSION,
    groups: [],
    expenses: [],
    settlements: [],
    activity: [],
    notifications: [],
    paymentIntents: [],
    profile: { id: 'local-device', currency: DEFAULT_CURRENCY },
  };
}

export function createEmptyDatabase() {
  return { users: [], states: {}, tokens: {}, intents: {}, groups: {} };
}

export function normalizeDatabase(value) {
  const source = isObject(value) ? value : {};
  return {
    users: Array.isArray(source.users) ? source.users : [],
    states: isObject(source.states) ? source.states : {},
    tokens: isObject(source.tokens) ? source.tokens : {},
    intents: isObject(source.intents) ? source.intents : {},
    groups: isObject(source.groups) ? source.groups : {},
  };
}

// Server-side currency policy: client state can never switch away from PHP.
// This is also useful for phones that cache an older profile object.
export function forceStateCurrency(value) {
  if (!isObject(value)) return value;
  return {
    ...value,
    profile: isObject(value.profile)
      ? { ...value.profile, currency: DEFAULT_CURRENCY }
      : value.profile,
  };
}

export function validateState(value) {
  if (!isObject(value)) {
    return { valid: false, error: 'State must be an object' };
  }
  if (value.version !== STATE_VERSION) {
    return { valid: false, error: 'State version must be 3' };
  }
  for (const key of STATE_ARRAY_KEYS) {
    if (!Array.isArray(value[key])) {
      return { valid: false, error: 'State field ' + key + ' must be an array' };
    }
  }
  if (!isObject(value.profile)) {
    return { valid: false, error: 'State profile must be an object' };
  }
  if (value.profile.currency !== DEFAULT_CURRENCY) {
    return { valid: false, error: 'State currency must be PHP' };
  }

  const state = { ...value };
  for (const key of STATE_ARRAY_KEYS) {
    state[key] = value[key].slice();
  }
  state.profile = { ...value.profile, currency: DEFAULT_CURRENCY };
  return { valid: true, state };
}

export function prepareState(value) {
  const result = validateState(forceStateCurrency(value));
  return result.valid ? result.state : createDefaultState();
}

export function isValidEmail(value) {
  if (typeof value !== 'string') return false;
  const email = value.trim();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function isValidPassword(value) {
  return typeof value === 'string' && value.length >= 8 && value.length <= 128;
}

export function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

export function createPasswordHash(password, salt) {
  if (!isValidPassword(password)) {
    throw new Error('Password must have 8 to 128 characters');
  }
  const useSalt = typeof salt === 'string' && salt ? salt : randomBytes(16).toString('hex');
  return {
    salt: useSalt,
    passwordHash: scryptSync(password, useSalt, 64).toString('hex'),
  };
}

export function verifyPassword(password, salt, expectedHash) {
  if (typeof password !== 'string' || typeof salt !== 'string' || typeof expectedHash !== 'string') {
    return false;
  }
  if (!/^[0-9a-fA-F]{128}$/.test(expectedHash)) {
    scryptSync(password, salt, 64);
    return false;
  }
  const actual = scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  return timingSafeEqual(actual, expected);
}

export function createToken() {
  return randomBytes(32).toString('hex');
}

function defaultsForIntentKey(key) {
  return key === 'amount' ? 0 : '';
}

export function normalizeIntent(input, existing) {
  const source = isObject(input) ? input : {};
  const base = isObject(existing) ? existing : {};
  const result = { ...base, ...source };
  for (const key of INTENT_KEYS) {
    if (!(key in result)) result[key] = defaultsForIntentKey(key);
  }
  if (!result.status) result.status = 'pending';
  return result;
}

export function upsertIntent(intents, input, existingId) {
  const list = Array.isArray(intents) ? intents.slice() : [];
  const source = isObject(input) ? input : {};
  const id = typeof existingId === 'string' && existingId
    ? existingId
    : source.id;
  const index = typeof id === 'string' && id
    ? list.findIndex((item) => isObject(item) && item.id === id)
    : -1;
  const existing = index >= 0 ? list[index] : null;
  const intent = normalizeIntent(source, existing);
  if (index >= 0) list[index] = intent;
  else list.push(intent);
  return list;
}

export function findIntent(intents, id) {
  if (!Array.isArray(intents) || typeof id !== 'string') return null;
  return intents.find((item) => isObject(item) && item.id === id) || null;
}

export function setIntentStatus(intents, id, status, now) {
  const list = Array.isArray(intents) ? intents.slice() : [];
  const timestamp = now || new Date().toISOString();
  const index = list.findIndex((item) => isObject(item) && item.id === id);
  if (index < 0) return { intents: list, intent: null };
  const next = { ...list[index], status };
  if (status === 'paid') next.confirmedAt = timestamp;
  if (status === 'cancelled') next.cancelledAt = timestamp;
  list[index] = next;
  return { intents: list, intent: next };
}

export function toPublicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    avatar: user.avatar || "",
  };
}
