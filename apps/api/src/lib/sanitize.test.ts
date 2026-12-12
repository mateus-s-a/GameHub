import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeText } from "./sanitize";

test("sanitizeText strips HTML tags, script/style blocks, angle brackets, and control chars", () => {
  assert.equal(sanitizeText("  Alice  "), "Alice");
  assert.equal(sanitizeText("<b>Alice</b>"), "Alice");
  assert.equal(sanitizeText("<script>alert(1)</script>Bob"), "Bob");
  assert.equal(sanitizeText("<style>body{}</style>Carol"), "Carol");
  assert.equal(sanitizeText("<img src=x onerror=alert(1)>"), "");
  assert.equal(sanitizeText("A<B>C\x00\x1FD"), "ACD");
  assert.equal(sanitizeText(null), "");
  assert.equal(sanitizeText(123), "");
});
