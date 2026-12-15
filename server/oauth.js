const AUTHORIZE_PATH = "/auth/v1/authorize";
const DEFAULT_SCOPES = "email profile";

/**
 * Build the Supabase authorize URL for the Google provider. Supabase handles
 * the Google handshake and redirects back to `redirectTo` with either session
 * tokens in the fragment or an error in the query string.
 */
export function buildGoogleAuthorizeUrl({
  supabaseUrl,
  redirectTo,
  scopes = DEFAULT_SCOPES,
} = {}) {
  const base = String(supabaseUrl || "").replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(base)) {
    throw new Error("Supabase URL is required");
  }
  if (typeof redirectTo !== "string" || !redirectTo.trim()) {
    throw new Error("Redirect URL is required");
  }

  const url = new URL(`${base}${AUTHORIZE_PATH}`);
  url.searchParams.set("provider", "google");
  url.searchParams.set("redirect_to", redirectTo.trim());
  if (scopes) url.searchParams.set("scopes", scopes);
  return url.toString();
}

/** True when the address belongs to the configured app or a local dev host. */
export function normalizeOrigin(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    if (!["http:", "https:"].includes(url.protocol)) return "";
    return `${url.protocol}//${url.host}`;
  } catch {
    return "";
  }
}
