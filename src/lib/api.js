const TOKEN_KEY = "splitink.auth.token";

export function getToken() {
  try {
    return window.localStorage.getItem(TOKEN_KEY) || null;
  } catch {
    return null;
  }
}

export function setToken(token) {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // The session still works when token storage is unavailable.
  }
}

export function clearToken() {
  try {
    window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // The session still works when token storage is unavailable.
  }
}

let renewal;
export async function apiRequest(path, options = {}, retried = false) {
  const token = getToken();
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "X-Spliceit": "1",
    ...(token && token !== "cookie" ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers ?? {}),
  };

  const response = await fetch(`/api${path}`, {
    ...options,
    headers,
  });
  if (response.status === 401 && token === "cookie" && !retried &&
      (!path.startsWith("/auth/") || path === "/auth/me")) {
    renewal ??= fetch("/api/auth/refresh", {method:"POST",headers:{"X-Spliceit":"1"}})
      .finally(() => { renewal = null; });
    const refreshed = await renewal;
    if (refreshed.ok) return apiRequest(path, options, true);
    if (refreshed.status === 429 || refreshed.status >= 500) {
      const error = new Error("Could not renew your session. Please retry shortly.");
      error.status = refreshed.status;
      throw error;
    }
  }
  const text = await response.text();
  let data = null;

  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      const preview = text.trim().slice(0, 180);
      throw new Error(
        `Server returned non-JSON response (${response.status}): ${preview}`,
      );
    }
  }

  if (!response.ok) {
    const error = new Error(data?.error || `Request failed (${response.status})`);
    error.status = response.status;
    if (data?.verificationRequired) error.verificationRequired = true;
    throw error;
  }
  return data;
}

export const api = {
  health: () => apiRequest("/health"),
  register: (input) =>
    apiRequest("/auth/register", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  login: (input) =>
    apiRequest("/auth/login", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  oauthUrl: (origin) =>
    apiRequest(`/auth/oauth/url?origin=${encodeURIComponent(origin)}`),
  oauthSession: (accessToken, refreshToken) =>
    apiRequest("/auth/oauth/session", {
      method: "POST",
      body: JSON.stringify({ accessToken, refreshToken }),
    }),
  resendVerification: (input) =>
    apiRequest("/auth/resend", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  verifyEmail: (token) =>
    apiRequest(`/auth/verify?token=${encodeURIComponent(token)}`),
  requestPasswordReset: (input) =>
    apiRequest("/auth/password-reset", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  resetPassword: (input) =>
    apiRequest("/auth/password-reset/confirm", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  deleteAccount: (accountId, confirmation) =>
    apiRequest("/account", {
      method: "DELETE",
      body: JSON.stringify({ accountId, confirmation }),
    }),
  me: () => apiRequest("/auth/me"),
  getGroups: () => apiRequest("/groups"),
  putGroups: (payload) =>
    apiRequest("/groups", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  joinGroup: (code) =>
    apiRequest("/groups/join", {
      method: "POST",
      body: JSON.stringify({ code }),
    }),
  addGroupMember: (groupId, email) =>
    apiRequest(`/groups/${encodeURIComponent(groupId)}/members`, {
      method: "POST",
      body: JSON.stringify({ email }),
    }),
  updateProfile: (profile) =>
    apiRequest("/profile", {
      method: "PUT",
      body: JSON.stringify(profile),
    }),
  getState: () => apiRequest("/state"),
  putState: (state) =>
    apiRequest("/state", {
      method: "PUT",
      body: JSON.stringify(state),
    }),
  createIntent: (intent) =>
    apiRequest("/payments/intents", {
      method: "POST",
      body: JSON.stringify(intent),
    }),
  confirmIntent: (intentId) =>
    apiRequest(`/payments/intents/${encodeURIComponent(intentId)}/confirm`, {
      method: "POST",
    }),
  listIntents: () => apiRequest("/payments/intents"),
};
