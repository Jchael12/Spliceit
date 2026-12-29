import test from "node:test";
import assert from "node:assert/strict";
import { apiRequest } from "./api.js";

test.beforeEach(() => {
  globalThis.window = {localStorage:{getItem: () => "cookie"}};
});
test.afterEach(() => { delete globalThis.window; });

test("concurrent expired requests share a renewal and retry once", async t => {
  let renewed = false, attempts = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.headers.Authorization, undefined);
    if (url === "/api/auth/refresh") {
      attempts++;
      await new Promise(resolve => setImmediate(resolve));
      renewed = true;
      return Response.json({ok:true});
    }
    return Response.json({url}, {status:renewed ? 200 : 401});
  });
  const results = await Promise.all(["/state","/groups"].map(path => apiRequest(path)));
  assert.deepEqual(results,[{url:"/api/state"},{url:"/api/groups"}]);
  assert.equal(attempts,1);
});

test("temporary refresh failures do not trigger sign-out", async t => {
  for (const status of [429,503]) {
    t.mock.method(globalThis,"fetch", async url => Response.json({},{
      status:url === "/api/auth/refresh" ? status : 401,
    }));
    await assert.rejects(apiRequest("/auth/me"), {status});
  }
});
