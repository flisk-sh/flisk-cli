// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it, vi } from "vitest";
import {
  type ModelPullExec,
  type ModelPullSleep,
  parseModelListJson,
  pullModelWithRetries,
  runModelPreflight,
} from "../model-preflight.js";

describe("parseModelListJson", () => {
  it("reads the model names docker model list --json prints", () => {
    expect(parseModelListJson('[{"model":"ai/smollm2"},{"ID":"docker.io/ai/qwen3:8B"}]')).toEqual([
      "ai/smollm2",
      "docker.io/ai/qwen3:8B",
    ]);
  });

  it("accepts a wrapper object and ignores output it cannot read", () => {
    expect(parseModelListJson('{"models":["ai/x"]}')).toEqual(["ai/x"]);
    expect(parseModelListJson("no json here")).toEqual([]);
    expect(parseModelListJson("")).toEqual([]);
  });
});

describe("runModelPreflight local model check (#884)", () => {
  it("pulls nothing when every model is already present locally", async () => {
    const exec: ModelPullExec = vi.fn();
    const result = await runModelPreflight(["ai/smollm2", "ai/granite-embedding-multilingual"], {
      exec,
      listLocal: async () => ["ai/smollm2:latest", "ai/granite-embedding-multilingual"],
    });

    expect(result).toEqual({
      ok: true,
      pulled: [],
      skipped: ["ai/smollm2", "ai/granite-embedding-multilingual"],
    });
    expect(exec).not.toHaveBeenCalled();
  });

  it("pulls only the model that is missing", async () => {
    const exec: ModelPullExec = vi.fn().mockResolvedValue({ status: 0, stdout: "ok" });
    const result = await runModelPreflight(["ai/smollm2", "ai/granite-embedding-multilingual"], {
      exec,
      listLocal: async () => ["ai/smollm2"],
    });

    expect(result).toEqual({
      ok: true,
      pulled: ["ai/granite-embedding-multilingual"],
      skipped: ["ai/smollm2"],
    });
    expect(exec).toHaveBeenCalledTimes(1);
    expect(exec).toHaveBeenCalledWith("docker", [
      "model",
      "pull",
      "ai/granite-embedding-multilingual",
    ]);
  });

  it("pulls every model when the local list cannot be read", async () => {
    const exec: ModelPullExec = vi.fn().mockResolvedValue({ status: 0, stdout: "ok" });
    const result = await runModelPreflight(["ai/a", "ai/b"], {
      exec,
      listLocal: async () => null,
      concurrency: 1,
    });

    expect(result).toEqual({ ok: true, pulled: ["ai/a", "ai/b"], skipped: [] });
    expect(exec).toHaveBeenCalledTimes(2);
  });

  it("pulls missing models concurrently up to the limit", async () => {
    let inFlight = 0;
    let peak = 0;
    const exec: ModelPullExec = async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight--;
      return { status: 0, stdout: "ok" };
    };

    const result = await runModelPreflight(["ai/a", "ai/b", "ai/c", "ai/d", "ai/e"], {
      exec,
      listLocal: async () => [],
      concurrency: 2,
    });

    expect(result.ok).toBe(true);
    expect(peak).toBe(2);
  });

  it("does not block a timer while a pull is pending", async () => {
    let pullDone = false;
    let timerFiredDuringPull = false;
    const exec: ModelPullExec = () =>
      new Promise((resolve) => {
        setTimeout(() => {
          pullDone = true;
          resolve({ status: 0, stdout: "ok" });
        }, 20);
      });

    const running = runModelPreflight(["ai/smollm2"], { exec, listLocal: async () => [] });
    await new Promise((resolve) => {
      setTimeout(() => {
        timerFiredDuringPull = !pullDone;
        resolve(undefined);
      }, 2);
    });
    await running;

    expect(timerFiredDuringPull).toBe(true);
  });
});

describe("pullModelWithRetries deadline (#884)", () => {
  it("stops retrying once the overall deadline passes", async () => {
    let clock = 0;
    const exec: ModelPullExec = vi
      .fn()
      .mockResolvedValue({ status: 1, stderr: "registry unreachable" });
    const sleep: ModelPullSleep = vi.fn().mockImplementation(async (ms: number) => {
      clock += ms;
    });

    const result = await pullModelWithRetries("ai/smollm2", {
      exec,
      sleep,
      now: () => clock,
      deadlineMs: 5_000,
      maxAttempts: 3,
      retryDelayMs: 5_000,
    });

    expect(result).toEqual({
      ok: false,
      model: "ai/smollm2",
      attempts: 1,
      error: "registry unreachable",
    });
    expect(exec).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("caps a whole preflight at one deadline, not one per attempt", async () => {
    let clock = 0;
    let calls = 0;
    const exec: ModelPullExec = async () => {
      calls++;
      return { status: 1, stderr: "boom" };
    };
    const sleep: ModelPullSleep = async (ms: number) => {
      clock += ms;
    };

    const result = await runModelPreflight(["ai/a", "ai/b", "ai/c"], {
      exec,
      sleep,
      listLocal: async () => [],
      concurrency: 1,
      now: () => clock,
      deadlineMs: 12_000,
      maxAttempts: 3,
      retryDelayMs: 5_000,
    });

    expect(result.ok).toBe(false);
    expect(calls).toBeLessThan(9);
  });
});
