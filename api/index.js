import { validAvatar } from "../src/lib/avatars.js";
import { confirmedDeletion } from "../server/account.js";
import { sweepMedia } from "../server/maintenance.js";
import { publicKey, subscribe, unsubscribe, validSubscription, pushReminder } from "../server/push.js";
import { imageKeys, object, upload, validKey } from "../server/media.js";
import { cookie, sessionCookies, trustedRequest } from "../server/session.js";
import { canSaveGroup, answerInvite } from "../server/groups.js";
import { stream, publish } from "../server/live.js";
import { validWalletChanges } from "../server/wallet.js";
import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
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
import {
  buildGoogleAuthorizeUrl,
  normalizeOrigin,
} from "../server/oauth.js";

// Supabase-backed implementation of the existing /api contract.
// Service-role key stays here. Browser never sees it.
export const config = { api: { bodyParser: false } };

const SUPABASE_URL = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const WEBHOOK_SECRET = process.env.PAYMENT_WEBHOOK_SECRET || "";
const APP_URL = String(
  process.env.APP_URL || "https://spliceit-app.vercel.app",
).replace(/\/+$/, "");
const BREVO_API_KEY = process.env.BREVO_API_KEY || "";
const BREVO_SENDER_EMAIL = process.env.BREVO_SENDER_EMAIL || "";
const BREVO_SENDER_NAME = process.env.BREVO_SENDER_NAME || "SplitInk";
const MAX_BODY_BYTES = Math.min(BODY_LIMIT_BYTES, 4 * 1024 * 1024);
const IS_PRODUCTION =
  process.env.NODE_ENV === "production" ||
  process.env.VERCEL_ENV === "production";

const CORS_BASE_HEADERS = {
  "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type,Authorization,x-payment-signature",
  "Access-Control-Max-Age": "86400",
};

const ALLOWED_ORIGINS = new Set(
  [
    APP_URL,
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    ...String(process.env.CORS_ORIGINS || "").split(","),
  ]
    .map((value) => value.trim().replace(/\/+$/, ""))
    .filter(Boolean),
);

function isLocalNetworkOrigin(origin) {
  try {
    const url = new URL(origin);
    if (!["http:", "https:"].includes(url.protocol)) return false;
    const host = url.hostname;
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      /^192\.168\./.test(host) ||
      /^10\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    );
  } catch {
    return false;
  }
}

function isAllowedOrigin(origin) {
  const clean = String(origin || "").replace(/\/+$/, "");
  if (!clean) return false;
  return (
    ALLOWED_ORIGINS.has(clean) ||
    (!IS_PRODUCTION && isLocalNetworkOrigin(clean))
  );
}

function corsHeaders(req) {
  const headers = { ...CORS_BASE_HEADERS };
  const origin = String(req?.headers?.origin || "").replace(/\/+$/, "");
  if (origin) headers.Vary = "Origin";
  if (isAllowedOrigin(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function applyCors(req, res) {
  for (const [key, value] of Object.entries(corsHeaders(req))) {
    res.setHeader(key, value);
  }
}



/**
 * Client address for rate limiting. `x-real-ip` is set by the platform and
 * cannot be forged. A forwarded chain is read from the end, because earlier
 * entries may come from the caller.
 */
function clientIp(req) {
  const real = String(req?.headers?.["x-real-ip"] || "").trim();
  if (real) return real;
  const forwarded = String(req?.headers?.["x-forwarded-for"] || "");
  const hops = forwarded
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  return hops.length ? hops[hops.length - 1] : "unknown";
}

async function throttle(req, key, limit, windowMs) {
  const bucket = createHmac("sha256", SERVICE_KEY).update(key + ":" + clientIp(req)).digest("hex");
  const allowed = await supabaseFetch("/rest/v1/rpc/spliceit_take", {
    method: "POST",
    body: { p_bucket: bucket, p_limit: limit, p_seconds: windowMs / 1000 },
  }).catch(() => null);
  if (allowed === false) throw new HttpError(429, "Too many attempts. Wait a few minutes.");
  if (allowed !== true) throw new HttpError(503, "Request limits unavailable. Try again shortly.");
}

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
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Length", body.length);
  // Account data must never be cached by a phone, proxy, or CDN.
  res.setHeader("Cache-Control", "no-store");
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
    // Do not forward upstream 5xx text; it can expose database internals.
    if (response.status >= 500) {
      throw new HttpError(502, "Upstream service error");
    }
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

function isEmailNotConfirmed(error) {
  return /email.*not.*confirmed|not.*confirmed.*email/i.test(
    String(error?.message || ""),
  );
}

function isDuplicateEmail(error) {
  return /already.*registered|already.*exists|email.*already/i.test(
    String(error?.message || ""),
  );
}

function unverifiedLoginError() {
  const error = new HttpError(
    401,
    "Invalid email or password. If you just registered, check your email for the confirmation link.",
  );
  error.verificationRequired = true;
  return error;
}

function brevoConfigured() {
  return Boolean(BREVO_API_KEY && BREVO_SENDER_EMAIL);
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Find the Auth user for an address. The admin list endpoint filters by a
 * substring, so an exact match is checked before use.
 */
async function findAuthUser(email) {
  const data = await supabaseFetch(
    `/auth/v1/admin/users?filter=${encode(email)}&per_page=20`,
  );
  const users = Array.isArray(data?.users)
    ? data.users
    : Array.isArray(data)
      ? data
      : [];
  const wanted = email.toLowerCase();
  return (
    users.find(
      (user) => String(user?.email || "").toLowerCase() === wanted,
    ) || null
  );
}

/**
 * Create a signup confirmation link without sending mail. GoTrue still owns
 * the token and marks the address confirmed when the link is opened.
 */
async function createConfirmationLink(email) {
  const redirectTo = `${APP_URL}/login?verified=1`;
  const data = await supabaseFetch("/auth/v1/admin/generate_link", {
    method: "POST",
    body: { type: "signup", email, redirect_to: redirectTo },
  });
  const link = typeof data?.action_link === "string" ? data.action_link : "";
  if (!link) throw new Error("Supabase did not return a confirmation link");
  return link;
}

/**
 * Create a single-use recovery token without sending mail. The token is
 * verified by the API when the new password is submitted, so the reset works
 * even when the link opens in a different browser.
 */
async function createRecoveryLink(email) {
  const data = await supabaseFetch("/auth/v1/admin/generate_link", {
    method: "POST",
    body: {
      type: "recovery",
      email,
      redirect_to: `${APP_URL}/login?reset=1`,
    },
  });
  const token =
    typeof data?.hashed_token === "string" ? data.hashed_token : "";
  if (!token) throw new Error("Supabase did not return a recovery token");
  return `${APP_URL}/login?reset=1&token=${encodeURIComponent(token)}`;
}

function confirmationEmail(email, link, name) {
  const safeLink = escapeHtml(link);
  const safeName = escapeHtml(name || "there");
  const text = [
    "Confirm your SplitInk email",
    "",
    `Hi ${name || "there"},`,
    "",
    `Open this link to verify ${email}:`,
    link,
    "",
    "If you did not create an account, ignore this email.",
  ].join("\n");
  const html = [
    '<div style="font-family:Arial,Helvetica,sans-serif;line-height:1.5;color:#1f2933;max-width:520px;margin:0 auto;padding:24px">',
    "<h2 style=\"margin:0 0 16px\">Confirm your SplitInk email</h2>",
    `<p>Hi ${safeName},</p>`,
    `<p>Open the link below to verify <strong>${escapeHtml(email)}</strong>.</p>`,
    `<p style="margin:24px 0"><a href="${safeLink}" style="background:#1f6f5c;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block">Confirm email</a></p>`,
    `<p style="font-size:13px;color:#52606d">Or paste this link into your browser:<br><span style="word-break:break-all">${safeLink}</span></p>`,
    '<p style="font-size:13px;color:#52606d">If you did not create an account, ignore this email.</p>',
    "</div>",
  ].join("");
  return {
    subject: "Confirm your SplitInk email",
    text,
    html,
  };
}

function passwordResetEmail(email, link, name) {
  const safeLink = escapeHtml(link);
  const safeName = escapeHtml(name || "there");
  const text = [
    "Reset your SplitInk password",
    "",
    `Hi ${name || "there"},`,
    "",
    `Open this link to choose a new password for ${email}:`,
    link,
    "",
    "The link expires soon and can be used once.",
    "If you did not ask for a reset, ignore this email. Your password stays the same.",
  ].join("\n");
  const html = [
    '<div style="font-family:Arial,Helvetica,sans-serif;line-height:1.5;color:#1f2933;max-width:520px;margin:0 auto;padding:24px">',
    '<h2 style="margin:0 0 16px">Reset your SplitInk password</h2>',
    `<p>Hi ${safeName},</p>`,
    `<p>Open the link below to choose a new password for <strong>${escapeHtml(email)}</strong>.</p>`,
    `<p style="margin:24px 0"><a href="${safeLink}" style="background:#1f6f5c;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block">Choose a new password</a></p>`,
    `<p style="font-size:13px;color:#52606d">Or paste this link into your browser:<br><span style="word-break:break-all">${safeLink}</span></p>`,
    '<p style="font-size:13px;color:#52606d">The link expires soon and can be used once. If you did not ask for a reset, ignore this email. Your password stays the same.</p>',
    "</div>",
  ].join("");
  return {
    subject: "Reset your SplitInk password",
    text,
    html,
  };
}

async function sendBrevoMessage(email, message) {
  try {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": BREVO_API_KEY,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        sender: { name: BREVO_SENDER_NAME, email: BREVO_SENDER_EMAIL },
        to: [{ email }],
        subject: message.subject,
        htmlContent: message.html,
        textContent: message.text,
      }),
    });
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }

    if (response.ok) return { sent: true };

    const detail = isObject(data) && (data.message || data.error || data.code);
    const safeDetail = typeof detail === "string" ? detail.slice(0, 180) : "";
    console.error("sendBrevoEmail failed", {
      status: response.status,
      detail: safeDetail,
    });

    if (response.status === 429) return { sent: false, reason: "rate" };
    if (response.status === 401 || response.status === 403) {
      return { sent: false, reason: "auth", detail: safeDetail };
    }
    if (response.status === 400) {
      return { sent: false, reason: "invalid", detail: safeDetail };
    }
    return {
      sent: false,
      reason: response.status >= 500 ? "server" : "unknown",
      detail: safeDetail,
    };
  } catch (error) {
    console.error("sendBrevoEmail failed", {
      message: String(error?.message || "").slice(0, 180),
    });
    return { sent: false, reason: "server" };
  }
}

