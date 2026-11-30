import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

import {
  BODY_LIMIT_BYTES,
  createDefaultState,
  createEmptyDatabase,
  createPasswordHash,
  createToken,
  findIntent,
  forceStateCurrency,
  isObject,
  isValidEmail,
  isValidPassword,
  normalizeDatabase,
  normalizeEmail,
  prepareState,
  setIntentStatus,
  toPublicUser,
  upsertIntent,
  validateState,
  verifyPassword,
} from './lib.js';

const HOST = '0.0.0.0';
const PORT = 8787;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const CONFIGURED_WEBHOOK_SECRET = process.env.PAYMENT_WEBHOOK_SECRET;

if (IS_PRODUCTION && !CONFIGURED_WEBHOOK_SECRET) {
  console.error('PAYMENT_WEBHOOK_SECRET is required in production.');
  process.exit(1);
}

// Dev uses a random secret each start, so LAN clients cannot forge callbacks.
const WEBHOOK_SECRET = CONFIGURED_WEBHOOK_SECRET || randomBytes(32).toString('hex');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(HERE, 'data');
const DB_FILE = path.join(DATA_DIR, 'splitink.json');

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization,x-payment-signature',
  'Access-Control-Max-Age': '86400',
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function writeDatabase(value) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = path.join(
    DATA_DIR,
    'splitink.' + process.pid + '.' + randomBytes(6).toString('hex') + '.tmp',
  );
  try {
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
    fs.renameSync(tmp, DB_FILE);
  } catch (error) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // Nothing to clean up.
    }
    throw error;
  }
}

function loadDatabase() {
  fs.mkdirSync(DATA_DIR, { recursive: true });

  let raw;
  try {
    raw = fs.readFileSync(DB_FILE, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const empty = createEmptyDatabase();
    writeDatabase(empty);
    return empty;
  }

  try {
    return normalizeDatabase(JSON.parse(raw));
  } catch {
    const quarantine = path.join(
      DATA_DIR,
      `splitink.corrupt.${Date.now()}.json`,
    );
    try {
      fs.renameSync(DB_FILE, quarantine);
      console.error(`Corrupt database moved to ${quarantine}`);
    } catch {
      // A missing file after rename is fine; empty state is still safe.
    }
    const empty = createEmptyDatabase();
    writeDatabase(empty);
    return empty;
  }
}

let db = loadDatabase();

function commit(mutator) {
  const next = {
    users: db.users.slice(),
    states: { ...db.states },
    tokens: { ...db.tokens },
    intents: {},
  };
  for (const [userId, intents] of Object.entries(db.intents)) {
    next.intents[userId] = Array.isArray(intents) ? intents.slice() : [];
  }
  const result = mutator(next);
  writeDatabase(next);
  db = next;
  return result;
}

function send(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload));
  res.writeHead(status, {
    ...CORS_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;

    req.on('data', (chunk) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > BODY_LIMIT_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) {
        reject(new HttpError(413, 'Request body too large'));
        return;
      }
      resolve(Buffer.concat(chunks));
    });
    req.on('error', reject);
  });
}

function parseJson(raw) {
  if (!raw.length) return {};
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    throw new HttpError(400, 'Invalid JSON body');
  }
}

function requireUser(req) {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return null;
  const token = match[1].trim();
  if (!Object.prototype.hasOwnProperty.call(db.tokens, token)) return null;
  const userId = db.tokens[token];
  return db.users.find((user) => user.id === userId) || null;
}

function requireAuth(req) {
  const user = requireUser(req);
  if (!user) throw new HttpError(401, 'Unauthorized');
  return user;
}

function signatureMatches(raw, provided, secret) {
  const expected = createHmac('sha256', secret).update(raw).digest('hex');
  let value = Array.isArray(provided) ? provided[0] : provided;
  if (typeof value !== 'string') return false;
  value = value.trim();
  if (value.toLowerCase().startsWith('sha256=')) value = value.slice(7);
  if (!/^[0-9a-fA-F]{64}$/.test(value)) return false;
  return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(value, 'hex'));
}

