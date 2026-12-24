// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

function* filesIn(directory) {
  for (const entry of readdirSync(path.join(root, directory), { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) yield* filesIn(file);
    else if (entry.isFile() && /\.(?:md|txt|sh|mjs|js|ts|py|ya?ml)$/.test(file)) yield file;
  }
}

test("documented gh workflow run filenames are registered in .github/workflows", () => {
  const active = new Set(readdirSync(path.join(root, ".github/workflows")));
  const missing = [];
  for (const directory of ["docs", ".claude/skills", "scripts"]) {
    for (const file of filesIn(directory)) {
      const lines = readFileSync(path.join(root, file), "utf8").split("\n");
      for (const [index, line] of lines.entries()) {
        // Check literal filenames, including quoted arguments, in prose and code samples.
        for (const match of line.matchAll(/\bgh\s+workflow\s+run\s+["']?([\w.-]+\.ya?ml)(?=["'`\s<>=;|&)]|$)/g)) {
          if (!active.has(match[1])) missing.push(`${file}:${index + 1}: ${match[1]}`);
        }
      }
    }
  }
  assert.deepEqual(missing, []);
});

test("docs never tell a reader to save a workflow where GitHub does not run it", () => {
  // GitHub runs only .github/workflows/. A parked file of this repository may be named; any other name in
  // workflows-disabled/ is a path a reader would copy into their own repository, where it would never run.
  const parked = new Set(readdirSync(path.join(root, ".github/workflows-disabled")));
  const wrong = [];
  for (const file of filesIn("docs")) {
    const lines = readFileSync(path.join(root, file), "utf8").split("\n");
    for (const [index, line] of lines.entries()) {
      for (const match of line.matchAll(/\.github\/workflows-disabled\/([\w.-]+\.ya?ml)\b/g)) {
        if (!parked.has(match[1])) wrong.push(`${file}:${index + 1}: ${match[1]}`);
      }
    }
  }
  assert.deepEqual(wrong, []);
});

test("the workflow in docs/ci.md is the file it says it is", () => {
  const page = readFileSync(path.join(root, "docs/ci.md"), "utf8");
  const shown = page.match(/^```yaml\n([\s\S]*?\n)```$/m)?.[1];
  assert.equal(shown, readFileSync(path.join(root, "docs/examples/ci/flisk-ci.yml"), "utf8"));
});
