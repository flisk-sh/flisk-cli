// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
// #869: `healthProbeCannotRun` must not re-probe Docker on every 2 s tick once a service's
// probe-cannot-run result is known for the session.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const execFileSync = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  execFileSync,
}));

import { healthProbeCannotRun, waitForTiltResourcesReady } from "../up-readiness.js";

const item = (name: string, updateStatus: string, runtimeStatus: string, healthStatus: string) => ({
  metadata: { name },
  status: { updateStatus, runtimeStatus, composeResourceInfo: { healthStatus } },
});
const json = (...items: unknown[]) => JSON.stringify({ items });

/** `docker ps` answers with one container id; `docker inspect` answers with one container whose probe ran and failed. */
function docker(): void {
  execFileSync.mockImplementation((cmd: string, args?: string[]) => {
    if (!/(^|[\\/])docker(\.exe)?$/.test(cmd)) return "";
    return args?.[0] === "ps" ? "abc123\n" : JSON.stringify([{ State: { Status: "running", Health: { FailingStreak: 1, Log: [[1, "HTTP 500"]] } } }]);
  });
}

describe("healthProbeCannotRun is cached per service per `flisk up --wait` session (#869)", () => {
  beforeEach(() => execFileSync.mockReset());

  it("probes Docker once per service regardless of how many ticks pass", async () => {
    docker();
    let polls = 0;
    let clock = 0;
    // db stays unhealthy-unhealthy AND building (pending) forever, so evaluateTiltReadiness
    // consults probeCannotRun("db") on every tick. probeCannotRun must be cached after the first probe.
    const result = await waitForTiltResourcesReady(1, {
      intervalMs: 1,
      timeoutMs: 5000,
      failureGraceMs: 60_000,
      now: () => (clock += 1_000),
      sleep: () => Promise.resolve(),
      probeCannotRun: healthProbeCannotRun,
      fetchJson: async () => {
        polls += 1;
        return json(item("db", "in_progress", "ok", "unhealthy"));
      },
    });
    expect(result.timedOut).toBe(true);
    expect(polls).toBeGreaterThan(1);
    // One `docker ps` + one `docker inspect` for db, never repeated on later ticks.
    const dockerCalls = execFileSync.mock.calls.filter(([cmd]) => /docker(\.exe)?$/.test(cmd as string));
    expect(dockerCalls.length).toBe(2);
    expect(dockerCalls.map(([, args]) => args?.[0])).toEqual(["ps", "inspect"]);
  });
});
