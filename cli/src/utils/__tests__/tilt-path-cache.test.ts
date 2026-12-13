// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
// #870: `findOnPath("tilt")` runs once per process; every `tilt get uiresources` call reuses it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const findOnPathMock = vi.hoisted(() => vi.fn(() => "/usr/bin/tilt"));
vi.mock("../which.js", () => ({ findOnPath: findOnPathMock }));

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return {
    ...actual,
    execFile: vi.fn((_cmd: string, _args: string[], _opts: any, callback: (e: any, stdout: string) => void) => {
      callback(null, JSON.stringify({ items: [] }));
    }),
  };
});

describe("tilt path resolution (#870)", () => {
  beforeEach(() => {
    findOnPathMock.mockReset();
    findOnPathMock.mockReturnValue("/usr/bin/tilt");
  });

  it("resolves `tilt` once per process, not once per `tilt get uiresources` call", async () => {
    vi.resetModules();
    const { tiltGetUiResources } = await import("../up-readiness.js");

    await tiltGetUiResources(10350);
    await tiltGetUiResources(10350);
    await tiltGetUiResources(10350);

    // `findOnPath("tilt")` runs once when the module loads, not on every call.
    expect(findOnPathMock).toHaveBeenCalledTimes(1);
    expect(findOnPathMock).toHaveBeenCalledWith("tilt");
  });
});
