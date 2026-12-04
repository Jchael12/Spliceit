import test from "node:test";
import assert from "node:assert/strict";

import { safeHttpUrl, safeReceiptUrl } from "./format.js";

test("safeReceiptUrl allows raster image data URLs only", () => {
  assert.match(
    safeReceiptUrl("data:image/png;base64,iVBORw0KGgo=") ?? "",
    /^data:image\/png;base64,/,
  );
  assert.match(
    safeReceiptUrl("data:image/jpeg;base64,/9j/4AAQ") ?? "",
    /^data:image\/jpeg;base64,/,
  );
});

test("safeReceiptUrl rejects script, SVG and oversized values", () => {
  assert.equal(safeReceiptUrl("javascript:alert(1)"), null);
  assert.equal(safeReceiptUrl("data:image/svg+xml;base64,PHN2Zz4="), null);
  assert.equal(safeReceiptUrl("data:text/html;base64,PHNjcmlwdD4="), null);
  assert.equal(safeReceiptUrl(`data:image/png;base64,${"A".repeat(500_001)}`), null);
  assert.equal(safeReceiptUrl(null), null);
});

test("safeHttpUrl allows http and https only", () => {
  assert.equal(safeHttpUrl("https://example.test/pay"), "https://example.test/pay");
  assert.equal(safeHttpUrl("http://example.test/pay"), "http://example.test/pay");
  assert.equal(safeHttpUrl("javascript:alert(1)"), null);
  assert.equal(safeHttpUrl("data:text/html,hello"), null);
  assert.equal(safeHttpUrl("not a url"), null);
  assert.equal(safeHttpUrl(`https://example.test/${"a".repeat(2048)}`), null);
});
