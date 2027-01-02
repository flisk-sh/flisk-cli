// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { commandHint } from "../command-hint.js";

describe("commandHint", () => {
  it("puts Windows success chaining inside the cmd command string", () => {
    const hint = commandHint(["first", "second"], { platform: "win32", cwd: "services/a" });
    expect(hint).toMatch(/^cmd [^"&]+ \/c "pushd services\\a && first && second"$/);
  });

  it("quotes POSIX paths and scopes the working directory on request", () => {
    expect(
      commandHint(["npm install"], { cwd: "services/a b", platform: "linux", scoped: true }),
    ).toBe("(cd 'services/a b' && npm install)");
  });

  it.skipIf(process.platform !== "win32").each(["cmd.exe", "powershell.exe"])(
    "runs from %s and stops the chain on a failed step",
    (shell) => {
      const root = mkdtempSync(join(tmpdir(), "flisk-command-hint-"));
      const run = (hint: string) =>
        shell === "cmd.exe"
          ? spawnSync(shell, ["/d", "/s", "/c", `"${hint}"`], {
              cwd: root,
              encoding: "utf8",
              windowsVerbatimArguments: true,
            })
          : spawnSync(
              shell,
              ["-NoProfile", "-EncodedCommand", Buffer.from(hint, "utf16le").toString("base64")],
              {
                cwd: root,
                encoding: "utf8",
              },
            );
      try {
        for (const [folder, step] of [
          ["space & (brackets)", "echo ready"],
          ["quoted %TEMP% $TEMP", 'echo "kept spaces"'],
        ] as const) {
          mkdirSync(join(root, folder));
          const success = run(commandHint(["cd", step], { cwd: folder }));
          expect(success.status, success.stderr).toBe(0);
          expect(success.stdout).toContain(folder);
          expect(success.stdout).toContain(step.slice("echo ".length));
        }
        const failed = run(commandHint(["exit /b 3", "echo reached"]));
        expect(failed.status).not.toBe(0);
        expect(failed.stdout).not.toContain("reached");
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
  );
});
