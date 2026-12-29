import { validAvatar } from "../src/lib/avatars.js";
import { confirmedDeletion } from "../server/account.js";
import { canSaveGroup, answerInvite } from "../server/groups.js";
import { stream, publish } from "../server/live.js";
import { validWalletChanges } from "../server/wallet.js";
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
const DATA_DIR = process.env.SPLICEIT_DATA_DIR || path.join(HERE, 'data');
const DB_FILE = path.join(DATA_DIR, 'splitink.json');

const CORS_BASE_HEADERS = {
  'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization,x-payment-signature',
  'Access-Control-Max-Age': '86400',
};

const ALLOWED_ORIGINS = new Set(
  [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    ...String(process.env.CORS_ORIGINS || '').split(','),
  ]
    .map((value) => value.trim().replace(/\/+$/, ''))
    .filter(Boolean),
);

function isLocalNetworkOrigin(origin) {
  try {
    const url = new URL(origin);
    if (!['http:', 'https:'].includes(url.protocol)) return false;
    const host = url.hostname;
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      /^192\.168\./.test(host) ||
      /^10\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    );
  } catch {
    return false;
  }
}

function corsHeaders(req) {
  const headers = { ...CORS_BASE_HEADERS };
  const origin = String(req?.headers?.origin || '').replace(/\/+$/, '');
  if (origin) headers.Vary = 'Origin';
  if (
    origin &&
    (ALLOWED_ORIGINS.has(origin) ||
      (!IS_PRODUCTION && isLocalNetworkOrigin(origin)))
  ) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function applyCors(req, res) {
  for (const [key, value] of Object.entries(corsHeaders(req))) {
    res.setHeader(key, value);
  }
}

function appOrigin(req) {
  const origin = String(req?.headers?.origin || '').replace(/\/+$/, '');
  if (
    origin &&
    (ALLOWED_ORIGINS.has(origin) ||
      (!IS_PRODUCTION && isLocalNetworkOrigin(origin)))
  ) {
    return origin;
  }
  return String(process.env.APP_URL || 'http://localhost:5173').replace(/\/+$/, '');
}

function makeVerificationUrl(req, token) {
  return `${appOrigin(req)}/login?verify=${encodeURIComponent(token)}`;
}

const RATE_BUCKETS = new Map();

/**
 * Client address for rate limiting. `x-real-ip` is set by a trusted proxy. A
 * forwarded chain is read from the end, because earlier entries may come from
 * the caller.
 */
function clientIp(req) {
  const real = String(req?.headers?.['x-real-ip'] || '').trim();
  if (real) return real;
  const forwarded = String(req?.headers?.['x-forwarded-for'] || '');
  const hops = forwarded
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  if (hops.length) return hops[hops.length - 1];
  return req?.socket?.remoteAddress || 'unknown';
}

function throttle(req, key, limit, windowMs) {
  const ip = clientIp(req);
  const bucketKey = `${key}:${ip}`;
  const now = Date.now();
  let bucket = RATE_BUCKETS.get(bucketKey);

  if (!bucket || now - bucket.start >= windowMs) {
    bucket = { start: now, count: 0 };
    RATE_BUCKETS.set(bucketKey, bucket);
  }
  if (RATE_BUCKETS.size > 2000) {
    for (const [storedKey, stored] of RATE_BUCKETS) {
      if (now - stored.start >= windowMs) RATE_BUCKETS.delete(storedKey);
    }
  }

  bucket.count += 1;
  if (bucket.count > limit) {
    throw new HttpError(429, 'Too many attempts. Wait a few minutes.');
  }
}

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
    groups: { ...db.groups },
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

const GROUP_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JOIN_CODE_RE = /^[A-Z0-9]{4,12}$/;
const MAX_GROUP_BYTES = 1.5 * 1024 * 1024;

function normalizeGroupDoc(value) {
  const group = isObject(value?.group) ? value.group : {};
  return {
    group: {
      ...group,
      memberIds: Array.isArray(group.memberIds) ? group.memberIds : [],
      pendingMemberIds: Array.isArray(group.pendingMemberIds)
        ? group.pendingMemberIds
        : [],
      formerMemberIds: Array.isArray(group.formerMemberIds)
        ? group.formerMemberIds
        : [],
    },
    expenses: Array.isArray(value?.expenses) ? value.expenses : [],
    settlements: Array.isArray(value?.settlements) ? value.settlements : [],
    activity: Array.isArray(value?.activity) ? value.activity : [],
  };
}

function validateGroupDoc(value) {
  if (!isObject(value) || !isObject(value.group)) {
    throw new HttpError(400, 'Group document must be an object');
  }
  const group = value.group;
  if (typeof group.id !== 'string' || !GROUP_ID_RE.test(group.id)) {
    throw new HttpError(400, 'Group id is invalid');
  }
  if (typeof group.name !== 'string' || !group.name.trim()) {
    throw new HttpError(400, 'Group name is required');
  }
  for (const key of ['expenses', 'settlements', 'activity']) {
    if (!Array.isArray(value[key])) {
      throw new HttpError(400, 'Group ' + key + ' must be an array');
    }
  }
  if (
    !Array.isArray(group.memberIds) ||
    group.memberIds.length > 50 ||
    !group.memberIds.every((id) => typeof id === 'string' && UUID_RE.test(id))
  ) {
    throw new HttpError(400, 'Group members are invalid');
  }
  if (
    group.formerMemberIds !== undefined &&
    (!Array.isArray(group.formerMemberIds) ||
      !group.formerMemberIds.every((id) => typeof id === 'string' && UUID_RE.test(id)))
  ) {
    throw new HttpError(400, 'Group former members are invalid');
  }
  if (JSON.stringify(value).length > MAX_GROUP_BYTES) {
    throw new HttpError(413, 'Group data is too large');
  }
  return normalizeGroupDoc(value);
}

function makeJoinCode() {
  return randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
}

function groupRecordsFor(user) {
  return Object.values(db.groups)
    .filter(
      (record) =>
        isObject(record?.data?.group) &&
        !record.deletedAt &&
        Array.isArray(record.data.group.memberIds) &&
        record.data.group.memberIds.includes(user.id),
    )
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
}

function groupDocFromRecord(record) {
  const doc = normalizeGroupDoc(record.data);
  doc.group.revision = Number(record.revision) || 1;
  doc.group.joinCode = record.joinCode;
  doc.group.createdBy = record.createdBy;
  return doc;
}

function profilesForUser(user) {
  const ids = new Set([user.id]);
  for (const record of groupRecordsFor(user)) {
    const group = record.data.group;
    for (const id of [
      ...(group.memberIds ?? []),
      ...(group.formerMemberIds ?? []),
    ]) {
      if (typeof id === 'string') ids.add(id);
    }
  }
  return db.users
    .filter((item) => ids.has(item.id))
    .map((item) =>
      item.id === user.id
        ? toPublicUser(item)
        : { id: item.id, name: item.name, avatar: item.avatar || "" },
    );
}

function groupPayload(user) {
  return {
    profile: toPublicUser(user),
    groups: groupRecordsFor(user).map((record) => groupDocFromRecord(record)),
    users: profilesForUser(user),
  };
}

async function handleGetGroups(res, user) {
  send(res, 200, groupPayload(user));
}

async function handlePutGroups(req, res, user) {
  const body = parseJson(await readBody(req));
  const items = Array.isArray(body.groups) ? body.groups : [];
  const deletedIds = (Array.isArray(body.deletedIds) ? body.deletedIds : []).filter(
    (id) => typeof id === 'string' && GROUP_ID_RE.test(id),
  );
  if (items.length > 50) throw new HttpError(413, 'Too many groups');

  const saved = [];
  const conflicts = [];
  const removedIds = new Set();
  const reservedCodes = new Set(
    Object.values(db.groups)
      .map((record) => record?.joinCode)
      .filter((code) => typeof code === 'string'),
  );

  commit((next) => {
    for (const raw of items) {
      const doc = validateGroupDoc(raw);
      const groupId = doc.group.id;
      const existing = next.groups[groupId];
      const incomingRevision = Math.max(0, Math.trunc(Number(doc.group.revision) || 0));

      if (existing?.deletedAt) {
        removedIds.add(groupId);
        continue;
      }

      if (existing) {
        const existingMembers = existing.data?.group?.memberIds ?? [];
        if (!existingMembers.includes(user.id)) {
          removedIds.add(groupId);
          continue;
        }

        const expectedRevision = Number(existing.revision) || 1;
        if (incomingRevision !== expectedRevision) {
          conflicts.push(groupDocFromRecord(existing));
          continue;
        }

        if (!canSaveGroup(existing.data, doc, user.id, existing.createdBy)) throw new HttpError(403, "Only the group owner can manage membership and settings");
      if (!validWalletChanges(existing.data, doc, user.id)) {
          throw new HttpError(403, "Invalid wallet payment or reviewer");
        }
        doc.group.revision = expectedRevision + 1;
        doc.group.joinCode = existing.joinCode;
        doc.group.createdBy = existing.createdBy;
        next.groups[groupId] = {
          ...existing,
          data: doc,
          revision: expectedRevision + 1,
          updatedAt: new Date().toISOString(),
        };
        saved.push(doc);
        continue;
      }

      if (!canSaveGroup(null, doc, user.id)) throw new HttpError(403, "Only the group owner can manage membership and settings");
      if (!validWalletChanges(null, doc, user.id)) {
        throw new HttpError(403, "Invalid wallet payment or reviewer");
      }
      if (!doc.group.memberIds.includes(user.id)) {
        removedIds.add(groupId);
        continue;
      }

      let joinCode = '';
      do {
        joinCode = makeJoinCode();
      } while (reservedCodes.has(joinCode));
      reservedCodes.add(joinCode);

      doc.group.revision = 1;
      doc.group.joinCode = joinCode;
      doc.group.createdBy = user.id;
      next.groups[groupId] = {
        id: groupId,
        joinCode,
        data: doc,
        createdBy: user.id,
        revision: 1,
        updatedAt: new Date().toISOString(),
      };
      saved.push(doc);
    }

    for (const groupId of deletedIds) {
      const existing = next.groups[groupId];
      if (!existing || existing.deletedAt || existing.createdBy !== user.id) continue;
      next.groups[groupId] = {
        ...existing,
        deletedAt: new Date().toISOString(),
        revision: (Number(existing.revision) || 1) + 1,
      };
      removedIds.add(groupId);
    }
  });

  await publish(saved);
  send(res, 200, {
    ok: true,
    groups: saved,
    conflicts,
    deletedIds: Array.from(removedIds),
    users: profilesForUser(user),
  });
}

async function handleJoinGroup(req, res, user) {
  throttle(req, 'join', 10, 10 * 60 * 1000);
  const body = parseJson(await readBody(req));
  const code = String(body.code || '').trim().toUpperCase();
  if (!JOIN_CODE_RE.test(code)) throw new HttpError(400, 'Enter a valid join code');

  const record = Object.values(db.groups).find(
    (item) => item.joinCode === code && !item.deletedAt,
  );
  if (!record || !isObject(record.data?.group)) {
    throw new HttpError(404, 'No group uses that code');
  }

  let joined = null;
  commit((next) => {
    const current = next.groups[record.id];
    const doc = groupDocFromRecord(current);
    if (!doc.group.memberIds.includes(user.id)) {
      if (doc.group.memberIds.length >= 50) {
        throw new HttpError(409, 'This group already has 50 members');
      }
      doc.group.memberIds = [...doc.group.memberIds, user.id];
      doc.group.formerMemberIds = doc.group.formerMemberIds.filter((id) => id !== user.id);
      doc.group.pendingMemberIds = doc.group.pendingMemberIds.filter((id) => id !== user.id);
      doc.activity = [
        {
          id: 'a' + randomUUID(),
          groupId: current.id,
          userId: user.id,
          type: 'member_joined',
          targetUserId: user.id,
          date: new Date().toISOString(),
        },
        ...doc.activity,
      ];
      const revision = (Number(current.revision) || 1) + 1;
      doc.group.revision = revision;
      next.groups[current.id] = {
        ...current,
        data: doc,
        revision,
        updatedAt: new Date().toISOString(),
      };
    }
    joined = doc;
  });

  await publish([joined]);
  send(res, 200, {
    group: joined,
    users: profilesForUser(user),
    profile: toPublicUser(user),
  });
}

async function handleAddGroupMember(req, res, user, groupId) {
  const record = db.groups[groupId];
  if (!record || record.deletedAt || !isObject(record.data?.group)) {
    throw new HttpError(404, 'Group not found');
  }
  if (!record.data.group.memberIds.includes(user.id)) {
    throw new HttpError(403, 'You are not a member of this group');
  }

  if (record.createdBy !== user.id) throw new HttpError(403,"Owner only");
  const body = parseJson(await readBody(req));
  const email = normalizeEmail(body.email);
  if (!isValidEmail(email)) throw new HttpError(400, 'Invalid email');
  const target = db.users.find((item) => item.email === email);
  if (!target) {
    throw new HttpError(
      404,
      'No SplitInk account uses that email yet. Ask them to sign up first.',
    );
  }

  let updated = null;
  commit((next) => {
    const current = next.groups[groupId];
    const doc = groupDocFromRecord(current);
    if (!doc.group.memberIds.includes(target.id)) {
      if (doc.group.memberIds.length >= 50) {
        throw new HttpError(409, 'This group already has 50 members');
      }
      if (doc.group.pendingMemberIds.length >= 49) throw new HttpError(409,"Too many invitations");
      doc.group.pendingMemberIds = [...new Set([...doc.group.pendingMemberIds,target.id])];
      const revision = (Number(current.revision) || 1) + 1;
      doc.group.revision = revision;
      next.groups[groupId] = {
        ...current,
        data: doc,
        revision,
        updatedAt: new Date().toISOString(),
      };
    }
    updated = doc;
  });

  await publish([updated]);
  send(res, 200, {
    group: updated,
    users: profilesForUser(user),
    profile: toPublicUser(user),
  });
}

async function handlePutProfile(req, res, user) {
  const body = parseJson(await readBody(req));
  if (body.avatar !== undefined && !validAvatar(body.avatar)) {
    throw new HttpError(400, "Choose an available avatar.");
  }
  const avatar = body.avatar === undefined ? {} : { avatar: body.avatar };
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name) throw new HttpError(400, 'Name is required');

  let profile = null;
  commit((next) => {
    next.users = next.users.map((item) => {
      if (item.id !== user.id) return item;
      profile = { ...item, ...avatar, name: name.slice(0, 40) };
      return profile;
    });
  });
  if (!profile) throw new HttpError(404, 'Profile not found');
  send(res, 200, { profile: toPublicUser(profile) });
}

