import test from "node:test";
import assert from "node:assert/strict";
import { oauthRedirectUrl, readOAuthHash } from "./oauth.js";

test("readOAuthHash returns an OAuth access token", () => {
  const result = readOAuthHash(
    "#access_token=abc123&expires_in=3600&token_type=bearer&provider_token=google",
  );
  assert.equal(result.accessToken, "abc123");
  assert.equal(result.type, "");
  assert.equal(result.error, "");
  assert.equal(result.isRecovery, false);
});

test("readOAuthHash flags recovery links", () => {
  const result = readOAuthHash("#access_token=abc123&type=recovery");
  assert.equal(result.accessToken, "abc123");
  assert.equal(result.isRecovery, true);
});

test("readOAuthHash reports provider errors", () => {
  const result = readOAuthHash(
    "#error=access_denied&error_description=The+user+denied",
  );
  assert.equal(result.accessToken, "");
  assert.equal(result.error, "The user denied");
});

test("readOAuthHash tolerates an empty hash", () => {
  const result = readOAuthHash("");
  assert.deepEqual(result, {
    accessToken: "",
    type: "",
    error: "",
    isRecovery: false,
  });
});

test("oauthRedirectUrl appends the callback marker", () => {
  assert.equal(
    oauthRedirectUrl("https://spliceit-app.vercel.app/"),
    "https://spliceit-app.vercel.app/login?oauth=1",
  );
});
