// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { runFliskCli } from "../../tools/run.js";

// Real processes: the "CLI" is a shell script, so the test can see whether a grandchild survives a timeout.
const state = vi.hoisted(() => ({ script: "" }));
vi.mock("../../../utils/cli-invocation.js", () => ({
  cliInvocation: () => ["/bin/sh", "-c", state.script],
}));

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A zombie has exited but not been reaped; it no longer runs, so it does not count as alive. */
function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  try {
    return !/\) Z /.test(readFileSync(`/proc/${pid}/stat`, "utf8"));
  } catch {
    return true; // No /proc (not Linux): a successful signal-0 probe is the best available answer.
  }
}

async function readPid(file: string): Promise<number> {
  for (let i = 0; i < 100 && !existsSync(file); i++) await delay(50);
  return Number(readFileSync(file, "utf8").trim());
}

describe("runFliskCli timeout tree kill", () => {
  it.skipIf(process.platform === "win32")(
    "kills the grandchild when the child ignores SIGTERM",
    async () => {
      const dir = mkdtempSync(join(tmpdir(), "flisk-tree-kill-"));
      const shellPidFile = join(dir, "shell.pid");
      const grandchildPidFile = join(dir, "grandchild.pid");
      let shellPid = 0;
      let grandchild = 0;
      try {
        // The shell ignores SIGTERM and keeps a `sleep` grandchild running, like a stuck `docker` under `flisk down`.
        state.script = `echo $$ > "${shellPidFile}"; sleep 300 & echo $! > "${grandchildPidFile}"; trap '' TERM; while :; do sleep 1; done`;
        const pending = runFliskCli([], { timeoutMs: 300 });
        grandchild = await readPid(grandchildPidFile);
        shellPid = await readPid(shellPidFile);
        expect(isRunning(grandchild)).toBe(true);

        await delay(1000); // Past the SIGTERM; the grandchild must already be gone.
        expect(isRunning(grandchild), "grandchild survived the timeout").toBe(false);

        const outcome = await Promise.race([
          pending.then(() => "settled"),
          delay(10_000).then(() => "pending"),
        ]);
        expect(outcome, "the call did not settle after the timeout").toBe("settled");
      } finally {
        for (const pid of [shellPid, grandchild]) {
          if (pid > 0 && isRunning(pid)) process.kill(pid, "SIGKILL");
        }
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );
});