async function handleRegister(req, res) {
  throttle(req, 'register', 10, 10 * 60 * 1000);
  const body = parseJson(await readBody(req));
  const email = normalizeEmail(body.email);
  if (!isValidEmail(email)) throw new HttpError(400, 'Invalid email');
  if (!isValidPassword(body.password)) {
    throw new HttpError(400, 'Password must have 8 to 128 characters');
  }
  if (typeof body.name !== 'string' || !body.name.trim()) {
    throw new HttpError(400, 'Name is required');
  }

  const existing = db.users.find((user) => user.email === email);
  if (existing && existing.emailVerified !== false) {
    throw new HttpError(409, 'Email already registered');
  }

  const credentials = createPasswordHash(body.password);
  const verificationToken = randomBytes(32).toString('hex');
  const user = {
    id: existing?.id || randomUUID(),
    email,
    name: body.name.trim(),
    salt: credentials.salt,
    passwordHash: credentials.passwordHash,
    createdAt: existing?.createdAt || new Date().toISOString(),
    emailVerified: false,
    verificationToken,
    verificationExpiresAt: Date.now() + 24 * 60 * 60 * 1000,
  };
  const state = createDefaultState();
  state.profile = {
    ...state.profile,
    id: user.id,
    name: user.name,
    email: user.email,
    currency: 'PHP',
  };
  const verificationUrl = makeVerificationUrl(req, verificationToken);

  commit((next) => {
    if (existing) {
      next.users = next.users.map((item) => (item.id === user.id ? user : item));
    } else {
      next.users.push(user);
    }
    next.states[user.id] = state;
    next.intents[user.id] = [];
  });

  console.log(`SplitInk verification link for ${email}: ${verificationUrl}`);
  send(res, 200, {
    verificationRequired: true,
    email,
    emailSent: false,
    emailProblem: 'dev',
    verificationUrl,
  });
}