async function sendBrevoEmail(email, link, name) {
  return sendBrevoMessage(email, confirmationEmail(email, link, name));
}

/**
 * Send the recovery link through Brevo. Unknown or unconfirmed addresses are
 * skipped quietly, so the endpoint never reveals whether an account exists.
 */
async function sendPasswordResetViaBrevo(email, user) {
  try {
    if (!user) return { sent: true, skipped: true };
    if (!user.email_confirmed_at && !user.confirmed_at) {
      return { sent: true, skipped: true };
    }
    const link = await createRecoveryLink(email);
    return await sendBrevoMessage(
      email,
      passwordResetEmail(email, link, user?.user_metadata?.name),
    );
  } catch (error) {
    console.error("sendPasswordResetViaBrevo failed", {
      status: error?.status || null,
      message: String(error?.message || "").slice(0, 180),
    });
    if (error?.status === 429) return { sent: false, reason: "rate" };
    if (error?.status === 400 || error?.status === 422) {
      return { sent: false, reason: "invalid" };
    }
    return { sent: false, reason: "server" };
  }
}

/**
 * Send the confirmation link through Brevo's HTTP API. This bypasses Supabase
 * SMTP, so a broken SMTP hostname or DNS lookup no longer blocks signups.
 */
async function sendVerificationViaBrevo(email, user) {
  try {
    let target = user;
    if (!target) {
      target = await findAuthUser(email);
      // Unknown or already confirmed: behave like Supabase resend and stay
      // quiet, so the API does not reveal whether an address has an account.
      if (!target) return { sent: true, skipped: true };
      if (target.email_confirmed_at || target.confirmed_at) {
        return { sent: true, skipped: true };
      }
    }

    const link = await createConfirmationLink(email);
    return await sendBrevoEmail(email, link, target?.user_metadata?.name);
  } catch (error) {
    console.error("sendVerificationViaBrevo failed", {
      status: error?.status || null,
      message: String(error?.message || "").slice(0, 180),
    });
    if (error?.status === 429) return { sent: false, reason: "rate" };
    if (error?.status === 400 || error?.status === 422) {
      return { sent: false, reason: "invalid" };
    }
    return { sent: false, reason: "server" };
  }
}

/**
 * Ask Supabase Auth to send the signup confirmation link. Used only when the
 * Brevo HTTP API environment variables are not set.
 */
