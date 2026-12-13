// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { execFile, spawnSync } from "node:child_process";
import { findOnPath } from "./which.js";

// A wedged daemon makes `docker ps` block forever instead of failing.
const RUNTIME_CHECK_TIMEOUT_MS = 10_000;

export type ContainerRuntimeStatus = "running" | "unresponsive" | "missing";

/**
 * Probe one runtime with `execFile`, so nothing goes through a shell. A runtime that is not on PATH
 * cannot answer, so it is skipped without a spawn (#866).
 */
function probeRuntime(binary: string, args: readonly string[]): Promise<ContainerRuntimeStatus> {
  const executable = findOnPath(binary);
  if (!executable) return Promise.resolve("missing");
  return new Promise((resolve) => {
    execFile(
      executable,
      args,
      { timeout: RUNTIME_CHECK_TIMEOUT_MS, windowsHide: true },
      (error) => {
        if (!error) return resolve("running");
        const failure = error as NodeJS.ErrnoException & { killed?: boolean };
        resolve(
          failure.code === "ETIMEDOUT" || failure.killed === true ? "unresponsive" : "missing",
        );
      },
    );
  });
}

/** Whether Docker, Colima, or Podman is reachable, hung, or absent. */
export async function getContainerRuntimeStatus(): Promise<ContainerRuntimeStatus> {
  // Windows has no Colima, and probing another runtime there would change what `up` and `down` report.
  if (process.platform === "win32") return probeRuntime("docker", ["ps"]);
  for (const [binary, args] of [
    ["docker", ["ps"]],
    ["colima", ["status"]],
    ["podman", ["ps"]],
  ] as const) {
    const status = await probeRuntime(binary, args);
    // A timeout is a wedged daemon: the other runtimes cannot answer that question any faster (#866).
    if (status !== "missing") return status;
  }
  return "missing";
}

/** What `docker ps` says when a daemon is there but this user cannot use it, or the CLI context is wrong. */
const DOCKER_ACCESS_ERROR =
  /permission denied|access is denied|unauthorized|authentication required|login required|context .*(not found|does not exist)|no such context/i;

/**
 * Whether `docker ps` failed for a reason other than "no daemon": a socket permission error, a failed
 * authentication, or a bad Docker context. `getContainerRuntimeStatus()` reports all of those as "missing",
 * but containers may well be running, so callers must not read that as "the runtime is stopped" (#5029).
 */
export function dockerProbeFailedWithAccessError(): boolean {
  try {
    const result = spawnSync(findOnPath("docker") ?? "docker", ["ps"], {
      encoding: "utf8",
      timeout: RUNTIME_CHECK_TIMEOUT_MS,
      windowsHide: true,
    });
    if (result.status === 0) return false;
    return DOCKER_ACCESS_ERROR.test(`${result.stderr ?? ""}`);
  } catch {
    return false;
  }
}
