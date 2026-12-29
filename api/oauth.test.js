process.env.SUPABASE_URL = "https://project.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
process.env.APP_URL = "https://spliceit-app.vercel.app";
process.env.NODE_ENV = "production";

import test from "node:test";
import assert from "node:assert/strict";

test.beforeEach(t => {
  t.mock.method(globalThis, "fetch", async url => {
    assert.ok(url.endsWith("/rpc/spliceit_take"));
    return jsonResponse(200, true);
  });
});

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
    if (url.endsWith("/rpc/spliceit_take")) return originalFetch(url, options);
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
    assert.equal(data.token, "cookie");
    assert.ok(!res.body.includes(SESSION_TOKEN));
    assert.match(res.headers["set-cookie"][0], /Secure; HttpOnly; SameSite=Lax/);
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

test("shared limits block before auth and fail closed if unavailable", async t => {
  for (const [result, status] of [[false,429],[null,503]]) {
    t.mock.method(globalThis, "fetch", async (url, options) => {
      assert.ok(url.endsWith("/rpc/spliceit_take"));
      const body = JSON.parse(options.body);
      assert.match(body.p_bucket, /^[a-f0-9]{64}$/);
      assert.equal(body.p_limit, 30);
      return jsonResponse(200, result);
    });
    const res = makeRes();
    await handler(makeReq({path:["auth","oauth","url"], url:"/api/auth/oauth/url"}), res);
    assert.equal(res.statusCode, status);
  }
});

test("refresh rotates both cookies without exposing credentials in JSON", async t => {
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url.endsWith("/rpc/spliceit_take")) return jsonResponse(200, true);
    assert.ok(url.endsWith("/token?grant_type=refresh_token"));
    assert.deepEqual(JSON.parse(options.body), {refresh_token:"old"});
    return jsonResponse(200, {access_token:"fresh",refresh_token:"rotated"});
  });
  const res = makeRes();
  await handler(makeReq({path:["auth","refresh"],method:"POST",headers:{cookie:"__Host-renew=old"}}),res);
  assert.equal(res.statusCode,200);
  assert.deepEqual(JSON.parse(res.body),{ok:true});
  assert.match(res.headers["set-cookie"][0],/^__Host-splice=fresh;.*HttpOnly/);
  assert.match(res.headers["set-cookie"][1],/^__Host-renew=rotated;.*HttpOnly/);
});

test("logout clears cookies even when upstream revocation fails", async t => {
  t.mock.method(globalThis,"fetch",async () => jsonResponse(503,{}));
  const res = makeRes();
  await handler(makeReq({path:["auth","logout"],method:"POST",headers:{cookie:"__Host-splice=old"}}),res);
  assert.equal(res.statusCode,200);
  assert.ok(res.headers["set-cookie"].every(cookie => cookie.endsWith("Max-Age=0")));
});

test("maintenance rejects requests without scheduler credentials", async () => {
  const res = makeRes();
  await handler(makeReq({path:["maintenance"]}),res);
  assert.equal(res.statusCode,403);
});

test("hosted deletion requires a session, same origin and account-bound DELETE confirmation", async t => {
  const deleted = [];
  t.mock.method(globalThis,"fetch",async (url,options) => {
    if (url.endsWith("/auth/v1/user")) return jsonResponse(200,{id:USER_ID});
    if (url.endsWith("/rpc/spliceit_take")) return jsonResponse(200,true);
    if (url.includes("/rest/v1/group")) return jsonResponse(200,[]);
    if (url.includes("/storage/v1/bucket/")) return Response.json({public:false});
    if (options.method === "DELETE") {
      deleted.push(url);
      return jsonResponse(200,{});
    }
    throw new Error("Unexpected request: "+url);
  });
  const attempt = async (body, headers={}) => {
    const res = makeRes();
    await handler(makeReq({method:"DELETE",url:"/api/account",path:["account"],body,
      headers:{cookie:"__Host-splice="+SESSION_TOKEN,...headers}}),res);
    return res;
  };
  const body = {accountId:USER_ID,confirmation:"DELETE"};
  assert.equal((await attempt(body,{cookie:""})).statusCode,401);
  assert.equal((await attempt(body,{origin:"https://other.example"})).statusCode,403);
  assert.equal((await attempt({accountId:USER_ID})).statusCode,400);
  assert.equal((await attempt({...body,accountId:"other"})).statusCode,400);
  assert.deepEqual(deleted,[]);
  const res = await attempt(body);
  assert.equal(res.statusCode,200);
  assert.ok(deleted[0].endsWith("/auth/v1/admin/users/"+USER_ID));
  assert.ok(deleted[1].endsWith("/push/"+USER_ID+".json"));
  assert.ok(res.headers["set-cookie"].every(item => item.endsWith("Max-Age=0")));
});

test("hosted profile updates accept only preset avatars or the automatic default", async t => {
  const writes = [];
  t.mock.method(globalThis,"fetch",async (url,options) => {
    if (url.endsWith("/auth/v1/user")) return jsonResponse(200,{id:USER_ID,email:"test@example.com"});
    if (url.endsWith("/rest/v1/profiles")) {
      writes.push(JSON.parse(options.body));
      return jsonResponse(201,null);
    }
    throw new Error("Unexpected request");
  });
  for (const [avatar,status] of [["unlisted",400],["Rosa",200],["",200]]) {
    const res=makeRes();
    await handler(makeReq({method:"PUT",path:["profile"],url:"/api/profile",
      headers:{cookie:"__Host-splice="+SESSION_TOKEN}, body:{name:"Ada",avatar}}),res);
    assert.equal(res.statusCode,status);
  }
  assert.deepEqual(writes.map(p=>p.avatar),["Rosa",""]);
});
