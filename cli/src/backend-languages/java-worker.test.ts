// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import { createJavaWorkerFiles } from "./java-worker.js";

function generatedFile(filename: string): string {
  const file = createJavaWorkerFiles("jobs", "21").find((entry) => entry.filename === filename);
  if (!file) throw new Error(`missing generated file ${filename}`);
  return file.content;
}

describe("Java worker poll interval (#1500)", () => {
  it("reads WORKER_POLL_INTERVAL through the validating helper, never a bare parse", () => {
    const worker = generatedFile("src/main/java/app/Worker.java");
    expect(worker).toContain('pollInterval(System.getenv("WORKER_POLL_INTERVAL"))');
    expect(worker).not.toContain("Long.parseLong(System.getenv()");
    expect(worker).toContain("return value > 0 ? value : 5000;");
  });

  it("ships JUnit cases for the invalid and valid values", () => {
    const tests = generatedFile("src/test/java/app/WorkerTest.java");
    expect(tests).toContain("fallsBackToFiveSecondsWhenPollIntervalIsMissingOrInvalid");
    expect(tests).toContain("acceptsPositivePollIntervals");
  });
});
