// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { cliInvocation } from "../../utils/cli-invocation.js";
import { DEFAULT_MCP_CLI_TIMEOUT_MS } from "../../utils/container-restart.js";
import type { McpToolResult } from "../server.js";
import { projectPath } from "./shared.js";

export type RunFlisk = (
  args: string[],
  options?: { timeoutMs?: number; cwd?: string },
) => Promise<FliskRun>;

export interface FliskRun {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

/** Runs this same CLI (`flisk <args>`) so every tool behaves exactly like its command. */
export const runFliskCli: RunFlisk = (args, options = {}) =>
  new Promise((resolve, reject) => {
    const [command, ...prefix] = cliInvocation();
    const child = spawn(command, [...prefix, ...args], {
      cwd: options.cwd,
      stdio: ["ignore", "pipe", "pipe"],
      // POSIX: the child leads its own process group, so a timeout can signal docker/tilt grandchildren too.
      detached: process.platform !== "win32",
      env: { ...process.env, NO_COLOR: "1" },
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    let isSettled = false;
    let timedOut = false;
    const settle = (exitCode: number | null): void => {
      if (isSettled) return;
      isSettled = true;
      clearTimeout(timer);
      clearTimeout(killTimer);
      // A timed-out call reports no exit code even if the direct child exited cleanly on SIGTERM.
      resolve({ exitCode: timedOut ? null : exitCode, stdout, stderr });
    };
    // On timeout, ask for SIGTERM, then SIGKILL if anything in the process group ignores it, and settle the call either
    // way so a stuck command cannot hang the MCP request. The direct child closing does not cancel the escalation: a
    // grandchild with its own stdio can outlive it.
    const timer = setTimeout(() => {
      timedOut = true;
      // Windows force-ends the whole tree at once, so there is nothing to escalate. A second taskkill after the grace
      // period could hit a PID that Windows has since reused.
      if (killTree(child, "SIGTERM")) {
        settle(null);
        return;
      }
      killTimer = setTimeout(() => {
        killTree(child, "SIGKILL");
        settle(null);
      }, KILL_GRACE_MS);
    }, options.timeoutMs ?? DEFAULT_MCP_CLI_TIMEOUT_MS);
    child.once("error", (error) => {
      clearTimeout(timer);
      clearTimeout(killTimer);
      reject(error);
    });
    child.once("close", (exitCode) => {
      if (!timedOut) settle(exitCode);
    });
  });

/** Time a timed-out command gets to exit after SIGTERM before it is sent SIGKILL. */
const KILL_GRACE_MS = 5_000;

/**
 * Signals the child's whole process tree. On POSIX the child was spawned detached, so its group id is its pid and
 * `kill(-pid)` reaches its grandchildren. On Windows `taskkill /T /F` is the only way to reach them, and it always forces.
 * Returns true when the kill is final (Windows), so the caller settles now instead of escalating later.
 */
function killTree(child: ChildProcess, signal: NodeJS.Signals): boolean {
  if (child.pid === undefined) {
    child.kill(signal);
    return false;
  }
  if (process.platform === "win32") {
    const result = spawnSync("taskkill", ["/T", "/F", "/PID", String(child.pid)], {
      stdio: "ignore",
    });
    if (result.status !== 0) child.kill(signal); // taskkill failed; at least end the direct child.
    return true;
  }
  try {
    process.kill(-child.pid, signal);
  } catch {
    child.kill(signal); // The group is already gone; the child itself may still be alive.
  }
  return false;
}

type Envelope = {
  data?: { ok?: boolean } | null;
  errors?: unknown[];
  ok?: boolean;
};

function parseObject(text: string): Envelope | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Envelope)
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Turn a command's `--json` stdout into a tool result. A parseable envelope with errors, or `ok: false` (in `data`, or at
 * the top level for `runtime --check-assets --json`, which prints no envelope), is an error result.
 */
export function toToolResult(run: FliskRun): McpToolResult {
  const lines = run.stdout.trim().split("\n");
  // The envelope ends stdout, on one line or pretty-printed from a "{" at column 0 (`projects`, `networks`); anything
  // before it is incidental output. Nested lines of a pretty-printed envelope are indented, so they never start one.
  let envelope: Envelope | undefined;
  for (let i = lines.length - 1; i >= 0 && !envelope; i--) {
    if (lines[i]?.startsWith("{")) envelope = parseObject(lines.slice(i).join("\n"));
  }
  // Otherwise the last JSON line, when something was printed after it.
  const lastLine = lines.filter((line) => line.trim().startsWith("{")).pop();
  envelope ??= lastLine === undefined ? undefined : parseObject(lastLine);
  if (!lastLine) {
    return {
      data: {
        errors: [
          {
            code: "NO_JSON",
            message: run.stderr.trim() || `flisk exited with code ${run.exitCode}`,
          },
        ],
      },
      isError: true,
    };
  }
  if (!envelope) {
    return {
      data: { errors: [{ code: "BAD_JSON", message: lastLine.slice(0, 200) }] },
      isError: true,
    };
  }
  const failed =
    (envelope.errors?.length ?? 0) > 0 || envelope.data?.ok === false || envelope.ok === false;
  return { data: envelope, isError: failed };
}

/**
 * Turn the output of a command that has no `--json` (the scaffolding commands) into a tool result: its text output, and an
 * error result when it exits non-zero. Failures are printed to stderr, so it is returned too.
 */
export function toTextResult(run: FliskRun): McpToolResult {
  const stderr = run.stderr.trim();
  return {
    data: {
      exitCode: run.exitCode,
      output: run.stdout.trim(),
      ...(stderr ? { stderr } : {}),
    },
    isError: run.exitCode !== 0,
  };
}

/**
 * The generic handler for a table row whose tool maps to one `flisk` command with a `--json` envelope: build the
 * arguments, run the CLI through the injected runner and convert its output. Per family, not per tool.
 */
export const viaCli =
  (build: (args: Record<string, unknown>) => string[], options: { timeoutMs?: number } = {}) =>
  ({ run }: { run: RunFlisk }) =>
  async (args: Record<string, unknown>) =>
    toToolResult(
      await run(build(args), {
        cwd: projectPath(args.projectPath),
        ...options,
      }),
    );

/** For a command without `--json`: returns its text output. */
export const viaCliText =
  (build: (args: Record<string, unknown>) => string[], options: { timeoutMs?: number } = {}) =>
  ({ run }: { run: RunFlisk }) =>
  async (args: Record<string, unknown>) =>
    toTextResult(
      await run(build(args), {
        cwd: projectPath(args.projectPath),
        ...options,
      }),
    );
