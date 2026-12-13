// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createTempDir } from "../../test-support/index.js";
import { nativeLogPath, readNativeLogLines } from "../native-runtime.js";

/**
 * `flisk logs --tail` must not read the whole log (#894). Every whole-file read of a service log is recorded, so a test
 * can prove the tail read never does one. The block reader (`openSync`/`readSync`) is left real.
 */
const wholeFileReads: string[] = [];
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return {
    ...actual,
    readFileSync: ((path: Parameters<typeof actual.readFileSync>[0], ...rest: unknown[]) => {
      wholeFileReads.push(String(path));
      return (actual.readFileSync as unknown as (p: unknown, ...r: unknown[]) => unknown)(
        path,
        ...rest,
      );
    }) as typeof actual.readFileSync,
  };
});

const stamp = (index: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, 0, index)).toISOString();

/** A log of `count` timestamped lines, `line <i>`, in the format the supervisor writes. */
function writeLog(path: string, count: number, from = 0): void {
  const lines = Array.from({ length: count }, (_, i) => `${stamp(from + i)} line ${from + i}`);
  writeFileSync(path, `${lines.join("\n")}\n`);
}

function nativeRoot(): string {
  const root = createTempDir("flisk-tail-");
  mkdirSync(join(root, ".flisk", "native", "logs"), { recursive: true });
  return root;
}

describe("readNativeLogLines tail read (#894)", () => {
  it("returns the last N lines of a large log without reading the whole file", () => {
    const root = nativeRoot();
    const path = nativeLogPath(root, "api");
    writeLog(path, 200_000); // about 7 MB, far more than one 64 KB block
    wholeFileReads.length = 0;

    const lines = readNativeLogLines(root, ["api"], { tail: 2 });

    expect(lines.map((line) => line.text)).toEqual(["line 199998", "line 199999"]);
    expect(wholeFileReads).not.toContain(path);
  });

  it("widens the read when the end of the file holds only supervisor markers", () => {
    const root = nativeRoot();
    const path = nativeLogPath(root, "api");
    writeLog(path, 1_000);
    // A restart at the end of the log: markers with no output after them.
    const markers = Array.from(
      { length: 200 },
      (_, i) => `${stamp(2_000 + i)} [flisk] run ${i + 2} started (pid ${i + 2})`,
    );
    writeFileSync(path, `${markers.join("\n")}\n`, { flag: "a" });

    const lines = readNativeLogLines(root, ["api"], { tail: 2 });

    expect(lines.map((line) => line.text)).toEqual(["line 998", "line 999"]);
  });

  it("still filters by --since", () => {
    const root = nativeRoot();
    const path = nativeLogPath(root, "api");
    writeLog(path, 2_000);

    const lines = readNativeLogLines(root, ["api"], {
      tail: 10,
      sinceMs: 2,
      now: Date.parse(stamp(1_999)),
    });

    expect(lines.map((line) => line.text)).toEqual(["line 1997", "line 1998", "line 1999"]);
  });

  it("merges several services in time order", () => {
    const root = nativeRoot();
    writeLog(nativeLogPath(root, "api"), 600); // stamps 0..599 ms
    writeLog(nativeLogPath(root, "web"), 10, 592); // stamps 592..601 ms, so the two logs interleave

    const lines = readNativeLogLines(root, ["api", "web"], { tail: 6 });

    expect(lines.map((line) => `${line.resource}:${line.text}`)).toEqual([
      "api:line 598",
      "web:line 598",
      "api:line 599",
      "web:line 599",
      "web:line 600",
      "web:line 601",
    ]);
  });

  it("reads every line when tail is zero or less", () => {
    const root = nativeRoot();
    writeLog(nativeLogPath(root, "api"), 7);

    expect(readNativeLogLines(root, ["api"], { tail: 0 })).toHaveLength(7);
  });
});