async function handleResendVerification(req, res) {
  throttle(req, 'resend', 5, 10 * 60 * 1000);
  const body = parseJson(await readBody(req));
  const email = normalizeEmail(body.email);
  if (!isValidEmail(email)) throw new HttpError(400, 'Invalid email');

  const user = db.users.find((item) => item.email === email);
  if (!user || user.emailVerified !== false) {
    // Same generic response either way, so the endpoint does not reveal
    // whether an address is registered or already verified.
    send(res, 200, { ok: true, emailSent: false, emailProblem: 'dev' });
    return;
  }

  const verificationToken = randomBytes(32).toString('hex');
  commit((next) => {
    next.users = next.users.map((item) =>
      item.id === user.id
        ? {
            ...item,
            verificationToken,
            verificationExpiresAt: Date.now() + 24 * 60 * 60 * 1000,
          }
        : item,
    );
  });

  const verificationUrl = makeVerificationUrl(req, verificationToken);
  console.log(`SplitInk verification link for ${email}: ${verificationUrl}`);
  send(res, 200, {
    ok: true,
    email,
    emailSent: false,
    emailProblem: 'dev',
    verificationUrl,
  });
}

function handleVerifyEmail(req, res, url) {
  const token = String(url.searchParams.get('token') || '').trim();
  const user = token
    ? db.users.find((item) => item.verificationToken === token)
    : null;
  if (
    !user ||
    !user.verificationExpiresAt ||
    Number(user.verificationExpiresAt) < Date.now()
  ) {
    throw new HttpError(400, 'Verification link is invalid or expired');
  }

  commit((next) => {
    next.users = next.users.map((item) => {
      if (item.id !== user.id) return item;
      const verified = { ...item, emailVerified: true };
      delete verified.verificationToken;
      delete verified.verificationExpiresAt;
      return verified;
    });
  });

  send(res, 200, { ok: true, email: user.email });
}

