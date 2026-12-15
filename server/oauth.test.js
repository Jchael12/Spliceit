import test from "node:test";
import assert from "node:assert/strict";
import { buildGoogleAuthorizeUrl, normalizeOrigin } from "./oauth.js";

test("buildGoogleAuthorizeUrl points at Supabase with the Google provider", () => {
  const url = new URL(
    buildGoogleAuthorizeUrl({
      supabaseUrl: "https://project.supabase.co/",
      redirectTo: "https://app.example.com/login?oauth=1",
    }),
  );

  assert.equal(url.origin, "https://project.supabase.co");
  assert.equal(url.pathname, "/auth/v1/authorize");
  assert.equal(url.searchParams.get("provider"), "google");
  assert.equal(
    url.searchParams.get("redirect_to"),
    "https://app.example.com/login?oauth=1",
  );
  assert.equal(url.searchParams.get("scopes"), "email profile");
});

test("buildGoogleAuthorizeUrl rejects missing parts", () => {
  assert.throws(() => buildGoogleAuthorizeUrl({ redirectTo: "https://x.test" }));
  assert.throws(() =>
    buildGoogleAuthorizeUrl({ supabaseUrl: "https://project.supabase.co" }),
  );
});

test("normalizeOrigin keeps only a usable http origin", () => {
  assert.equal(
    normalizeOrigin("https://app.example.com/login?oauth=1"),
    "https://app.example.com",
  );
  assert.equal(normalizeOrigin("http://localhost:5173/"), "http://localhost:5173");
  assert.equal(normalizeOrigin("javascript:alert(1)"), "");
  assert.equal(normalizeOrigin("nonsense"), "");
  assert.equal(normalizeOrigin(""), "");
});
