export function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function toCents(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100);
}

/**
 * SplitInk uses one currency only: PHP (Philippine peso).
 * The optional currency argument stays for call-site compatibility.
 */
export function formatMoney(value, _currency = "PHP", options = {}) {
  const amount = Number(value) || 0;
  const { showSign = false, compactZero = false } = options;
  if (compactZero && Math.abs(amount) < 0.005) return formatMoney(0);

  const formatted = new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(amount));

  if (showSign) {
    if (amount > 0.004) return `+${formatted}`;
    if (amount < -0.004) return `-${formatted}`;
  }
  if (amount < -0.004) return `-${formatted}`;
  return formatted;
}

export function currencySymbol(_currency = "PHP") {
  return "₱";
}

export function parseAmount(value) {
  if (typeof value === "number") return value;
  const normalized = String(value ?? "")
    .replace(/,/g, ".")
    .replace(/[^0-9.-]/g, "");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function toDate(value) {
  if (!value) return null;
  if (value.length === 10) return new Date(`${value}T12:00:00`);
  return new Date(value);
}

export function formatDate(value) {
  const date = toDate(value);
  if (!date || Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
  }).format(date);
}

export function formatLongDate(value) {
  const date = toDate(value);
  if (!date || Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

export function formatDateTime(value) {
  const date = toDate(value);
  if (!date || Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function relativeTime(value) {
  const date = toDate(value);
  if (!date || Number.isNaN(date.getTime())) return "";

  const diffMs = Date.now() - date.getTime();
  const minutes = Math.round(diffMs / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.round(hours / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days}d ago`;
  return formatDate(date);
}

/** Split 100% into two-decimal shares, giving leftover hundredths to first people. */
export function evenPercentages(ids) {
  if (!ids.length) return {};
  const totalHundredths = 10000;
  const base = Math.floor(totalHundredths / ids.length);
  let remainder = totalHundredths - base * ids.length;

  return Object.fromEntries(
    ids.map((id) => {
      const extra = remainder > 0 ? 1 : 0;
      remainder -= extra;
      return [id, ((base + extra) / 100).toFixed(2)];
    }),
  );
}

/** Start every member with one equal weight for share-based splits. */
export function evenShares(ids) {
  return Object.fromEntries(ids.map((id) => [id, "1"]));
}

export function addRecurrence(dateISO, recurrence) {
  const date = toDate(dateISO);
  if (!date || Number.isNaN(date.getTime())) return todayISO();

  if (recurrence === "weekly") {
    date.setDate(date.getDate() + 7);
  } else if (recurrence === "monthly") {
    const day = date.getDate();
    date.setDate(1);
    date.setMonth(date.getMonth() + 1);
    const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    date.setDate(Math.min(day, lastDay));
  }

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function todayISO() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function firstName(name = "") {
  return name.split(" ")[0] || name;
}

export function initials(name = "") {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

export const PAYMENT_METHODS = [
  "GCash",
  "Maya",
  "PayPal",
  "Bank transfer",
  "Cash",
];

/** Demo deep links open the provider site. No payment is processed here. */
export function checkoutUrlFor(method) {
  const urls = {
    GCash: "https://www.gcash.com/",
    Maya: "https://maya.ph/",
    PayPal: "https://www.paypal.com/",
    "Bank transfer": "https://www.bsp.gov.ph/",
    Cash: null,
  };
  return urls[method] ?? null;
}

/** Receipt photos are stored as data URLs, so localStorage fills quickly. */
export const RECEIPT_LIMIT_BYTES = 300 * 1024;
export const RECEIPT_TOTAL_LIMIT_BYTES = 2 * 1024 * 1024;
export const STATE_SIZE_LIMIT_BYTES = 4 * 1024 * 1024;

const SAFE_RECEIPT_DATA_URL =
  /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp|heic|heif|tiff?);base64,[A-Za-z0-9+/=\s]+$/i;

/**
 * A receipt is shared with the whole group. Only return raster image data
 * URLs, so a crafted `javascript:` value can never become a link.
 */
export function safeReceiptUrl(value) {
  if (typeof value !== "string" || value.length > 500_000) return null;
  return SAFE_RECEIPT_DATA_URL.test(value) ? value : null;
}

/** Only normal web links may open from a payment request. */
export function safeHttpUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export const SPLIT_LABELS = {
  equal: "Equally",
  exact: "Exact amounts",
  percentage: "By percentage",
  shares: "By shares",
};

export const RECURRENCE_LABELS = {
  none: "One-time",
  weekly: "Every week",
  monthly: "Every month",
};