async function handleLogin(req, res) {
  throttle(req, 'login', 15, 10 * 60 * 1000);
  const body = parseJson(await readBody(req));
  const email = normalizeEmail(body.email);
  const user = db.users.find((item) => item.email === email);
  if (!user || !verifyPassword(body.password, user.salt, user.passwordHash)) {
    throw new HttpError(401, 'Invalid email or password');
  }
  if (user.emailVerified === false) {
    const error = new HttpError(
      403,
      'Check your email for the confirmation link, then sign in.',
    );
    error.verificationRequired = true;
    throw error;
  }

  const token = createToken();
  const state = prepareState(db.states[user.id]);
  state.profile = {
    ...state.profile,
    id: user.id,
    name: user.name,
    email: user.email,
    currency: 'PHP',
  };
  commit((next) => {
    next.tokens[token] = user.id;
    next.states[user.id] = state;
    if (!Array.isArray(next.intents[user.id])) next.intents[user.id] = [];
  });

  send(res, 200, {
    token,
    user: toPublicUser(user),
    profile: toPublicUser(user),
    state,
  });
}

async function handleDeleteAccount(req, res, user) {
  throttle(req, 'delete-account', 5, 10 * 60 * 1000);
  const body = parseJson(await readBody(req));
  if (!confirmedDeletion(body, user.id)) {
    throw new HttpError(400, "Type DELETE to confirm this account.");
  }

  commit((next) => {
    next.users = next.users.filter((item) => item.id !== user.id);
    delete next.states[user.id];
    delete next.intents[user.id];
    for (const [token, ownerId] of Object.entries(next.tokens)) {
      if (ownerId === user.id) delete next.tokens[token];
    }

    for (const [groupId, record] of Object.entries(next.groups)) {
      if (!isObject(record?.data?.group)) continue;
      const doc = groupDocFromRecord(record);
      const group = doc.group;
      const involved =
        group.memberIds.includes(user.id) ||
        group.pendingMemberIds.includes(user.id) ||
        group.formerMemberIds.includes(user.id);
      if (!involved) continue;

      if (group.wallets) delete group.wallets[user.id];
      group.memberIds = group.memberIds.filter((id) => id !== user.id);
      group.pendingMemberIds = group.pendingMemberIds.filter((id) => id !== user.id);
      if (record.data.group.memberIds.includes(user.id) && !group.formerMemberIds.includes(user.id)) {
        group.formerMemberIds.push(user.id);
      }

      if (record.createdBy === user.id) {
        const successor = group.memberIds.find(
          (id) => id !== user.id,
        );
        if (!successor) {
          // Nobody else can open the group, so remove it with the account.
          delete next.groups[groupId];
          continue;
        }
        group.createdBy = successor;
      }

      const revision = (Number(record.revision) || 1) + 1;
      group.revision = revision;
      next.groups[groupId] = {
        ...record,
        data: doc,
        createdBy: group.createdBy,
        revision,
        updatedAt: new Date().toISOString(),
      };
    }
  });

  send(res, 200, { ok: true, deleted: true });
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
  applyCors(req, res);

  if (method === 'OPTIONS') {
    res.writeHead(204);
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
    if (
      (pathname === '/api/auth/oauth/url' ||
        pathname === '/api/auth/oauth/session') &&
      (method === 'GET' || method === 'POST')
    ) {
      send(res, 503, {
        error:
          'Google sign-in needs the Supabase backend. Use the deployed app or point the dev server at Supabase.',
      });
      return;
    }
    if (pathname === '/api/auth/resend' && method === 'POST') {
      await handleResendVerification(req, res);
      return;
    }
    if (pathname === '/api/auth/verify' && method === 'GET') {
      handleVerifyEmail(req, res, url);
      return;
    }
    if (
      (pathname === '/api/auth/password-reset' ||
        pathname === '/api/auth/password-reset/confirm') &&
      method === 'POST'
    ) {
      throw new HttpError(
        501,
        'Password reset needs the deployed cloud mail service. Use the Vercel app.',
      );
    }

    if (pathname === '/api/auth/me' && method === 'GET') {
      const user = requireAuth(req);
      const profile = toPublicUser(user);
      send(res, 200, { user: profile, profile });
      return;
    }

    if (pathname === '/api/account' && method === 'DELETE') {
      const user = requireAuth(req);
      await handleDeleteAccount(req, res, user);
      return;
    }

    if (pathname === '/api/state' && method === 'GET') {
      const user = requireAuth(req);
      const state = prepareState(db.states[user.id]);
      state.profile = {
        ...state.profile,
        id: user.id,
        name: user.name,
        avatar: user.avatar || "",
        email: user.email,
        currency: 'PHP',
      };
      send(res, 200, state);
      return;
    }
    if (pathname === '/api/state' && method === 'PUT') {
      const user = requireAuth(req);
      await handlePutState(req, res, user);
      return;
    }

    if (pathname === "/api/invitations") {
      const user = requireAuth(req);
      if (method === "GET") {
        const invitations = Object.values(db.groups)
          .filter(row => !row.deletedAt && row.data.group.pendingMemberIds?.includes(user.id))
          .map(row => ({id:row.id,name:row.data.group.name}));
        return send(res,200,{invitations});
      }
      if (method === "POST") {
        const {id,accept} = parseJson(await readBody(req));
        if (!GROUP_ID_RE.test(id) || typeof accept !== "boolean") throw new HttpError(400,"Invalid answer");
        const doc = commit(next => {
          const row = next.groups[id];
          if (!row?.data || row.deletedAt) throw new HttpError(404,"Invitation unavailable");
          const data = answerInvite(groupDocFromRecord(row),user.id,accept,HttpError);
          data.group.revision++;
          next.groups[id] = {...row,data,revision:data.group.revision,updatedAt:new Date().toISOString()};
          return data;
        });
        await publish([doc]);
        return send(res,200,{ok:true});
      }
    }
    if (pathname === '/api/groups/live' && method === 'GET') {
      const user = requireAuth(req);
      await stream(res, user.id);
      return;
    }
    if (pathname === '/api/groups' && method === 'GET') {
      const user = requireAuth(req);
      await handleGetGroups(res, user);
      return;
    }
    if (pathname === '/api/groups' && method === 'PUT') {
      const user = requireAuth(req);
      await handlePutGroups(req, res, user);
      return;
    }
    if (pathname === '/api/groups/join' && method === 'POST') {
      const user = requireAuth(req);
      await handleJoinGroup(req, res, user);
      return;
    }
    const memberMatch = /^\/api\/groups\/([^/]+)\/members$/.exec(pathname);
    if (memberMatch && method === 'POST') {
      const user = requireAuth(req);
      await handleAddGroupMember(req, res, user, decodeURIComponent(memberMatch[1]));
      return;
    }
    if (pathname === '/api/profile' && method === 'PUT') {
      const user = requireAuth(req);
      await handlePutProfile(req, res, user);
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
