import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { generateCommandReadme } from "./generate-command-readme.mjs";

const template = [
  "# CLI",
  "",
  "Every command and flag: [cheat sheet](../docs/cheat-sheet.md).",
  "",
  "<!-- command-notes:start -->",
  "See the [command behavior notes](../docs/commands/) for details by command.",
  "<!-- command-notes:end -->",
  "",
  "---",
  "",
  "## Project commands",
  "",
].join("\n");

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "flisk-command-docs-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = pathToFileURL(dir + sep);
  mkdirSync(new URL("cli/", root));
  mkdirSync(new URL("docs/commands/", root), { recursive: true });
  writeFileSync(new URL("cli/README.md", root), template);
  return root;
}

test("renders each matching file once in command order and preserves the README sections", (t) => {
  const root = fixture(t);
  writeFileSync(new URL("docs/commands/networks.md", root), "Networks note.\n");
  writeFileSync(
    new URL("docs/commands/agent.md", root),
    "Agent note.\r\n\r\nSecond paragraph.\r\n",
  );
  writeFileSync(new URL("docs/commands/README.md", root), "Ignore uppercase filenames.\n");
  writeFileSync(new URL("docs/commands/ignore.txt", root), "Ignore other formats.\n");
  mkdirSync(new URL("docs/commands/resource.md/", root));

  const output = new URL("cli/COMMANDS.md", root);
  generateCommandReadme(root);
  const expected = template
    .replace(
      /<!-- command-notes:start -->[\s\S]*<!-- command-notes:end -->/,
      "Agent note.\n\nSecond paragraph.\n\nNetworks note.",
    )
    .replace(
      "](../docs/cheat-sheet.md)",
      "](https://github.com/flisk-sh/flisk-cli/blob/main/docs/cheat-sheet.md)",
    );
  assert.equal(readFileSync(output, "utf8"), expected);
  generateCommandReadme(root);
  assert.deepEqual(readFileSync(output), Buffer.from(expected));
});

test("rejects a stale document and hand-written notes in the old hotspot", (t) => {
  const root = fixture(t);
  const note = new URL("docs/commands/agent.md", root);
  const readme = new URL("cli/README.md", root);
  writeFileSync(note, "Original note.\n");
  generateCommandReadme(root);
  generateCommandReadme(root, "--check");

  writeFileSync(note, "Updated note.\n");
  assert.throws(() => generateCommandReadme(root, "--check"), /stale\. Run npm run docs:commands/);
  generateCommandReadme(root);
  generateCommandReadme(root, "--check");

  writeFileSync(readme, template.replace("\n\n---", "\n\nA misplaced note.\n\n---"));
  assert.throws(
    () => generateCommandReadme(root, "--check-source"),
    /docs\/commands\/<command>\.md/,
  );
});

test("points relative links at the repository and leaves anchors and full addresses", (t) => {
  const root = fixture(t);
  writeFileSync(
    new URL("docs/commands/agent.md", root),
    "[a](../docs/with-helm.md#setup) [b](#project-commands) [c](https://flisk.si/)\n",
  );
  generateCommandReadme(root);
  assert.match(
    readFileSync(new URL("cli/COMMANDS.md", root), "utf8"),
    /\[a\]\(https:\/\/github\.com\/flisk-sh\/flisk-cli\/blob\/main\/docs\/with-helm\.md#setup\) \[b\]\(#project-commands\) \[c\]\(https:\/\/flisk\.si\/\)/,
  );
});
