// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
// #1427: Ctrl+C during `flisk create` dependency installation must not leave a folder that blocks a retry.
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanEnv, fliskBin } from "../../test-support/index.js";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function waitFor(
  child: ReturnType<typeof spawn>,
  pattern: RegExp,
  timeoutMs: number,
): Promise<string> {
  return new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => {
      reject(new Error(`timed out waiting for ${pattern}: ${output}`));
    }, timeoutMs);
    const onData = (chunk: Buffer | string) => {
      output += String(chunk);
      if (pattern.test(output)) {
        clearTimeout(timer);
        child.stdout?.off("data", onData);
        child.stderr?.off("data", onData);
        resolve(output);
      }
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`create exited ${code} before install started: ${output}`));
    });
  });
}

describe.skipIf(process.platform === "win32")(
  "flisk create interrupted during install (#1427)",
  () => {
    it("removes the partial folder so the same create command can run again", async () => {
      const root = mkdtempSync(join(tmpdir(), "flisk-create-sigint-"));
      roots.push(root);
      const bin = join(root, "bin");
      mkdirSync(bin);
      const npm = join(bin, "npm");
      writeFileSync(npm, "#!/bin/sh\nsleep 30\n");
      chmodSync(npm, 0o755);

      const env = cleanEnv({
        NO_COLOR: "1",
        PATH: `${bin}:${process.env.PATH ?? ""}`,
        FLISK_TELEMETRY: "0",
      });
      const args = [
        "create",
        "r6-sigint",
        "--language",
        "node",
        "--frontend",
        "react",
        "--yes",
        "--start",
      ];
      const child = spawn(process.execPath, [fliskBin, ...args], {
        cwd: root,
        env,
        stdio: ["ignore", "pipe", "pipe"],
      });
      await waitFor(child, /Installing /, 60_000);
      child.kill("SIGINT");
      const status = await new Promise<number | null>((resolve) => {
        child.once("exit", (code, signal) => resolve(code ?? (signal === "SIGINT" ? 130 : 1)));
      });
      expect(status).toBe(130);
      expect(existsSync(join(root, "r6-sigint"))).toBe(false);

      writeFileSync(npm, "#!/bin/sh\nexit 0\n");
      chmodSync(npm, 0o755);
      const retry = spawn(process.execPath, [fliskBin, ...args], {
        cwd: root,
        env,
        stdio: ["ignore", "pipe", "pipe"],
      });
      let retryOut = "";
      retry.stdout?.on("data", (chunk) => {
        retryOut += String(chunk);
      });
      retry.stderr?.on("data", (chunk) => {
        retryOut += String(chunk);
      });
      // The retry must get past the folder check. Stop it once install starts so the test does not wait on `flisk up`.
      await waitFor(retry, /Installing |already exists and is not empty/, 60_000);
      retry.kill("SIGINT");
      await new Promise((resolve) => retry.once("exit", resolve));
      expect(retryOut).not.toContain("already exists and is not empty");
    }, 120_000);
  },
);
