#!/usr/bin/env node
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const SOURCE =
  "<!-- command-notes:start -->\n" +
  "See the [command behavior notes](../docs/commands/) for details by command.\n" +
  "<!-- command-notes:end -->";
const SECTION = /(^Every command and flag: [^\n]+\n\n)([\s\S]*?)(\n\n---\n)/m;
const COMMAND_FILE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*\.md$/;
const REGENERATE = "npm run docs:commands";
// COMMANDS.md ships in the npm package without the docs its links point at.
const README_URL = "https://github.com/flisk-sh/flisk-cli/blob/main/cli/README.md";
const RELATIVE_LINK = /\]\((?![a-z][a-z0-9+.-]*:|#)([^)\s]+)\)/gi;

function readMarkdown(file) {
  return readFileSync(file, "utf8").replaceAll("\r\n", "\n");
}

export function renderCommandReadme(readme, notesDir) {
  const template = readMarkdown(readme);
  const section = SECTION.exec(template);
  if (section?.[2] !== SOURCE) {
    throw new Error(
      "Keep the command notes link in cli/README.md and move behavior notes to " +
        "docs/commands/<command>.md. Then run " +
        REGENERATE +
        ".",
    );
  }

  const files = readdirSync(notesDir, { withFileTypes: true })
    .filter((file) => file.isFile() && COMMAND_FILE.test(file.name))
    .map((file) => file.name)
    .sort((a, b) => (a < b ? -1 : 1));
  const notes = files.map((name) => readMarkdown(new URL(name, notesDir)).trimEnd());
  return template
    .replace(SECTION, (_block, before, _source, after) => before + notes.join("\n\n") + after)
    .replace(RELATIVE_LINK, (_link, href) => "](" + new URL(href, README_URL).href + ")");
}

export function generateCommandReadme(root, mode) {
  const readme = new URL("cli/README.md", root);
  const output = new URL("cli/COMMANDS.md", root);
  const generated = renderCommandReadme(readme, new URL("docs/commands/", root));
  if (mode === "--check-source") return;
  if (mode === "--check") {
    let current;
    try {
      current = readFileSync(output, "utf8");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    if (current !== generated) {
      throw new Error("cli/COMMANDS.md is missing or stale. Run " + REGENERATE + ".");
    }
    return;
  }
  if (mode !== undefined)
    throw new Error("Usage: " + REGENERATE + " [-- --check | --check-source]");
  writeFileSync(output, generated);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const root = new URL("../../", import.meta.url);
    generateCommandReadme(root, process.argv[2]);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