async function sendVerificationViaSupabase(email) {
  const redirectTo = `${APP_URL}/login?verified=1`;
  try {
    const response = await fetch(
      `${SUPABASE_URL}/auth/v1/resend?redirect_to=${encode(redirectTo)}`,
      {
        method: "POST",
        headers: {
          apikey: SERVICE_KEY,
          Authorization: `Bearer ${SERVICE_KEY}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ type: "signup", email }),
      },
    );
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }

    if (response.ok) return { sent: true };

    const detail =
      isObject(data) &&
      (data.msg || data.message || data.error_description || data.error);
    const safeDetail =
      typeof detail === "string" ? detail.slice(0, 180) : "";
    console.error("sendVerificationViaSupabase failed", {
      status: response.status,
      detail: safeDetail,
    });

    if (response.status === 429) return { sent: false, reason: "rate" };
    if (response.status === 400 || response.status === 422) {
      return { sent: false, reason: "invalid", detail: safeDetail };
    }
    if (response.status >= 500) {
      // GoTrue reports a broken SMTP setup (bad host, rejected sender,
      // wrong login) as a 500. Keep the raw text in the server log only.
      return { sent: false, reason: "server", detail: safeDetail };
    }
    return { sent: false, reason: "unknown", detail: safeDetail };
  } catch (error) {
    console.error("sendVerificationViaSupabase failed", error);
    return { sent: false, reason: "error" };
  }
}

async function sendVerificationEmail(email, user = null) {
  if (brevoConfigured()) return sendVerificationViaBrevo(email, user);
  return sendVerificationViaSupabase(email);
}

/**
 * Ask Supabase Auth to send its recovery email. Used only when Brevo is not
 * configured. The template redirect must point back to /login?reset=1.
 */
async function sendPasswordResetViaSupabase(email) {
  const redirectTo = `${APP_URL}/login?reset=1`;
  try {
    const response = await fetch(
      `${SUPABASE_URL}/auth/v1/recover?redirect_to=${encode(redirectTo)}`,
      {
        method: "POST",
        headers: {
          apikey: SERVICE_KEY,
          Authorization: `Bearer ${SERVICE_KEY}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ email }),
      },
    );
    if (response.ok) return { sent: true };
    const detail = response.status;
    console.error("sendPasswordResetViaSupabase failed", { status: detail });
    if (response.status === 429) return { sent: false, reason: "rate" };
    return { sent: false, reason: "server" };
  } catch (error) {
    console.error("sendPasswordResetViaSupabase failed", {
      message: String(error?.message || "").slice(0, 180),
    });
    return { sent: false, reason: "error" };
  }
}

async function sendPasswordResetEmail(email, user = null) {
  if (brevoConfigured()) return sendPasswordResetViaBrevo(email, user);
  return sendPasswordResetViaSupabase(email);
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email || "",
    name:
      user.user_metadata?.name ||
      user.user_metadata?.full_name ||
      user.email?.split("@")[0] ||
      "Friend",
  };
}

async function verifyToken(req) {
  const header = req.headers?.authorization;
  const match =
    typeof header === "string" ? /^Bearer\s+(.+)$/i.exec(header.trim()) : null;
  const token = match?.[1].trim() || cookie(req, "__Host-splice");
  if (!token) throw new HttpError(401, "Unauthorized");

  let user;
  try {
    user = await supabaseFetch("/auth/v1/user", {
      authToken: token,
    });
  } catch (error) {
    if (error.status === 401 || error.status === 403) {
      throw new HttpError(401, "Session expired");
    }
    throw error;
  }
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

const GROUP_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JOIN_CODE_RE = /^[A-Z0-9]{4,12}$/;
const MAX_GROUP_BYTES = 1.5 * 1024 * 1024;
const JOIN_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const RECEIPT_DATA_RE =
  /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp|heic|heif|tiff?);base64,[A-Za-z0-9+/=\s]+$/i;
const MAX_RECEIPT_CHARS = 500_000;

function makeJoinCode() {
  let code = "";
  for (let index = 0; index < 6; index += 1) {
    code += JOIN_CODE_ALPHABET[randomInt(JOIN_CODE_ALPHABET.length)];
  }
  return code;
}

/**
 * Receipts are shared with every group member and rendered as links. Accept
 * only raster image data URLs, so a crafted `javascript:` URL can never run.
 */
function safeReceipt(value) {
  if (validKey(value?.key)) return {key:value.key};
  if (!isObject(value)) return null;
  const dataUrl = typeof value.dataUrl === "string" ? value.dataUrl : "";
  if (
    !dataUrl ||
    dataUrl.length > MAX_RECEIPT_CHARS ||
    !RECEIPT_DATA_RE.test(dataUrl)
  ) {
    return null;
  }
  return {
    ...value,
    dataUrl,
    name: typeof value.name === "string" ? value.name.slice(0, 120) : "",
  };
}

function sanitizeExpenses(value) {
  if (!Array.isArray(value)) return [];
  return value.map((expense) => {
    if (!isObject(expense) || expense.receipt === undefined) return expense;
    const receipt = safeReceipt(expense.receipt);
    return receipt ? { ...expense, receipt } : { ...expense, receipt: null };
  });
}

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
    expenses: sanitizeExpenses(value?.expenses),
    settlements: Array.isArray(value?.settlements) ? value.settlements : [],
    activity: Array.isArray(value?.activity) ? value.activity : [],
  };
}

function validateGroupDoc(value) {
  if (!isObject(value) || !isObject(value.group)) {
    throw new HttpError(400, "Group document must be an object");
  }
  const group = value.group;
  if (typeof group.id !== "string" || !GROUP_ID_RE.test(group.id)) {
    throw new HttpError(400, "Group id is invalid");
  }
  if (typeof group.name !== "string" || !group.name.trim()) {
    throw new HttpError(400, "Group name is required");
  }
  for (const key of ["expenses", "settlements", "activity"]) {
    if (!Array.isArray(value[key])) {
      throw new HttpError(400, `Group ${key} must be an array`);
    }
  }
  if (
    !Array.isArray(group.memberIds) ||
    group.memberIds.length > 50 ||
    !group.memberIds.every(
      (id) => typeof id === "string" && UUID_RE.test(id),
    )
  ) {
    throw new HttpError(400, "Group members are invalid");
  }
  if (
    group.formerMemberIds !== undefined &&
    (!Array.isArray(group.formerMemberIds) ||
      !group.formerMemberIds.every(
        (id) => typeof id === "string" && UUID_RE.test(id),
      ))
  ) {
    throw new HttpError(400, "Group former members are invalid");
  }
  if (JSON.stringify(value).length > MAX_GROUP_BYTES) {
    throw new HttpError(413, "Group data is too large");
  }
  return normalizeGroupDoc(value);
}

async function ensureProfile(user) {
  if (!isObject(user) || typeof user.id !== "string" || !UUID_RE.test(user.id)) {
    throw new HttpError(401, "Unauthorized");
  }
  const rows = await supabaseFetch(
    `/rest/v1/profiles?id=eq.${encode(user.id)}&select=id,name,email,avatar&limit=1`,
  );
  if (Array.isArray(rows) && rows[0]) return rows[0];

  const profile = {
    id: user.id,
    name:
      user.user_metadata?.name ||
      user.user_metadata?.full_name ||
      user.email?.split("@")[0] ||
      "Friend",
    email: normalizeEmail(user.email),
  };
  await supabaseFetch("/rest/v1/profiles", {
    method: "POST",
    prefer: "resolution=ignore-duplicates",
    body: profile,
  });
  return profile;
}

function groupRowMeta(row, doc) {
  doc.group.revision = Number(row.revision) || 1;
  doc.group.joinCode = row.join_code;
  doc.group.createdBy = row.created_by;
  return doc;
}

