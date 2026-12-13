// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
// #867: the local-process supervisor opens the service log once and reuses its fd, with no per-line chmod.
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTempDir } from "../../test-support/index.js";
import { appendNativeLogLine, closeAllLogFds } from "../native-log.js";

const openCalls: string[] = [];
const chmodCalls: string[] = [];
const closeCalls: number[] = [];

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return {
    ...actual,
    openSync: ((path: string, flags: string, mode?: number) => {
      openCalls.push(path);
      return actual.openSync(path, flags, mode);
    }) as any,
    chmodSync: ((path: string, mode: number) => {
      chmodCalls.push(path);
      actual.chmodSync(path, mode);
    }) as any,
    closeSync: ((fd: number) => {
      closeCalls.push(fd);
      actual.closeSync(fd);
    }) as any,
  };
});

beforeEach(() => {
  openCalls.length = 0;
  chmodCalls.length = 0;
  closeCalls.length = 0;
  vi.unstubAllEnvs();
});
afterEach(() => {
  closeAllLogFds();
  vi.unstubAllEnvs();
});

describe("native log per-line open/chmod (#867)", () => {
  it("opens the log once and never chmods per line", () => {
    const path = join(createTempDir("flisk-log-perf-"), "api.log");
    const sizes = new Map<string, number>();
    for (let i = 0; i < 1_000; i += 1) {
      appendNativeLogLine(path, `line ${i}\n`, sizes);
    }
    // One open for the path (mode 0o600 applied once at open), zero per-line chmods.
    const pathOpens = openCalls.filter((p) => p === path).length;
    expect(pathOpens).toBe(1);
    expect(chmodCalls).toHaveLength(0);
    // The byte counter advanced for every line (writes reached the descriptor).
    expect(sizes.get(path)).toBeGreaterThan(0);
  });

  it("closes every open descriptor on stop", () => {
    const pathA = join(createTempDir("flisk-log-stop-"), "api.log");
    const pathB = join(createTempDir("flisk-log-stop-"), "web.log");
    const sizes = new Map<string, number>();
    appendNativeLogLine(pathA, "line 0\n", sizes);
    appendNativeLogLine(pathB, "line 0\n", sizes);
    expect(openCalls.filter((p) => p === pathA).length).toBe(1);
    expect(openCalls.filter((p) => p === pathB).length).toBe(1);
    closeAllLogFds();
    expect(closeCalls.length).toBe(2);
    // After close, the descriptors are removed from the map, so a subsequent write reopens pathA exactly once more.
    const opensBeforeReopen = openCalls.filter((p) => p === pathA).length;
    appendNativeLogLine(pathA, "line 1\n", sizes);
    const reopened = openCalls.filter((p) => p === pathA).length - opensBeforeReopen;
    expect(reopened).toBe(1);
  });
});
