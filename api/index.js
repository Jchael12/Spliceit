import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import {
  BODY_LIMIT_BYTES,
  forceStateCurrency,
  isObject,
  isValidEmail,
  isValidPassword,
  normalizeEmail,
  prepareState,
  validateState,
} from "../server/lib.js";

// Supabase-backed implementation of the existing /api contract.
// Service-role key stays here. Browser never sees it.
export const config = { api: { bodyParser: false } };

const SUPABASE_URL = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const WEBHOOK_SECRET = process.env.PAYMENT_WEBHOOK_SECRET || "";
const MAX_BODY_BYTES = Math.min(BODY_LIMIT_BYTES, 4 * 1024 * 1024);

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type,Authorization,x-payment-signature",
  "Access-Control-Max-Age": "86400",
};

const INTENT_KEYS = [
  "id",
  "groupId",
  "from",
  "to",
  "amount",
  "method",
  "note",
  "checkoutUrl",
  "reference",
];

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function configured() {
  return Boolean(SUPABASE_URL && SERVICE_KEY);
}

function send(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload));
  res.statusCode = status;
  for (const [key, value] of Object.entries(CORS_HEADERS)) {
    res.setHeader(key, value);
  }
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Length", body.length);
  res.end(body);
}

function readRawBody(req) {
  if (Buffer.isBuffer(req.body)) return Promise.resolve(req.body);
  if (typeof req.body === "string") {
    return Promise.resolve(Buffer.from(req.body));
  }
  if (req.body && typeof req.body === "object") {
    return Promise.resolve(Buffer.from(JSON.stringify(req.body)));
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new HttpError(413, "Request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function readJson(req) {
  const raw = await readRawBody(req);
  if (!raw.length) return {};
  try {
    return JSON.parse(raw.toString("utf8"));
  } catch {
    throw new HttpError(400, "Invalid JSON body");
  }
}

async function supabaseFetch(path, options = {}) {
  if (!configured()) {
    throw new HttpError(503, "Supabase is not configured");
  }

  const {
    method = "GET",
    body,
    authToken,
    prefer,
  } = options;
  const headers = {
    apikey: SERVICE_KEY,
    Authorization: `Bearer ${authToken || SERVICE_KEY}`,
    "Content-Type": "application/json",
  };
  if (prefer) headers.Prefer = prefer;

  const response = await fetch(`${SUPABASE_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!response.ok) {
    const message =
      isObject(data) &&
      (data.msg || data.message || data.error_description || data.error);
    throw new HttpError(
      response.status,
      typeof message === "string" ? message : `Supabase request failed (${response.status})`,
    );
  }
  return data;
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email || "",
    name:
      user.user_metadata?.name ||
      user.email?.split("@")[0] ||
      "Friend",
  };
}

async function verifyToken(req) {
  const header = req.headers?.authorization;
  const match =
    typeof header === "string" ? /^Bearer\s+(.+)$/i.exec(header.trim()) : null;
  if (!match) throw new HttpError(401, "Unauthorized");

  const user = await supabaseFetch("/auth/v1/user", {
    authToken: match[1].trim(),
  });
  if (!isObject(user) || !user.id) throw new HttpError(401, "Unauthorized");
  return user;
}

function encode(value) {
  return encodeURIComponent(String(value));
}

async function readState(userId) {
  const rows = await supabaseFetch(
    `/rest/v1/user_states?user_id=eq.${encode(userId)}&select=data&limit=1`,
  );
  return Array.isArray(rows) && rows[0] ? rows[0].data : null;
}

async function writeState(userId, state) {
  await supabaseFetch("/rest/v1/user_states", {
    method: "POST",
    prefer: "resolution=merge-duplicates",
    body: {
      user_id: userId,
      version: state.version,
      data: state,
      updated_at: new Date().toISOString(),
    },
  });
}

function sanitizeIntent(body) {
  const source = isObject(body) && isObject(body.intent) ? body.intent : body;
  const input = {};
  for (const key of INTENT_KEYS) {
    if (isObject(source) && source[key] !== undefined) input[key] = source[key];
  }
  if (!input.id) input.id = randomUUID();
  const id = String(input.id);
  const amount = Number(input.amount);

  return {
    id,
    groupId: String(input.groupId ?? ""),
    from: String(input.from ?? ""),
    to: String(input.to ?? ""),
    amount: Number.isFinite(amount) ? amount : 0,
    method: String(input.method ?? ""),
    note: String(input.note ?? ""),
    checkoutUrl: String(input.checkoutUrl ?? ""),
    reference: String(input.reference || `SPI-${id}`),
    status: "pending",
    createdAt:
      isObject(source) && source.createdAt
        ? source.createdAt
        : new Date().toISOString(),
    confirmedAt: null,
    cancelledAt: null,
    settlementId: null,
  };
}

async function readIntent(userId, id) {
  const rows = await supabaseFetch(
    `/rest/v1/payment_intents?user_id=eq.${encode(userId)}&id=eq.${encode(id)}&select=status,data&limit=1`,
  );
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

async function listIntents(userId) {
  const rows = await supabaseFetch(
    `/rest/v1/payment_intents?user_id=eq.${encode(userId)}&select=data&order=created_at.asc`,
  );
  return Array.isArray(rows)
    ? rows.map((row) => row.data).filter(Boolean)
    : [];
}

async function insertIntent(userId, intent) {
  await supabaseFetch("/rest/v1/payment_intents", {
    method: "POST",
    prefer: "resolution=ignore-duplicates",
    body: {
      user_id: userId,
      id: intent.id,
      reference: intent.reference,
      status: intent.status,
      data: intent,
    },
  });
}

async function patchIntent(userId, id, intent) {
  await supabaseFetch(
    `/rest/v1/payment_intents?user_id=eq.${encode(userId)}&id=eq.${encode(id)}`,
    {
      method: "PATCH",
      body: { status: intent.status, data: intent },
    },
  );
}

async function findIntent(reference) {
  const byReference = await supabaseFetch(
    `/rest/v1/payment_intents?reference=eq.${encode(reference)}&select=user_id,id,status,data&limit=1`,
  );
  if (Array.isArray(byReference) && byReference[0]) return byReference[0];

  const byId = await supabaseFetch(
    `/rest/v1/payment_intents?id=eq.${encode(reference)}&select=user_id,id,status,data&limit=1`,
  );
  return Array.isArray(byId) && byId[0] ? byId[0] : null;
}

function signatureMatches(raw, provided, secret) {
  if (!secret) return false;
  const expected = createHmac("sha256", secret).update(raw).digest("hex");
  let value = Array.isArray(provided) ? provided[0] : provided;
  if (typeof value !== "string") return false;
  value = value.trim();
  if (value.toLowerCase().startsWith("sha256=")) value = value.slice(7);
  if (!/^[0-9a-fA-F]{64}$/.test(value)) return false;
  return timingSafeEqual(
    Buffer.from(expected, "hex"),
    Buffer.from(value, "hex"),
  );
}

function mapWebhookStatus(value) {
  const status = String(value || "").toLowerCase();
  if (["paid", "completed", "complete", "success", "succeeded"].includes(status)) {
    return "paid";
  }
  if (["cancelled", "canceled", "failed", "expired"].includes(status)) {
    return "cancelled";
  }
  return null;
}

async function handleRegister(req, res) {
  const body = await readJson(req);
  const email = normalizeEmail(body.email);
  const name = typeof body.name === "string" ? body.name.trim() : "";

  if (!isValidEmail(email)) throw new HttpError(400, "Invalid email");
  if (!isValidPassword(body.password)) {
    throw new HttpError(400, "Password must have at least 6 characters");
  }
  if (!name) throw new HttpError(400, "Name is required");

  let created;
  try {
    created = await supabaseFetch("/auth/v1/admin/users", {
      method: "POST",
      body: {
        email,
        password: body.password,
        email_confirm: true,
        user_metadata: { name },
      },
    });
  } catch (error) {
    if (
      error.status === 422 ||
      /already registered|already exists/i.test(error.message)
    ) {
      throw new HttpError(409, "Email already registered");
    }
    throw error;
  }

  const state = prepareState(body.state);
  await writeState(created.id, state);

  let session;
  try {
    session = await supabaseFetch("/auth/v1/token?grant_type=password", {
      method: "POST",
      body: { email, password: body.password },
    });
  } catch {
    throw new HttpError(502, "Account created. Sign in to continue.");
  }

  send(res, 200, {
    token: session.access_token,
    user: publicUser(created),
    state,
  });
}

async function handleLogin(req, res) {
  const body = await readJson(req);
  const email = normalizeEmail(body.email);

  let session;
  try {
    session = await supabaseFetch("/auth/v1/token?grant_type=password", {
      method: "POST",
      body: { email, password: body.password },
    });
  } catch (error) {
    if (error.status === 400 || error.status === 401) {
      throw new HttpError(401, "Invalid email or password");
    }
    throw error;
  }

  const state = prepareState(await readState(session.user.id));
  send(res, 200, {
    token: session.access_token,
    user: publicUser(session.user),
    state,
  });
}

async function handlePutState(req, res, user) {
  const body = await readJson(req);
  const candidate =
    isObject(body) && Object.prototype.hasOwnProperty.call(body, "state")
      ? body.state
      : body;
  const result = validateState(forceStateCurrency(candidate));
  if (!result.valid) throw new HttpError(400, result.error);

  await writeState(user.id, result.state);
  send(res, 200, { ok: true, state: result.state });
}

async function handleCreateIntent(req, res, user) {
  const body = await readJson(req);
  const intent = sanitizeIntent(body);
  const existing = await readIntent(user.id, intent.id);
  if (existing) {
    send(res, 200, { intent: existing.data, demo: true });
    return;
  }

  await insertIntent(user.id, intent);
  send(res, 200, { intent, demo: true });
}

async function handleConfirmIntent(res, user, id) {
  const row = await readIntent(user.id, id);
  if (!row) throw new HttpError(404, "Intent not found");

  const intent = { ...row.data };
  if (row.status !== "paid" && row.status !== "cancelled") {
    intent.status = "paid";
    intent.confirmedAt = new Date().toISOString();
    await patchIntent(user.id, id, intent);
  }

  send(res, 200, { intent, demo: true });
}

async function handleWebhook(req, res) {
  const raw = await readRawBody(req);
  if (!signatureMatches(raw, req.headers["x-payment-signature"], WEBHOOK_SECRET)) {
    throw new HttpError(401, "Invalid webhook signature");
  }

  let payload;
  try {
    payload = JSON.parse(raw.toString("utf8"));
  } catch {
    throw new HttpError(400, "Invalid JSON body");
  }

  const status = mapWebhookStatus(payload.status);
  if (!status) throw new HttpError(400, "Unsupported webhook status");

  const references = [payload.reference, payload.id].filter(
    (value) => typeof value === "string" && value,
  );
  if (!references.length) throw new HttpError(404, "Intent not found");

  let row = null;
  for (const reference of references) {
    row = await findIntent(reference);
    if (row) break;
  }
  if (!row) throw new HttpError(404, "Intent not found");

  if (row.status !== "paid" && row.status !== "cancelled") {
    const intent = { ...row.data, status };
    if (status === "paid") intent.confirmedAt = new Date().toISOString();
    if (status === "cancelled") intent.cancelledAt = new Date().toISOString();
    await patchIntent(row.user_id, row.id, intent);
  }

  send(res, 200, { ok: true, demo: true });
}

function getSegments(req) {
  const raw = req.query?.path;
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string" && raw) return raw.split("/");

  const pathname = new URL(req.url || "/", "http://localhost").pathname;
  const match = /^\/api\/?(.*)$/.exec(pathname);
  return match && match[1] ? match[1].split("/") : [];
}

export default async function handler(req, res) {
  const path = getSegments(req).join("/");
  const method = req.method || "GET";

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    for (const [key, value] of Object.entries(CORS_HEADERS)) {
      res.setHeader(key, value);
    }
    res.end();
    return;
  }

  try {
    if (path === "health" && method === "GET") {
      send(res, 200, {
        ok: true,
        version: 2,
        backend: "supabase",
        configured: configured(),
      });
      return;
    }

    if (!configured()) {
      throw new HttpError(
        503,
        "Supabase is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
      );
    }

    if (path === "auth/register" && method === "POST") {
      await handleRegister(req, res);
      return;
    }
    if (path === "auth/login" && method === "POST") {
      await handleLogin(req, res);
      return;
    }
    if (path === "auth/me" && method === "GET") {
      const user = await verifyToken(req);
      send(res, 200, { user: publicUser(user) });
      return;
    }

    if (path === "state" && method === "GET") {
      const user = await verifyToken(req);
      send(res, 200, prepareState(await readState(user.id)));
      return;
    }
    if (path === "state" && method === "PUT") {
      const user = await verifyToken(req);
      await handlePutState(req, res, user);
      return;
    }

    if (path === "payments/webhook" && method === "POST") {
      await handleWebhook(req, res);
      return;
    }
    if (path === "payments/intents" && method === "POST") {
      const user = await verifyToken(req);
      await handleCreateIntent(req, res, user);
      return;
    }
    if (path === "payments/intents" && method === "GET") {
      const user = await verifyToken(req);
      send(res, 200, { intents: await listIntents(user.id), demo: true });
      return;
    }

    const confirmMatch = /^payments\/intents\/([^/]+)\/confirm$/.exec(path);
    if (confirmMatch && method === "POST") {
      const user = await verifyToken(req);
      await handleConfirmIntent(res, user, decodeURIComponent(confirmMatch[1]));
      return;
    }

    throw new HttpError(404, "Not found");
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    const payload = {
      error: status === 500 ? "Internal server error" : error.message,
    };
    if (path.startsWith("payments")) payload.demo = true;
    if (status === 500) console.error(error);
    send(res, status, payload);
  }
}