async function listProfilesForUser(user) {
  const userIds = new Set([user.id]);
  const memberships = await supabaseFetch(
    `/rest/v1/group_members?user_id=eq.${encode(user.id)}&status=eq.active&select=group_id`,
  );
  const groupIds = (Array.isArray(memberships) ? memberships : [])
    .map((row) => row.group_id)
    .filter((id) => typeof id === "string" && GROUP_ID_RE.test(id));

  if (groupIds.length) {
    const rows = await supabaseFetch(
      `/rest/v1/group_members?group_id=in.(${groupIds.map(encode).join(",")})&select=user_id`,
    );
    for (const row of Array.isArray(rows) ? rows : []) {
      if (typeof row.user_id === "string" && UUID_RE.test(row.user_id)) {
        userIds.add(row.user_id);
      }
    }
  }

  const ids = Array.from(userIds);
  // Shared profiles expose display names and avatar choices. A sign-in email is private to
  // its owner, so keep it only on the caller's own row.
  const rows = await supabaseFetch(
    `/rest/v1/profiles?id=in.(${ids.map(encode).join(",")})&select=id,name,email,avatar&order=name.asc`,
  );
  return Array.isArray(rows)
    ? rows.map((row) =>
      row.id === user.id ? row : { id: row.id, name: row.name, avatar: row.avatar },
    )
    : [];
}

async function getGroupRow(groupId) {
  const rows = await supabaseFetch(
    `/rest/v1/groups?id=eq.${encode(groupId)}&select=id,join_code,data,created_by,revision,deleted_at&limit=1`,
  );
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

async function getMembership(groupId, userId) {
  const rows = await supabaseFetch(
    `/rest/v1/group_members?group_id=eq.${encode(groupId)}&user_id=eq.${encode(userId)}&select=status&limit=1`,
  );
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

async function insertGroupRow(groupId, doc, joinCode, createdBy) {
  doc.group.revision = 1;
  doc.group.joinCode = joinCode;
  doc.group.createdBy = createdBy;
  await supabaseFetch("/rest/v1/groups", {
    method: "POST",
    body: {
      id: groupId,
      join_code: joinCode,
      data: doc,
      created_by: createdBy,
      revision: 1,
      updated_at: new Date().toISOString(),
    },
  });
  return doc;
}

async function updateGroupRow(
  groupId,
  doc,
  joinCode,
  createdBy,
  expectedRevision,
) {
  const revision = expectedRevision + 1;
  doc.group.revision = revision;
  doc.group.joinCode = joinCode;
  doc.group.createdBy = createdBy;
  const rows = await supabaseFetch(
    `/rest/v1/groups?id=eq.${encode(groupId)}&revision=eq.${expectedRevision}&deleted_at=is.null`,
    {
      method: "PATCH",
      prefer: "return=representation",
      body: {
        data: doc,
        join_code: joinCode,
        revision,
        updated_at: new Date().toISOString(),
      },
    },
  );
  if (!Array.isArray(rows) || !rows[0]) return null;
  return doc;
}

async function setMemberships(groupId, doc) {
  const active = Array.from(new Set(doc.group.memberIds));
  const activeSet = new Set(active);
  const former = Array.from(
    new Set(doc.group.formerMemberIds.filter((id) => !activeSet.has(id))),
  );
  const rows = [
    ...active.map((userId) => ({
      group_id: groupId,
      user_id: userId,
      status: "active",
    })),
    ...former.map((userId) => ({
      group_id: groupId,
      user_id: userId,
      status: "former",
    })),
  ];

  if (rows.length) {
    // Upsert first. A failed insert must not leave the group without members.
    await supabaseFetch("/rest/v1/group_members", {
      method: "POST",
      prefer: "resolution=merge-duplicates",
      body: rows,
    });
    await supabaseFetch(
      `/rest/v1/group_members?group_id=eq.${encode(groupId)}&user_id=not.in.(${rows
        .map((row) => encode(row.user_id))
        .join(",")})`,
      { method: "DELETE" },
    );
  } else {
    await supabaseFetch(
      `/rest/v1/group_members?group_id=eq.${encode(groupId)}`,
      { method: "DELETE" },
    );
  }
}

async function readGroupDocument(groupId) {
  const row = await getGroupRow(groupId);
  if (!row || row.deleted_at) throw new HttpError(404, "Group not found");
  return { row, doc: groupRowMeta(row, normalizeGroupDoc(row.data)) };
}

async function groupResponse(user, doc) {
  await publish([doc], SUPABASE_URL, SERVICE_KEY);
  return {
    group: doc,
    users: await listProfilesForUser(user),
    profile: await ensureProfile(user),
  };
}

async function saveGroupMutation(row, doc) {
  const expectedRevision = Number(row.revision) || 1;
  return updateGroupRow(
    row.id,
    doc,
    row.join_code,
    row.created_by,
    expectedRevision,
  );
}

async function mutateGroup(groupId, mutate) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { row, doc } = await readGroupDocument(groupId);
    const next = mutate(doc);
    if (!next) return doc;
    const saved = await saveGroupMutation(row, next);
    if (saved) {
      await setMemberships(groupId, saved);
      return saved;
    }
  }
  throw new HttpError(409, "Group changed on another device. Try again.");
}