function mapWebhookStatus(value) {
  const status = String(value || '').toLowerCase();
  if (['paid', 'completed', 'complete', 'success', 'succeeded'].includes(status)) return 'paid';
  if (['cancelled', 'canceled', 'failed', 'expired'].includes(status)) return 'cancelled';
  return null;
}

async function handleRegister(req, res) {
  const body = parseJson(await readBody(req));
  const email = normalizeEmail(body.email);
  if (!isValidEmail(email)) throw new HttpError(400, 'Invalid email');
  if (!isValidPassword(body.password)) {
    throw new HttpError(400, 'Password must have at least 6 characters');
  }
  if (typeof body.name !== 'string' || !body.name.trim()) {
    throw new HttpError(400, 'Name is required');
  }
  if (db.users.some((user) => user.email === email)) {
    throw new HttpError(409, 'Email already registered');
  }

  const credentials = createPasswordHash(body.password);
  const user = {
    id: randomUUID(),
    email,
    name: body.name.trim(),
    salt: credentials.salt,
    passwordHash: credentials.passwordHash,
    createdAt: new Date().toISOString(),
  };
  const token = createToken();
  const state = prepareState(body.state);

  commit((next) => {
    next.users.push(user);
    next.states[user.id] = state;
    next.intents[user.id] = [];
    next.tokens[token] = user.id;
  });

  send(res, 200, { token, user: toPublicUser(user), state });
}

async function handleLogin(req, res) {
  const body = parseJson(await readBody(req));
  const email = normalizeEmail(body.email);
  const user = db.users.find((item) => item.email === email);
  if (!user || !verifyPassword(body.password, user.salt, user.passwordHash)) {
    throw new HttpError(401, 'Invalid email or password');
  }

  const token = createToken();
  const state = prepareState(db.states[user.id]);
  commit((next) => {
    next.tokens[token] = user.id;
    next.states[user.id] = state;
    if (!Array.isArray(next.intents[user.id])) next.intents[user.id] = [];
  });

  send(res, 200, { token, user: toPublicUser(user), state });
}

async function handlePutState(req, res, user) {
  const body = parseJson(await readBody(req));
  const candidate = isObject(body) && Object.prototype.hasOwnProperty.call(body, 'state')
    ? body.state
    : body;
  const result = validateState(forceStateCurrency(candidate));
  if (!result.valid) throw new HttpError(400, result.error);
  commit((next) => {
    next.states[user.id] = result.state;
  });
  send(res, 200, { ok: true, state: result.state });
}

async function handleCreateIntent(req, res, user) {
  const body = parseJson(await readBody(req));
  const source = isObject(body) && isObject(body.intent) ? body.intent : body;
  // Clients may request a payment. Only the server may confirm one.
  const input = {};
  for (const key of ['id', 'groupId', 'from', 'to', 'amount', 'method', 'note', 'checkoutUrl', 'reference']) {
    if (isObject(source) && source[key] !== undefined) input[key] = source[key];
  }
  if (!input.id) input.id = randomUUID();
  if (!input.reference) input.reference = `SPI-${input.id}`;
  input.status = 'pending';
  input.createdAt = isObject(source) && source.createdAt
    ? source.createdAt
    : new Date().toISOString();
  input.confirmedAt = null;
  input.cancelledAt = null;
  input.settlementId = null;

  let intent = null;
  commit((next) => {
    const current = Array.isArray(next.intents[user.id]) ? next.intents[user.id] : [];
    const existing = findIntent(current, input.id);
    if (existing) {
      intent = existing;
      return;
    }
    const updated = upsertIntent(current, input);
    next.intents[user.id] = updated;
    intent = findIntent(updated, input.id);
  });

  send(res, 200, { intent, demo: true });
}

function handleConfirmIntent(res, user, id) {
  let intent = null;
  commit((next) => {
    const current = Array.isArray(next.intents[user.id]) ? next.intents[user.id] : [];
    const result = setIntentStatus(current, id, 'paid', new Date().toISOString());
    if (!result.intent) throw new HttpError(404, 'Intent not found');
    next.intents[user.id] = result.intents;
    intent = result.intent;
  });
  send(res, 200, { intent, demo: true });
}

