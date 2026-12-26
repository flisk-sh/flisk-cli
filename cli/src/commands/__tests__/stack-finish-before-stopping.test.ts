// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import { finishBeforeStopping } from "../stack/assign.js";

describe("finishBeforeStopping (#1370)", () => {
  it.skipIf(process.platform === "win32")("finishes the work when a SIGTERM arrives", async () => {
    const before = process.listenerCount("SIGTERM");
    const result = await finishBeforeStopping(async () => {
      process.kill(process.pid, "SIGTERM");
      await new Promise((resolve) => setTimeout(resolve, 20));
      return "done";
    });
    expect(result).toBe("done");
    expect(process.listenerCount("SIGTERM")).toBe(before);
  });

  it("stops ignoring the signal when the work fails", async () => {
    const before = process.listenerCount("SIGTERM");
    await expect(finishBeforeStopping(() => Promise.reject(new Error("no")))).rejects.toThrow("no");
    expect(process.listenerCount("SIGTERM")).toBe(before);
  });
});
