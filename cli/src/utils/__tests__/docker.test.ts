// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getContainerRuntimeStatus } from "../docker.js";

const { execFileMock, execFileSyncMock, execSyncMock, findOnPathMock } = vi.hoisted(() => ({
  execFileMock: vi.fn(),
  execFileSyncMock: vi.fn(),
  execSyncMock: vi.fn(),
  findOnPathMock: vi.fn(),
}));

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return {
    ...actual,
    execFile: (
      file: string,
      args: readonly string[],
      options: unknown,
      callback: (error: Error | null) => void,
    ) => execFileMock(file, args, options, callback),
    execFileSync: (...args: unknown[]) => execFileSyncMock(...args),
    execSync: (...args: unknown[]) => execSyncMock(...args),
  };
});

vi.mock("../which.js", () => ({
  findOnPath: (command: string) => findOnPathMock(command),
}));

// `docker ps` exits non-zero when the CLI is installed but the daemon is down.
function daemonDown(): Error {
  return Object.assign(new Error("Cannot connect to the Docker daemon"), { status: 1 });
}

// `execFile` marks a killed child with `killed`, and `exec` timeouts also carry ETIMEDOUT.
function timedOut(withCode = true): NodeJS.ErrnoException {
  return Object.assign(new Error("probe timed out"), {
    killed: true,
    ...(withCode ? { code: "ETIMEDOUT" } : {}),
  });
}

type ProbeAnswer = "ok" | "fail" | "timeout";

const realPlatform = process.platform;
function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, "platform", { value: platform, configurable: true });
}

/** Only these runtimes answer PATH lookups; every other lookup misses. */
function onPath(...names: string[]): void {
  findOnPathMock.mockImplementation((command: string) =>
    names.includes(command) ? `/usr/local/bin/${command}` : null,
  );
}

/** Answer each `execFile` call in order; calls past the list fail like a stopped daemon. */
function answerProbes(...answers: ProbeAnswer[]): void {
  let call = 0;
  execFileMock.mockImplementation(
    (
      _file: string,
      _args: readonly string[],
      _options: unknown,
      callback: (error: Error | null) => void,
    ) => {
      const answer = answers[call++] ?? "fail";
      callback(answer === "ok" ? null : answer === "timeout" ? timedOut() : daemonDown());
    },
  );
}

function probedCommands(): Array<[string, readonly string[]]> {
  return execFileMock.mock.calls.map((call) => [call[0], call[1]] as [string, readonly string[]]);
}

beforeEach(() => {
  execFileMock.mockReset();
  execFileSyncMock.mockReset();
  execSyncMock.mockReset();
  findOnPathMock.mockReset();
});

afterEach(() => {
  setPlatform(realPlatform);
});

describe("getContainerRuntimeStatus on Non-Windows", () => {
  beforeEach(() => setPlatform("linux"));

  it("returns running from one `docker ps` probe that uses no shell", async () => {
    onPath("docker", "colima", "podman");
    answerProbes("ok");

    await expect(getContainerRuntimeStatus()).resolves.toBe("running");

    expect(execFileMock).toHaveBeenCalledTimes(1);
    expect(execFileMock).toHaveBeenCalledWith(
      "/usr/local/bin/docker",
      ["ps"],
      expect.objectContaining({ timeout: 10_000, windowsHide: true }),
      expect.any(Function),
    );
    expect(execFileMock.mock.calls[0]?.[2]).not.toHaveProperty("shell");
    expect(execSyncMock).not.toHaveBeenCalled();
    expect(execFileSyncMock).not.toHaveBeenCalled();
  });

  it("probes only the runtimes that are on PATH", async () => {
    onPath("podman");
    answerProbes("ok");

    await expect(getContainerRuntimeStatus()).resolves.toBe("running");

    expect(probedCommands()).toEqual([["/usr/local/bin/podman", ["ps"]]]);
  });

  it("spawns nothing when no runtime is installed", async () => {
    onPath();

    await expect(getContainerRuntimeStatus()).resolves.toBe("missing");

    expect(findOnPathMock).toHaveBeenCalledTimes(3);
    expect(execFileMock).not.toHaveBeenCalled();
  });

  it("stops after the first timeout and reports unresponsive", async () => {
    onPath("docker", "colima", "podman");
    answerProbes("timeout", "ok");

    await expect(getContainerRuntimeStatus()).resolves.toBe("unresponsive");

    expect(probedCommands()).toEqual([["/usr/local/bin/docker", ["ps"]]]);
    expect(findOnPathMock.mock.calls.map(([command]) => command)).toEqual(["docker"]);
  });

  it("counts a killed probe without ETIMEDOUT as unresponsive", async () => {
    onPath("docker", "colima", "podman");
    execFileMock.mockImplementation(
      (
        _file: string,
        _args: readonly string[],
        _options: unknown,
        callback: (error: Error | null) => void,
      ) => {
        callback(timedOut(false));
      },
    );

    await expect(getContainerRuntimeStatus()).resolves.toBe("unresponsive");
    expect(execFileMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to colima, then podman, when docker fails", async () => {
    onPath("docker", "colima", "podman");
    answerProbes("fail", "ok");

    await expect(getContainerRuntimeStatus()).resolves.toBe("running");

    expect(probedCommands()).toEqual([
      ["/usr/local/bin/docker", ["ps"]],
      ["/usr/local/bin/colima", ["status"]],
    ]);
  });

  it("returns missing when docker is installed but the daemon is not running", async () => {
    onPath("docker");
    answerProbes("fail");

    await expect(getContainerRuntimeStatus()).resolves.toBe("missing");
    expect(execFileMock).toHaveBeenCalledTimes(1);
  });

  it("returns missing when every installed runtime fails", async () => {
    onPath("docker", "colima", "podman");
    answerProbes("fail", "fail", "fail");

    await expect(getContainerRuntimeStatus()).resolves.toBe("missing");
    expect(execFileMock).toHaveBeenCalledTimes(3);
  });
});

describe("getContainerRuntimeStatus on Windows", () => {
  beforeEach(() => setPlatform("win32"));

  it("returns running from one `docker ps` probe", async () => {
    onPath("docker", "colima", "podman");
    answerProbes("ok");

    await expect(getContainerRuntimeStatus()).resolves.toBe("running");

    expect(probedCommands()).toEqual([["/usr/local/bin/docker", ["ps"]]]);
    expect(execFileMock).toHaveBeenCalledWith(
      "/usr/local/bin/docker",
      ["ps"],
      expect.objectContaining({ timeout: 10_000, windowsHide: true }),
      expect.any(Function),
    );
    expect(execSyncMock).not.toHaveBeenCalled();
    expect(execFileSyncMock).not.toHaveBeenCalled();
  });

  it("returns unresponsive when docker ps times out", async () => {
    onPath("docker", "colima", "podman");
    answerProbes("timeout");

    await expect(getContainerRuntimeStatus()).resolves.toBe("unresponsive");
    expect(execFileMock).toHaveBeenCalledTimes(1);
  });

  it("returns missing when docker ps fails", async () => {
    onPath("docker");
    answerProbes("fail");

    await expect(getContainerRuntimeStatus()).resolves.toBe("missing");
  });
});
