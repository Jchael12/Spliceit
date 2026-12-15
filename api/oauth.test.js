process.env.SUPABASE_URL = "https://project.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
process.env.APP_URL = "https://spliceit-app.vercel.app";
process.env.NODE_ENV = "production";

import test from "node:test";
import assert from "node:assert/strict";

const { default: handler } = await import("./index.js");

const USER_ID = "11111111-1111-4111-8111-111111111111";
const SESSION_TOKEN = "google-access-token-value-1234567890";

function makeReq({ path, method = "GET", url, body, headers = {} }) {
  return {
    method,
    url,
    query: { path },
    body,
    headers: { origin: "https://spliceit-app.vercel.app", ...headers },
  };
}

function makeRes() {
  return {
    statusCode: 0,
    headers: {},
    body: "",
    setHeader(key, value) {
      this.headers[String(key).toLowerCase()] = value;
    },
    end(chunk) {
      if (chunk) this.body += chunk.toString();
    },
  };
}

function jsonResponse(status, payload) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (payload === undefined ? "" : JSON.stringify(payload)),
  };
}

test("GET /auth/oauth/url builds a Supabase Google URL", async () => {
  const res = makeRes();
  await handler(
    makeReq({
      path: ["auth", "oauth", "url"],
      url: "/api/auth/oauth/url?origin=https%3A%2F%2Fspliceit-app.vercel.app",
    }),
    res,
  );

  assert.equal(res.statusCode, 200);
  const data = JSON.parse(res.body);
  const url = new URL(data.url);
  assert.equal(url.pathname, "/auth/v1/authorize");
  assert.equal(url.searchParams.get("provider"), "google");
  assert.equal(
    url.searchParams.get("redirect_to"),
    "https://spliceit-app.vercel.app/login?oauth=1",
  );
});

test("GET /auth/oauth/url rejects an untrusted origin", async () => {
  const res = makeRes();
  await handler(
    makeReq({
      path: ["auth", "oauth", "url"],
      url: "/api/auth/oauth/url?origin=https%3A%2F%2Fevil.example",
    }),
    res,
  );

  assert.equal(res.statusCode, 400);
  assert.equal(JSON.parse(res.body).error, "Origin not allowed");
});

test("POST /auth/oauth/session exchanges a verified Google token", async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, method: options.method || "GET" });
    if (url.endsWith("/auth/v1/user")) {
      return jsonResponse(200, {
        id: USER_ID,
        email: "ada@example.com",
        email_confirmed_at: "2026-01-01T00:00:00Z",
        user_metadata: { full_name: "Ada Lovelace" },
      });
    }
    if (url.includes("/rest/v1/profiles") && (options.method || "GET") === "GET") {
      return jsonResponse(200, []);
    }
    if (url.endsWith("/rest/v1/profiles") && options.method === "POST") {
      return jsonResponse(201, null);
    }
    if (url.includes("/rest/v1/user_states")) {
      if (options.method === "GET") return jsonResponse(200, []);
      return jsonResponse(201, null);
    }
    return jsonResponse(404, { message: "unexpected" });
  };

  try {
    const res = makeRes();
    await handler(
      makeReq({
        path: ["auth", "oauth", "session"],
        method: "POST",
        url: "/api/auth/oauth/session",
        body: { accessToken: SESSION_TOKEN },
      }),
      res,
    );

    assert.equal(res.statusCode, 200);
    const data = JSON.parse(res.body);
    assert.equal(data.token, SESSION_TOKEN);
    assert.equal(data.user.email, "ada@example.com");
    assert.equal(data.profile.name, "Ada Lovelace");
    assert.equal(data.state.profile.id, USER_ID);
    assert.equal(data.state.profile.currency, "PHP");
    assert.ok(calls.some((call) => call.url.endsWith("/auth/v1/user")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("POST /auth/oauth/session refuses a short token", async () => {
  const res = makeRes();
  await handler(
    makeReq({
      path: ["auth", "oauth", "session"],
      method: "POST",
      url: "/api/auth/oauth/session",
      body: { accessToken: "short" },
    }),
    res,
  );

  assert.equal(res.statusCode, 400);
  assert.equal(JSON.parse(res.body).error, "Google sign-in failed. Try again.");
});