function sanitizeIntent(body) {
  const source = isObject(body) && isObject(body.intent) ? body.intent : body;
  const input = {};
  for (const key of INTENT_KEYS) {
    if (isObject(source) && source[key] !== undefined) input[key] = source[key];
  }
  if (!input.id) input.id = randomUUID();
  const id = String(input.id).slice(0, 128);
  const amount = Number(input.amount);
  const checkoutUrl = String(input.checkoutUrl ?? "").slice(0, 2048);

  return {
    id,
    groupId: String(input.groupId ?? "").slice(0, 64),
    from: String(input.from ?? "").slice(0, 128),
    to: String(input.to ?? "").slice(0, 128),
    amount: Number.isFinite(amount) ? amount : 0,
    method: String(input.method ?? "").slice(0, 40),
    note: String(input.note ?? "").slice(0, 1000),
    // A demo checkout link must be a normal web URL. Never allow javascript:.
    checkoutUrl: /^https?:\/\//i.test(checkoutUrl) ? checkoutUrl : "",
    reference: String(input.reference || `SPI-${id}`).slice(0, 128),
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
  await throttle(req, "register", 10, 10 * 60 * 1000);
  const body = await readJson(req);
  const email = normalizeEmail(body.email);
  const name =
    typeof body.name === "string" ? body.name.trim().slice(0, 40) : "";

  if (!isValidEmail(email)) throw new HttpError(400, "Invalid email");
  if (!isValidPassword(body.password)) {
    throw new HttpError(400, "Password must have 8 to 128 characters");
  }
  if (!name) throw new HttpError(400, "Name is required");

  let createdUser = null;
  try {
    // Always create unconfirmed. The user cannot sign in until the emailed
    // link is opened, even if the Supabase project has confirmations off.
    createdUser = await supabaseFetch("/auth/v1/admin/users", {
      method: "POST",
      body: {
        email,
        password: body.password,
        email_confirm: false,
        user_metadata: { name },
      },
    });
  } catch (error) {
    if (!isDuplicateEmail(error)) throw error;
    // Re-registering an unconfirmed address resends the link. GoTrue quietly
    // ignores the request when the address is already confirmed.
  }

  const delivery = await sendVerificationEmail(email, createdUser);
  send(res, 200, {
    verificationRequired: true,
    email,
    emailSent: delivery.sent,
    emailProblem: delivery.sent ? null : delivery.reason,
  });
}

async function buildSessionPayload(user, accessToken, profile) {
  const resolvedProfile = profile || (await ensureProfile(user));
  const state = prepareState(await readState(user.id));
  state.profile = {
    ...state.profile,
    id: resolvedProfile.id,
    name: resolvedProfile.name,
    avatar: resolvedProfile.avatar || "",
    email: resolvedProfile.email,
    currency: "PHP",
  };
  return {
    token: "cookie",
    user: publicUser(user),
    profile: resolvedProfile,
    state,
  };
}

async function handleLogin(req, res) {
  await throttle(req, "login", 15, 10 * 60 * 1000);
  const body = await readJson(req);
  const email = normalizeEmail(body.email);

  let session;
  try {
    session = await supabaseFetch("/auth/v1/token?grant_type=password", {
      method: "POST",
      body: { email, password: body.password },
    });
  } catch (error) {
    if (isEmailNotConfirmed(error)) throw unverifiedLoginError();
    if (error.status === 400 || error.status === 401) {
      throw new HttpError(401, "Invalid email or password");
    }
    throw error;
  }

  // Enforce the check here too, so a project with Supabase confirmations off
  // still cannot sign in before the account is verified.
  if (
    !session.user?.email_confirmed_at &&
    !session.user?.confirmed_at
  ) {
    throw unverifiedLoginError();
  }

  const profile = await ensureProfile(session.user);
  sessionCookies(res, session.access_token, session.refresh_token);
  send(
    res,
    200,
    await buildSessionPayload(session.user, session.access_token, profile),
  );
}

function requestOrigin(req) {
  const url = new URL(req.url || "/", "http://localhost");
  const requested = normalizeOrigin(url.searchParams.get("origin") || "");
  if (!requested) return APP_URL;
  if (!isAllowedOrigin(requested)) {
    throw new HttpError(400, "Origin not allowed");
  }
  return requested;
}

async function handleOAuthUrl(req, res) {
  await throttle(req, "oauth-url", 30, 10 * 60 * 1000);
  const origin = requestOrigin(req);
  const redirectTo = `${origin}/login?oauth=1`;
  let url;
  try {
    url = buildGoogleAuthorizeUrl({
      supabaseUrl: SUPABASE_URL,
      redirectTo,
    });
  } catch {
    throw new HttpError(503, "Google sign-in is not configured");
  }
  send(res, 200, { url, redirectTo });
}

async function handleOAuthSession(req, res) {
  await throttle(req, "oauth-session", 30, 10 * 60 * 1000);
  const body = await readJson(req);
  const accessToken =
    typeof body.accessToken === "string" ? body.accessToken.trim() : "";
  if (accessToken.length < 20 || accessToken.length > 4096) {
    throw new HttpError(400, "Google sign-in failed. Try again.");
  }

  let user;
  try {
    user = await supabaseFetch("/auth/v1/user", { authToken: accessToken });
  } catch (error) {
    if ([400, 401, 403].includes(error.status)) {
      throw new HttpError(401, "Google sign-in failed. Try again.");
    }
    throw error;
  }
  if (!isObject(user) || typeof user.id !== "string") {
    throw new HttpError(401, "Google sign-in failed. Try again.");
  }

  const refresh = typeof body.refreshToken === "string" && /^[a-zA-Z0-9._~-]{8,1024}$/.test(body.refreshToken)
    ? body.refreshToken : "";
  const payload = await buildSessionPayload(user, accessToken);
  sessionCookies(res, accessToken, refresh);
  send(res, 200, payload);
}

async function handleDeleteAccount(req, res, user) {
  await throttle(req, "delete-account", 5, 10 * 60 * 1000);
  const body = await readJson(req);
  if (!confirmedDeletion(body, user.id)) {
    throw new HttpError(400, "Type DELETE to confirm this account.");
  }

  // Keep shared groups alive. Transfer ownership and keep the deleted user as
  // a former member so other members keep their historical balances.
  const memberRows = await supabaseFetch(
    `/rest/v1/group_members?user_id=eq.${encode(user.id)}&select=group_id`,
  );
  const createdRows = await supabaseFetch(
    `/rest/v1/groups?created_by=eq.${encode(user.id)}&deleted_at=is.null&select=id`,
  );
  const invites = await supabaseFetch("/rest/v1/groups?deleted_at=is.null&select=id&data->group->pendingMemberIds=cs."+encode(JSON.stringify([user.id])));
  const groupIds = new Set(
    [...invites,...(Array.isArray(memberRows) ? memberRows : []), ...(Array.isArray(createdRows) ? createdRows : [])]
      .map((row) => row.group_id || row.id)
      .filter((id) => typeof id === "string" && GROUP_ID_RE.test(id)),
  );

  for (const groupId of groupIds) {
    const row = await getGroupRow(groupId);
    if (!row || row.deleted_at) continue;
    const doc = normalizeGroupDoc(row.data);
    const group = doc.group;
    const involved =
      group.memberIds.includes(user.id) ||
      group.pendingMemberIds.includes(user.id) ||
      group.formerMemberIds.includes(user.id) ||
      row.created_by === user.id;
    if (!involved) continue;

    if (group.wallets) delete group.wallets[user.id];
    group.memberIds = group.memberIds.filter((id) => id !== user.id);
    group.pendingMemberIds = group.pendingMemberIds.filter(
      (id) => id !== user.id,
    );
    if (row.data.group.memberIds.includes(user.id) && !group.formerMemberIds.includes(user.id)) {
      group.formerMemberIds.push(user.id);
    }

    let createdBy = row.created_by;
    if (createdBy === user.id) {
      const successorRows = await supabaseFetch(
        `/rest/v1/group_members?group_id=eq.${encode(groupId)}&user_id=neq.${encode(user.id)}&status=eq.active&select=user_id&limit=1`,
      );
      const successor =
        Array.isArray(successorRows) && successorRows[0]
          ? successorRows[0].user_id
          : null;
      if (!successor) {
        await supabaseFetch(
          `/rest/v1/groups?id=eq.${encode(groupId)}`,
          { method: "DELETE" },
        );
        continue;
      }
      createdBy = successor;
      group.createdBy = successor;
    }

    const revision = (Number(row.revision) || 1) + 1;
    group.revision = revision;
    const updated = await supabaseFetch(`/rest/v1/groups?id=eq.${encode(groupId)}&revision=eq.${revision-1}`, {
      method: "PATCH",
      prefer: "return=representation",
      body: {
        data: doc,
        created_by: createdBy,
        revision,
        updated_at: new Date().toISOString(),
      },
    });
    if (!updated?.length) throw new HttpError(409,"Group changed. Retry account deletion.");
  }

  await supabaseFetch(`/auth/v1/admin/users/${encode(user.id)}`, {
    method: "DELETE",
  });
  await unsubscribe(user.id).catch(()=>{});
  sessionCookies(res);
  send(res, 200, { ok: true, deleted: true });
}

async function handleResendVerification(req, res) {
  await throttle(req, "resend", 5, 10 * 60 * 1000);
  const body = await readJson(req);
  const email = normalizeEmail(body.email);
  if (!isValidEmail(email)) throw new HttpError(400, "Invalid email");

  const delivery = await sendVerificationEmail(email);
  if (!delivery.sent) {
    if (delivery.reason === "rate") {
      throw new HttpError(
        429,
        "Too many confirmation emails. Wait for the hourly limit to reset, then try again.",
      );
    }
    if (delivery.reason === "auth") {
      throw new HttpError(
        502,
        "The Brevo API key was rejected. Check the server mail settings.",
      );
    }
    if (delivery.reason === "invalid") {
      throw new HttpError(
        502,
        brevoConfigured()
          ? "Brevo rejected the sender address. Check BREVO_SENDER_EMAIL."
          : "Could not send the verification email. Try again in a moment.",
      );
    }
    if (delivery.reason === "server") {
      throw new HttpError(
        502,
        brevoConfigured()
          ? "The Brevo mail sender is not working. Check the server mail settings."
          : "The mail sender is not working. Check the Supabase SMTP settings.",
      );
    }
    throw new HttpError(
      502,
      "Could not send the verification email. Try again in a moment.",
    );
  }
  // Same response for known and unknown addresses, to avoid email enumeration.
  send(res, 200, { ok: true });
}

async function handlePasswordResetRequest(req, res) {
  await throttle(req, "password-reset", 5, 15 * 60 * 1000);
  const body = await readJson(req);
  const email = normalizeEmail(body.email);
  if (!isValidEmail(email)) throw new HttpError(400, "Invalid email");

  // Always answer the same way. A missing account is not an error here, and
  // a mail failure is logged instead of exposed to the browser.
  try {
    const user = await findAuthUser(email);
    const delivery = await sendPasswordResetEmail(email, user);
    if (!delivery.sent) {
      console.error("password reset delivery failed", {
        reason: delivery.reason || "unknown",
      });
    }
  } catch (error) {
    console.error("password reset request failed", {
      status: error?.status || null,
      message: String(error?.message || "").slice(0, 180),
    });
  }
  send(res, 200, { ok: true });
}

async function handlePasswordResetConfirm(req, res) {
  await throttle(req, "password-reset-confirm", 10, 15 * 60 * 1000);
  const body = await readJson(req);
  if (!isValidPassword(body.password)) {
    throw new HttpError(400, "Password must have 8 to 128 characters");
  }

  const recoveryToken =
    typeof body.token === "string" ? body.token.trim() : "";
  const accessToken =
    typeof body.accessToken === "string" ? body.accessToken.trim() : "";
  if (!accessToken && (recoveryToken.length < 20 || recoveryToken.length > 512)) {
    throw new HttpError(400, "Reset link is invalid or expired");
  }

  let sessionToken = accessToken;
  if (!sessionToken) {
    try {
      const verified = await supabaseFetch("/auth/v1/verify", {
        method: "POST",
        body: { type: "recovery", token_hash: recoveryToken },
      });
      sessionToken =
        typeof verified?.access_token === "string" ? verified.access_token : "";
    } catch (error) {
      console.error("recovery token verify failed", {
        status: error?.status || null,
      });
      throw new HttpError(400, "Reset link is invalid or expired");
    }
  }
  if (!sessionToken) throw new HttpError(400, "Reset link is invalid or expired");

  try {
    await supabaseFetch("/auth/v1/user", {
      method: "PUT",
      authToken: sessionToken,
      body: { password: body.password },
    });
  } catch (error) {
    if ([400, 401, 403, 422].includes(error?.status)) {
      throw new HttpError(400, "Reset link is invalid or expired");
    }
    throw error;
  }
  await supabaseFetch("/auth/v1/logout?scope=global", { method:"POST", authToken:sessionToken }).catch(() => {});
  sessionCookies(res);
  send(res, 200, { ok: true });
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

async function handleGetGroups(res, user) {
  const profile = await ensureProfile(user);
  const memberships = await supabaseFetch(
    `/rest/v1/group_members?user_id=eq.${encode(user.id)}&status=eq.active&select=group_id`,
  );
  const ids = (Array.isArray(memberships) ? memberships : [])
    .map((row) => row.group_id)
    .filter((id) => typeof id === "string" && GROUP_ID_RE.test(id));

  let docs = [];
  if (ids.length) {
    const rows = await supabaseFetch(
      `/rest/v1/groups?id=in.(${ids.map(encode).join(",")})&deleted_at=is.null&select=data,created_by,join_code,revision&order=updated_at.desc`,
    );
    docs = (Array.isArray(rows) ? rows : [])
      .filter((row) => isObject(row.data?.group))
      .map((row) => groupRowMeta(row, normalizeGroupDoc(row.data)));
  }

  send(res, 200, {
    profile,
    groups: docs,
    users: await listProfilesForUser(user),
  });
}

async function handlePutGroups(req, res, user) {
  await ensureProfile(user);
  const body = await readJson(req);
  const items = Array.isArray(body.groups) ? body.groups : [];
  const deletedIds = (
    Array.isArray(body.deletedIds) ? body.deletedIds : []
  ).filter((id) => typeof id === "string" && GROUP_ID_RE.test(id));

  if (items.length > 50) throw new HttpError(413, "Too many groups");

  const saved = [];
  const conflicts = [];
  const reminders = new Set();
  const removedIds = new Set();

  for (const raw of items) {
    const doc = validateGroupDoc(raw);
    const groupId = doc.group.id;
    const incomingRevision = Math.max(
      0,
      Math.trunc(Number(doc.group.revision) || 0),
    );
    const existing = await getGroupRow(groupId);

    if (existing?.deleted_at) {
      removedIds.add(groupId);
      continue;
    }

    if (existing) {
      const membership = await getMembership(groupId, user.id);
      if (membership?.status !== "active") {
        removedIds.add(groupId);
        continue;
      }

      const expectedRevision = Number(existing.revision) || 1;
      if (incomingRevision !== expectedRevision) {
        conflicts.push(
          groupRowMeta(existing, normalizeGroupDoc(existing.data)),
        );
        continue;
      }

      if (!canSaveGroup(existing.data, doc, user.id, existing.created_by)) throw new HttpError(403, "Only the group owner can manage membership and settings");
      if (!validWalletChanges(existing.data, doc, user.id)) {
        throw new HttpError(403, "Invalid wallet payment or reviewer");
      }
      const recent = existing.data.activity.filter(e=>e.type==="reminder");
      const added = doc.activity.filter(e=>e.type==="reminder" && !recent.some(old=>old.id===e.id));
      for (const entry of added) {
        if (added.length>1 || entry.userId!==user.id || !existing.data.group.memberIds.includes(entry.targetUserId) ||
            entry.targetUserId===user.id) throw new HttpError(400,"Invalid reminder");
        if (recent.some(e=>e.userId===user.id && e.targetUserId===entry.targetUserId &&
          Date.now()-Date.parse(e.date)<86400000)) throw new HttpError(429,"Already reminded today");
        await throttle(req,"remind",10,60000);
        entry.date=new Date().toISOString();
      }
      const savedDoc = await updateGroupRow(
        groupId,
        doc,
        existing.join_code,
        existing.created_by,
        expectedRevision,
      );
      if (!savedDoc) {
        const fresh = await getGroupRow(groupId);
        if (!fresh || fresh.deleted_at) {
          removedIds.add(groupId);
          continue;
        }
        const freshMembership = await getMembership(groupId, user.id);
        if (freshMembership?.status === "active") {
          conflicts.push(groupRowMeta(fresh, normalizeGroupDoc(fresh.data)));
        } else {
          removedIds.add(groupId);
        }
        continue;
      }
      await setMemberships(groupId, savedDoc);
      if(added.length) reminders.add(added[0].targetUserId);
      saved.push(savedDoc);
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

    let joinCode = makeJoinCode();
    let inserted = false;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        await insertGroupRow(groupId, doc, joinCode, user.id);
        inserted = true;
        break;
      } catch (error) {
        const duplicate =
          error.status === 409 || /duplicate|unique/i.test(error.message);
        if (!duplicate) throw error;

        const collision = await getGroupRow(groupId);
        if (collision) {
          if (collision.deleted_at) {
            removedIds.add(groupId);
          } else {
            const collisionMembership = await getMembership(groupId, user.id);
            if (collisionMembership?.status === "active") {
              conflicts.push(
                groupRowMeta(collision, normalizeGroupDoc(collision.data)),
              );
            } else {
              removedIds.add(groupId);
            }
          }
          break;
        }

        if (attempt >= 3) throw error;
        joinCode = makeJoinCode();
      }
    }
    if (!inserted) continue;
    await setMemberships(groupId, doc);
    saved.push(doc);
  }

  for (const groupId of deletedIds) {
    const existing = await getGroupRow(groupId);
    if (!existing || existing.deleted_at || existing.created_by !== user.id) {
      continue;
    }
    await supabaseFetch(`/rest/v1/groups?id=eq.${encode(groupId)}`, {
      method: "PATCH",
      body: {
        deleted_at: new Date().toISOString(),
        revision: (Number(existing.revision) || 1) + 1,
      },
    });
    await supabaseFetch(
      `/rest/v1/group_members?group_id=eq.${encode(groupId)}`,
      { method: "DELETE" },
    );
    removedIds.add(groupId);
  }

  await Promise.allSettled([...reminders].map(pushReminder));
  await publish(saved, SUPABASE_URL, SERVICE_KEY);
  send(res, 200, {
    ok: true,
    groups: saved,
    conflicts,
    deletedIds: Array.from(removedIds),
    users: await listProfilesForUser(user),
  });
}

async function handleJoinGroup(req, res, user) {
  await throttle(req, "join", 10, 10 * 60 * 1000);
  await ensureProfile(user);
  const body = await readJson(req);
  const code = String(body.code || "").trim().toUpperCase();
  if (!JOIN_CODE_RE.test(code)) {
    throw new HttpError(400, "Enter a valid join code");
  }

  const rows = await supabaseFetch(
    `/rest/v1/groups?join_code=eq.${encode(code)}&deleted_at=is.null&select=id&limit=1`,
  );
  const row = Array.isArray(rows) && rows[0] ? rows[0] : null;
  if (!row) throw new HttpError(404, "No group uses that code");

  const doc = await mutateGroup(row.id, (current) => {
    if (current.group.memberIds.includes(user.id)) return null;
    if (current.group.memberIds.length >= 50) {
      throw new HttpError(409, "This group already has 50 members");
    }
    current.group.memberIds = [...current.group.memberIds, user.id];
    current.group.formerMemberIds = current.group.formerMemberIds.filter(
      (id) => id !== user.id,
    );
    current.group.pendingMemberIds = current.group.pendingMemberIds.filter(
      (id) => id !== user.id,
    );
    current.activity = [
      {
        id: `a${randomUUID()}`,
        groupId: row.id,
        userId: user.id,
        type: "member_joined",
        targetUserId: user.id,
        date: new Date().toISOString(),
      },
      ...current.activity,
    ];
    return current;
  });

  send(res, 200, await groupResponse(user, doc));
}

async function handleAddGroupMember(req, res, user, groupId) {
  await throttle(req, "add-member", 30, 10 * 60 * 1000);
  const membership = await getMembership(groupId, user.id);
  if (!membership || membership.status !== "active") {
    throw new HttpError(403, "You are not a member of this group");
  }

  const row = await getGroupRow(groupId);
  if (row?.created_by !== user.id) throw new HttpError(403,"Owner only");
  const body = await readJson(req);
  const email = normalizeEmail(body.email);
  if (!isValidEmail(email)) throw new HttpError(400, "Invalid email");

  const profiles = await supabaseFetch(
    `/rest/v1/profiles?email=eq.${encode(email)}&select=id,name,email,avatar&limit=1`,
  );
  const target = Array.isArray(profiles) && profiles[0] ? profiles[0] : null;
  if (!target) {
    throw new HttpError(
      404,
      "No SplitInk account uses that email yet. Ask them to sign up first.",
    );
  }

  const doc = await mutateGroup(groupId, (current) => {
    if (current.group.memberIds.includes(target.id)) return null;
    if (current.group.memberIds.length >= 50) {
      throw new HttpError(409, "This group already has 50 members");
    }
    if (current.group.createdBy !== user.id) throw new HttpError(403,"Owner only");
    if (current.group.pendingMemberIds.length >= 49) throw new HttpError(409,"Too many invitations");
    current.group.pendingMemberIds = [...new Set([...current.group.pendingMemberIds,target.id])];
    return current;
  });

  send(res, 200, await groupResponse(user, doc));
}

async function handlePutProfile(req, res, user) {
  const body = await readJson(req);
  if (body.avatar !== undefined && !validAvatar(body.avatar)) {
    throw new HttpError(400, "Choose an available avatar.");
  }
  const avatar = body.avatar === undefined ? {} : { avatar: body.avatar };
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) throw new HttpError(400, "Name is required");

  const profile = {
    id: user.id,
    name: name.slice(0, 40),
    ...avatar,
    email: normalizeEmail(user.email),
    updated_at: new Date().toISOString(),
  };
  await supabaseFetch("/rest/v1/profiles", {
    method: "POST",
    prefer: "resolution=merge-duplicates",
    body: profile,
  });
  send(res, 200, { profile });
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
  applyCors(req, res);

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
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

    if (path !== "payments/webhook" && !trustedRequest(req, APP_URL)) {
      throw new HttpError(403, "Use the Spliceit site to make changes.");
    }
    if (path === "maintenance" && method === "GET") {
      const secret = process.env.CRON_SECRET;
      if (!secret || req.headers.authorization !== "Bearer " + secret) throw new HttpError(403, "Forbidden");
      const result = await sweepMedia(p_path => supabaseFetch("/rest/v1/rpc/spliceit_sweep", {
        method: "POST", body: { p_path },
      }), process.env.SPLICEIT_DELETE_ORPHANS === "1" && process.env.VERCEL_ENV === "production");
      return send(res, 200, result);
    }
    if (path === "auth/refresh" && method === "POST") {
      await throttle(req, "refresh", 30, 60000);
      const refresh_token = cookie(req, "__Host-renew");
      if (!refresh_token) throw new HttpError(401, "Sign in again");
      const session = await supabaseFetch("/auth/v1/token?grant_type=refresh_token", {
        method: "POST", body: { refresh_token },
      });
      if (!session?.access_token || !session.refresh_token) throw new HttpError(401, "Sign in again");
      sessionCookies(res, session.access_token, session.refresh_token);
      return send(res, 200, {ok:true});
    }
    if (path === "auth/logout" && method === "POST") {
      const token = cookie(req, "__Host-splice");
      sessionCookies(res);
      if (token) await supabaseFetch("/auth/v1/logout?scope=local", {method:"POST", authToken:token}).catch(() => {});
      return send(res, 200, {ok:true});
    }
    if (path === "auth/register" && method === "POST") {
      await handleRegister(req, res);
      return;
    }
    if (path === "auth/login" && method === "POST") {
      await handleLogin(req, res);
      return;
    }
    if (path === "auth/oauth/url" && method === "GET") {
      await handleOAuthUrl(req, res);
      return;
    }
    if (path === "auth/oauth/session" && method === "POST") {
      await handleOAuthSession(req, res);
      return;
    }
    if (path === "auth/resend" && method === "POST") {
      await handleResendVerification(req, res);
      return;
    }
    if (path === "auth/password-reset" && method === "POST") {
      await handlePasswordResetRequest(req, res);
      return;
    }
    if (path === "auth/password-reset/confirm" && method === "POST") {
      await handlePasswordResetConfirm(req, res);
      return;
    }
    if (path === "auth/me" && method === "GET") {
      const user = await verifyToken(req);
      const profile = await ensureProfile(user);
      send(res, 200, { user: publicUser(user), profile });
      return;
    }

    if (path === "account" && method === "DELETE") {
      const user = await verifyToken(req);
      await handleDeleteAccount(req, res, user);
      return;
    }

    if (path === "push") {
      const user = await verifyToken(req);
      await throttle(req,"push",10,60000);
      if (method === "GET") return send(res,200,{key:await publicKey()});
      if (method === "DELETE") {
        await unsubscribe(user.id);
        return send(res,200,{ok:true});
      }
      if (method === "POST") {
        const sub=await readJson(req);
        if(!validSubscription(sub)) throw new HttpError(400,"Unsupported push service");
        await subscribe(user.id,sub);
        return send(res,200,{ok:true});
      }
    }
    const media = /^media\/([a-zA-Z0-9_-]{1,64})(?:\/([a-f0-9.-]+))?$/.exec(path);
    if (media) {
      const user = await verifyToken(req);
      const [,groupId,key] = media;
      const row = await getGroupRow(groupId);
      if (!row || row.deleted_at || !row.data.group.memberIds.includes(user.id))
        throw new HttpError(403,"Group membership required");
      if (method === "POST" && !key) {
        await throttle(req,"images",30,60000);
        const image = await upload(groupId,(await readJson(req)).dataUrl);
        if (!image) throw new HttpError(400,"Invalid JPEG image");
        return send(res,200,image);
      }
      if (method === "GET" && validKey(key) && imageKeys(row.data).has(key)) {
        const image = await object("media/"+groupId+"/"+key);
        if (image.ok) return send(res,200,{dataUrl:"data:image/jpeg;base64,"+Buffer.from(await image.arrayBuffer()).toString("base64")});
      }
      throw new HttpError(404,"Image unavailable");
    }
    if (path === "invitations") {
      const user = await verifyToken(req);
      if (method === "GET") {
        const rows = await supabaseFetch("/rest/v1/groups?deleted_at=is.null&select=id,name:data->group->>name&data->group->pendingMemberIds=cs." + encode(JSON.stringify([user.id])));
        return send(res,200,{ invitations:rows });
      }
      if (method === "POST") {
        const {id,accept} = await readJson(req);
        if (!GROUP_ID_RE.test(id) || typeof accept !== "boolean") throw new HttpError(400,"Invalid answer");
        const doc = await mutateGroup(id, current => answerInvite(current,user.id,accept,HttpError));
        await publish([doc],SUPABASE_URL,SERVICE_KEY);
        return send(res,200,{ok:true});
      }
    }
    if (path === "groups/live" && method === "GET") {
      const user = await verifyToken(req);
      await stream(res, user.id, SUPABASE_URL, SERVICE_KEY);
      return;
    }
    if (path === "groups" && method === "GET") {
      const user = await verifyToken(req);
      await handleGetGroups(res, user);
      return;
    }
    if (path === "groups" && method === "PUT") {
      const user = await verifyToken(req);
      await handlePutGroups(req, res, user);
      return;
    }
    if (path === "groups/join" && method === "POST") {
      const user = await verifyToken(req);
      await handleJoinGroup(req, res, user);
      return;
    }
    const memberMatch = /^groups\/([^/]+)\/members$/.exec(path);
    if (memberMatch && method === "POST") {
      const user = await verifyToken(req);
      await handleAddGroupMember(
        req,
        res,
        user,
        decodeURIComponent(memberMatch[1]),
      );
      return;
    }
    if (path === "profile" && method === "PUT") {
      const user = await verifyToken(req);
      await handlePutProfile(req, res, user);
      return;
    }

    if (path === "state" && method === "GET") {
      const user = await verifyToken(req);
      const profile = await ensureProfile(user);
      const state = prepareState(await readState(user.id));
      state.profile = {
        ...state.profile,
        id: profile.id,
        name: profile.name,
        avatar: profile.avatar || "",
        email: profile.email,
        currency: "PHP",
      };
      send(res, 200, state);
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
    if (error.verificationRequired) payload.verificationRequired = true;
    if (path.startsWith("payments")) payload.demo = true;
    if (status === 500) console.error("Request failed", method, path.split("/")[0]);
    send(res, status, payload);
  }
}
