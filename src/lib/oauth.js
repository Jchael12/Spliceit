/**
 * Read the tokens Supabase puts in the URL fragment after an OAuth redirect.
 * The fragment never reaches the server, so the browser parses it and sends
 * only the access token to our own API.
 */
export function readOAuthHash(hash) {
  const raw = String(hash || "").replace(/^#/, "");
  const params = new URLSearchParams(raw);
  const accessToken = params.get("access_token") || "";
  const type = params.get("type") || "";
  const error =
    params.get("error_description") ||
    params.get("error") ||
    "";

  return {
    accessToken,
    type,
    error,
    isRecovery: Boolean(accessToken) && type === "recovery",
  };
}

/** Where Supabase should send the browser back after Google sign-in. */
export function oauthRedirectUrl(origin) {
  const base = String(origin || "").replace(/\/+$/, "");
  return `${base}/login?oauth=1`;
}
