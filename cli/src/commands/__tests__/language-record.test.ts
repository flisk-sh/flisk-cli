// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BACKEND_LANGUAGES } from "../../backend-languages/registry.js";
import { evaluateStarlark, tiltAvailable } from "../../test-support/index.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const languageDockerfile = join(
  repoRoot,
  "runtime/engine/topologies/platform/docker/dockerfile/language_dockerfile.star",
);

interface EngineLanguage {
  required_files: string[];
  rebuilds: boolean;
  rebuildsWithLiveReload: boolean;
}

// The engine's side of the contract with the CLI's language providers: what its language record says.
describe.skipIf(!tiltAvailable())("engine language record", { timeout: 30_000 }, () => {
  let engine: Record<string, EngineLanguage> = {};
  const dir = mkdtempSync(join(tmpdir(), "flisk-language-record-"));

  beforeAll(() => {
    const out = join(dir, "languages.json");
    const result = evaluateStarlark(languageDockerfile, {
      args: `load(${JSON.stringify(languageDockerfile)}, 'LANGUAGES', 'language_rebuilds_on_change')
record = {name: {"required_files": spec["required_files"], "rebuilds": language_rebuilds_on_change(name), "rebuildsWithLiveReload": language_rebuilds_on_change(name, True)} for name, spec in LANGUAGES.items()}
local('cat > "' + ${JSON.stringify(out)} + '"', quiet = True, stdin = str(encode_json(record)))
`,
    });
    expect(result.status, result.stderr).toBe(0);
    engine = JSON.parse(readFileSync(out, "utf-8"));
  });

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("knows every language the CLI offers, except Bun", () => {
    const offered = Object.keys(BACKEND_LANGUAGES).filter((id) => id !== "bun");
    expect(Object.keys(engine).sort()).toEqual(offered.sort());
  });

  it("requires only files the CLI's scaffold writes", () => {
    for (const [id, language] of Object.entries(engine)) {
      const scaffold = (BACKEND_LANGUAGES[id]?.createFiles?.("api") ?? []).map((f) => f.filename);
      expect(scaffold, id).toEqual(expect.arrayContaining(language.required_files));
    }
  });

  it("treats a java worker, mcp server and agent as provider-owned, and no such type of another language", () => {
    const result = evaluateStarlark(languageDockerfile, {
      args: `load(${JSON.stringify(languageDockerfile)}, 'is_provider_owned_language')
if not is_provider_owned_language({'appType': 'worker', 'language': 'java'}): fail('a java worker builds from the Java image')
if not is_provider_owned_language({'appType': 'mcp', 'language': 'java'}): fail('a java mcp server builds from the Java image')
if is_provider_owned_language({'appType': 'worker', 'language': 'go'}): fail('go has no worker')
if is_provider_owned_language({'appType': 'worker'}): fail('a worker without a language is Bun')
if not is_provider_owned_language({'appType': 'agent', 'language': 'java'}): fail('a java agent builds from the Java image')
if is_provider_owned_language({'appType': 'agent', 'language': 'go'}): fail('go has no agent')
if is_provider_owned_language({'appType': 'frontend', 'language': 'java'}): fail('java has no frontend')
`,
    });
    expect(result.status, result.stderr).toBe(0);
  });

  it("rebuilds the image for compiled languages, and for Go and Java only without dev.liveReload", () => {
    const behaviour = Object.fromEntries(
      Object.entries(engine).map(([id, l]) => [id, [l.rebuilds, l.rebuildsWithLiveReload]]),
    );
    expect(behaviour).toEqual({
      python: [false, false],
      go: [true, false],
      rust: [true, true],
      node: [false, false],
      rattle: [true, true],
      java: [true, false],
      blood: [true, true],
    });
  });
});
