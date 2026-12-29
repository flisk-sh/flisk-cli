// A visitor can type as soon as the page opens. One input a page, or the page would jump.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("the box that says what to build has the cursor when the page opens", () => {
  const src = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  assert.equal(src.match(/<[^>]*\sautofocus[\s>]/g)?.length, 1);
  assert.match(src, /<textarea name="q" autofocus /);
});