async function handleWebhook(req, res) {
  const raw = await readBody(req);
  if (!signatureMatches(raw, req.headers['x-payment-signature'], WEBHOOK_SECRET)) {
    throw new HttpError(401, 'Invalid webhook signature');
  }

  const payload = parseJson(raw);
  const status = mapWebhookStatus(payload.status);
  if (!status) throw new HttpError(400, 'Unsupported webhook status');

  const references = [payload.reference, payload.id].filter((value) => typeof value === 'string');
  if (!references.length) throw new HttpError(404, 'Intent not found');

  const now = new Date().toISOString();
  let found = false;
  commit((next) => {
    for (const userId of Object.keys(next.intents)) {
      const list = next.intents[userId];
      if (!Array.isArray(list)) continue;
      const matchIndex = list.findIndex((item) => {
        if (!isObject(item)) return false;
        return references.includes(item.id) || references.includes(item.reference);
      });
      if (matchIndex < 0) continue;
      const matched = list[matchIndex];
      if (matched.status === 'paid' || matched.status === 'cancelled') {
        found = true;
        break;
      }
      const result = setIntentStatus(list, matched.id, status, now);
      next.intents[userId] = result.intents;
      found = true;
      break;
    }
  });

  if (!found) throw new HttpError(404, 'Intent not found');
  send(res, 200, { ok: true, demo: true });
}

async function requestHandler(req, res) {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  const pathname = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;
  const method = req.method || 'GET';

  if (method === 'OPTIONS') {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }

  try {
    if (pathname === '/api/health' && method === 'GET') {
      send(res, 200, { ok: true, version: 1 });
      return;
    }

    if (pathname === '/api/auth/register' && method === 'POST') {
      await handleRegister(req, res);
      return;
    }
    if (pathname === '/api/auth/login' && method === 'POST') {
      await handleLogin(req, res);
      return;
    }

    if (pathname === '/api/auth/me' && method === 'GET') {
      const user = requireAuth(req);
      send(res, 200, { user: toPublicUser(user) });
      return;
    }

    if (pathname === '/api/state' && method === 'GET') {
      const user = requireAuth(req);
      send(res, 200, prepareState(db.states[user.id]));
      return;
    }
    if (pathname === '/api/state' && method === 'PUT') {
      const user = requireAuth(req);
      await handlePutState(req, res, user);
      return;
    }

    if (pathname === '/api/payments/webhook' && method === 'POST') {
      await handleWebhook(req, res);
      return;
    }

    if (pathname === '/api/payments/intents' && method === 'POST') {
      const user = requireAuth(req);
      await handleCreateIntent(req, res, user);
      return;
    }
    if (pathname === '/api/payments/intents' && method === 'GET') {
      const user = requireAuth(req);
      const intents = Array.isArray(db.intents[user.id]) ? db.intents[user.id].slice() : [];
      send(res, 200, { intents, demo: true });
      return;
    }

    const confirmMatch = /^\/api\/payments\/intents\/([^/]+)\/confirm$/.exec(pathname);
    if (confirmMatch && method === 'POST') {
      const user = requireAuth(req);
      handleConfirmIntent(res, user, decodeURIComponent(confirmMatch[1]));
      return;
    }

    if (pathname.startsWith('/api')) throw new HttpError(404, 'Not found');
    send(res, 404, { error: 'Not found' });
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    const payload = { error: status === 500 ? 'Internal server error' : error.message };
    if (pathname.startsWith('/api/payments')) payload.demo = true;
    if (status === 500) console.error(error);
    send(res, status, payload);
  }
}

export const server = http.createServer(requestHandler);
export const handler = requestHandler;
export { requestHandler, loadDatabase, writeDatabase, DB_FILE };

const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (entry === fileURLToPath(import.meta.url)) {
  // Bind all interfaces so a phone on the same network can use the API.
  server.listen(PORT, HOST, () => {
    console.log('Splitink API listening on ' + HOST + ':' + PORT);
  });
}
