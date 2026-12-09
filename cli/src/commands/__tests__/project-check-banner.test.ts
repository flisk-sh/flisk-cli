// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import {
  createTempProject,
  parseEnvelope,
  runFlisk,
  validProjectJson,
} from "../../test-support/index.js";
import { MASTER_CONFIG_FILES } from "../../utils/constants.js";

const CLI_SPAWN_TIMEOUT_MS = 30_000;

describe("flisk project --check in an empty folder", () => {
  it(
    "does not announce that a project is being initialised",
    () => {
      const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "flisk-check-banner-"));
      try {
        const result = runFlisk(["project", "--check"], { cwd, timeout: CLI_SPAWN_TIMEOUT_MS });
        const output = `${result.stdout}${result.stderr}`;

        expect(result.status).toBe(1);
        expect(output).not.toContain("Initializing");
        expect(output).toContain("Checking the Flisk project configuration");
        // Read-only: the folder is still empty afterwards.
        expect(fs.readdirSync(cwd)).toEqual([]);
      } finally {
        fs.rmSync(cwd, { recursive: true, force: true });
      }
    },
    CLI_SPAWN_TIMEOUT_MS,
  );
});

describe("flisk project --check --quiet", () => {
  const projectJson = validProjectJson({
    name: "quiet-check",
    discoveryPaths: ["services/*/*"],
  });

  it(
    "exits silently when the project configuration is valid",
    () => {
      const cwd = createTempProject({
        projectJson,
        generated: [...MASTER_CONFIG_FILES],
      });
      const result = runFlisk(["project", "--check", "--quiet"], {
        cwd,
        timeout: CLI_SPAWN_TIMEOUT_MS,
      });
      expect(result.status).toBe(0);
      expect(result.stdout).toBe("");
      expect(result.stderr).toBe("");
    },
    CLI_SPAWN_TIMEOUT_MS,
  );

  it(
    "still reports missing configuration",
    () => {
      const cwd = createTempProject({ projectJson });
      const result = runFlisk(["project", "--check", "--quiet"], {
        cwd,
        timeout: CLI_SPAWN_TIMEOUT_MS,
      });
      expect(result.status).toBe(1);
      expect(result.stdout + result.stderr).toContain("Project configuration incomplete");
    },
    CLI_SPAWN_TIMEOUT_MS,
  );
});

describe("flisk project --check with a skipped service.json (#708)", () => {
  const api = {
    schemaVersion: 1,
    appType: "backend",
    stack: "main",
    command: "node server.js",
    port: 4000,
  };
  const projectJson = validProjectJson({
    name: "skipped-check",
    discoveryPaths: ["services/*/*"],
  });

  function projectWithWeb(web: string | typeof api) {
    return createTempProject({
      projectJson,
      generated: [...MASTER_CONFIG_FILES],
      resources: { "main/api": api, "main/web": web },
    });
  }

  it(
    "exits 1 and lists the skipped file instead of printing valid",
    () => {
      const cwd = projectWithWeb("{bad");
      const result = runFlisk(["project", "--check"], {
        cwd,
        timeout: CLI_SPAWN_TIMEOUT_MS,
      });
      const output = `${result.stdout}${result.stderr}`;
      expect(result.status).toBe(1);
      expect(output).toContain("services/main/web/service.json");
      expect(output).toContain("invalid JSON");
      expect(output).not.toContain("Project configuration is valid");
    },
    CLI_SPAWN_TIMEOUT_MS,
  );

  it(
    "carries the skipped list in --json and exits 1",
    () => {
      const cwd = projectWithWeb("{bad");
      const result = runFlisk(["project", "--check", "--json"], {
        cwd,
        timeout: CLI_SPAWN_TIMEOUT_MS,
      });
      expect(result.status).toBe(1);
      expect(parseEnvelope(result.stdout)).toMatchObject({
        data: {
          action: "check",
          valid: false,
          hasProjectJson: true,
          missingFiles: [],
          skipped: [
            {
              file: "services/main/web/service.json",
              reason: expect.stringContaining("invalid JSON"),
            },
          ],
        },
        errors: [{ code: "PROJECT_INCOMPLETE" }],
      });
    },
    CLI_SPAWN_TIMEOUT_MS,
  );

  it(
    "keeps a project whose service files all parse valid, with no skipped field",
    () => {
      const cwd = projectWithWeb(api);
      const result = runFlisk(["project", "--check", "--json"], {
        cwd,
        timeout: CLI_SPAWN_TIMEOUT_MS,
      });
      expect(result.status).toBe(0);
      const data = parseEnvelope(result.stdout).data;
      expect(data).toMatchObject({ action: "check", valid: true, missingFiles: [] });
      expect(data.skipped).toBeUndefined();
    },
    CLI_SPAWN_TIMEOUT_MS,
  );
});
