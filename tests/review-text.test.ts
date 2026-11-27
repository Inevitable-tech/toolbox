import test from "node:test";
import assert from "node:assert/strict";
import { reviewText } from "../lib/review-text.ts";

test("cached and fresh review text retains wording, code and punctuation", () => {
  assert.equal(reviewText("> **实测**：`unsupported_keyguard`，2 * 3。\n>\n> 1. [原帖](https://example.com)"), "实测：unsupported_keyguard，2 * 3。\n原帖");
  assert.equal(reviewText("C++ / snake_case; version 1.2.3!"), "C++ / snake_case; version 1.2.3!");
  assert.equal(reviewText("~~~js\na ** b\n~~~"), "a ** b");
});
