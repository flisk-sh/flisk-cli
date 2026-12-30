// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { existsSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTempDir, makeResource } from "../../../test-support/index.js";
import { processStartTime } from "../../process-identity.js";
import { planNativeRun } from "../plan.js";
import { STARTUP_ERROR_REASON } from "../startup-error.js";
import {
  nativeRunStatePath,
  nativeServiceStates,
  readNativeRunState,
  writeNativeRunState,
} from "../state.js";
import { stopNativeRun } from "../supervision.js";
import { NativeSupervisor } from "../supervisor.js";

const NODE = JSON.stringify(process.execPath);

/** A port the OS just handed out, so parallel test workers never collide on a guessed one. */
async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as { port: number };
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

const supervisors: NativeSupervisor[] = [];
afterEach(async () => {
  await Promise.all(supervisors.splice(0).map((supervisor) => supervisor.stop()));
});

function nativeService(dir: string, name: string, config: Record<string, unknown>) {
  const resource = makeResource(name, "bring-your-own", config);
  return { ...resource, path: dir, configPath: join(dir, "service.json") };
}

describe("NativeSupervisor seam", () => {
  it("runs a one-shot job to exit 0, records its outputs, and drops run.json on stop", async () => {
    const root = createTempDir();
    const plan = planNativeRun(
      [
        nativeService(root, "migrate", {
          appType: "migrator",
          command: `${NODE} -e "require('fs').writeFileSync(process.env.FLISK_OUTPUT,'TOKEN=t-123')"`,
        }),
      ],
      {},
      root,
    );
    expect(plan.errors).toEqual([]);
    const notes: string[] = [];
    const supervisor = new NativeSupervisor(root, plan.services, {
      onNote: (_name, message) => notes.push(message),
    });
    supervisors.push(supervisor);

    expect(await supervisor.start()).toEqual([]);
    expect(supervisor.outputsOf("migrate")).toEqual({ TOKEN: "t-123" });
    expect(readNativeRunState(root)?.services.migrate).toMatchObject({
      ready: true,
      job: true,
    });

    await supervisor.stop();
    expect(existsSync(nativeRunStatePath(root))).toBe(false);
  });
});

describe("a failed start's run record", () => {
  it("keeps the record when stopped with keepRunState, with the failed service's exit code", async () => {
    const root = createTempDir();
    const plan = planNativeRun(
      [
        nativeService(root, "api", {
          appType: "backend",
          command: `${NODE} -e "console.error('boom: missing API_KEY'); process.exit(3)"`,
          port: await freePort(),
        }),
      ],
      {},
      root,
    );
    expect(plan.errors).toEqual([]);
    const supervisor = new NativeSupervisor(
      root,
      plan.services,
      {},
      { readyTimeoutMs: 5_000, restartDelayMs: 10 },
    );
    supervisors.push(supervisor);

    expect(await supervisor.start()).toMatchObject([{ name: "api" }]);
    // The supervisor records the exit code and the failed flag once it gives up after its quick crashes.
    await vi.waitFor(
      () =>
        expect(readNativeRunState(root)?.services.api).toMatchObject({
          failed: true,
          lastExitCode: 3,
        }),
      { timeout: 20_000 },
    );
    await supervisor.stop({ keepRunState: true });

    expect(existsSync(nativeRunStatePath(root))).toBe(true);
    expect(readNativeRunState(root)?.services.api).toMatchObject({
      failed: true,
      lastExitCode: 3,
    });
  });

  it("is cleared when down stops the run", async () => {
    const root = createTempDir();
    writeNativeRunState(root, {
      pid: 4_000_000_000,
      startedAt: new Date().toISOString(),
      services: { api: { pid: 4_000_000_001, failed: true, restartCount: 8, lastExitCode: 3 } },
    });
    expect(existsSync(nativeRunStatePath(root))).toBe(true);

    await stopNativeRun(root, { timeoutMs: 1000 });
    expect(existsSync(nativeRunStatePath(root))).toBe(false);
  });
});

describe("a service with nothing to probe", () => {
  it("keeps a worker without a port ready while its process runs", async () => {
    const root = createTempDir();
    const plan = planNativeRun(
      [
        nativeService(root, "work", {
          appType: "worker",
          command: `${NODE} -e "setInterval(() => {}, 1000)"`,
        }),
      ],
      {},
      root,
    );
    expect(plan.errors).toEqual([]);
    const [worker] = plan.services;
    if (!worker) throw new Error("no plan for the worker");
    worker.reprobe = { intervalMs: 20, retries: 1, onFailure: "report" };
    const notes: string[] = [];
    const supervisor = new NativeSupervisor(root, plan.services, {
      onNote: (_name, message) => notes.push(message),
    });
    supervisors.push(supervisor);

    expect(await supervisor.start()).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(notes.filter((note) => note.startsWith("unhealthy"))).toEqual([]);
    expect(readNativeRunState(root)?.services.work).toMatchObject({ ready: true });
  });
});

describe("crash loops after readiness (#999)", () => {
  it("tracks late crashes, increases backoff and only clears the loop after stable readiness", async () => {
    const root = createTempDir();
    const port = await freePort();
    writeFileSync(
      join(root, "api.mjs"),
      `
      import { createServer } from "node:http";
      createServer((req, res) => {
        res.end("ok");
        if (req.url === "/crash") setTimeout(() => process.exit(1), 20);
      }).listen(Number(process.env.PORT));
    `,
    );
    const plan = planNativeRun(
      [
        nativeService(root, "api", {
          command: `${NODE} api.mjs`,
          port,
          healthCheckPath: "/health",
        }),
      ],
      {},
      root,
    );
    const notes: string[] = [];
    let holdIdentity = false;
    let releaseIdentity = () => {};
    const pendingIdentity = new Promise<void>((resolve) => {
      releaseIdentity = resolve;
    });
    const supervisor = new NativeSupervisor(
      root,
      plan.services,
      {
        onNote: (_name, message) => notes.push(message),
      },
      {
        restartDelayMs: 10,
        startTimeOf: async (pid) => {
          if (holdIdentity) await pendingIdentity;
          return processStartTime(pid);
        },
      },
    );
    supervisors.push(supervisor);
    expect(await supervisor.start()).toEqual([]);

    // Simulate a 12-second lifetime on each attempt while running real child processes and probes.
    const realNow = Date.now.bind(Date);
    let offset = 0;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => realNow() + offset);
    const realTimeout = globalThis.setTimeout;
    // Exercise the full stability timer without adding a minute to the test suite.
    const timer = vi
      .spyOn(globalThis, "setTimeout")
      .mockImplementation(((
        callback: (...args: unknown[]) => void,
        delay?: number,
        ...args: unknown[]
      ) => realTimeout(callback, delay === 60_000 ? 1500 : delay, ...args)) as typeof setTimeout);
    try {
      for (let count = 1; count <= 3; count += 1) {
        offset += 12_000;
        holdIdentity = count === 3;
        await fetch(`http://localhost:${port}/crash`);
        if (holdIdentity) {
          await vi.waitFor(() => {
            expect(readNativeRunState(root)?.services.api).toMatchObject({
              restartCount: count,
              lastExitCode: 1,
              lastRestartAt: expect.any(Number),
              crashLooping: true,
              ready: false,
            });
          });
          releaseIdentity();
        }
        await vi.waitFor(() => {
          expect(readNativeRunState(root)?.services.api).toMatchObject({
            restartCount: count,
            lastExitCode: 1,
            ready: true,
          });
        });
      }
      expect(notes).toContain("exited with code 1; restarting in 0.01s");
      expect(notes).toContain("exited with code 1; restarting in 0.02s");
      expect(notes).toContain("exited with code 1; restarting in 0.04s");
      expect(readNativeRunState(root)?.services.api?.crashLooping).toBe(true);
      expect(nativeServiceStates(root, ["api"]).api).toMatchObject({
        status: "error",
        reason: "crash-looping",
        exitCode: 1,
      });
      expect((await fetch(`http://localhost:${port}/health`)).ok).toBe(true);
      await vi.waitFor(
        () => {
          expect(nativeServiceStates(root, ["api"]).api?.status).toBe("ready");
        },
        { timeout: 4000 },
      );
      expect(readNativeRunState(root)?.services.api?.restartCount).toBe(3);
    } finally {
      releaseIdentity();
      timer.mockRestore();
      clock.mockRestore();
    }
  });
});

describe("startup error under a watcher (#5038)", () => {
  const watchLike = (script: string) => `${NODE} -e "${script}"`;

  it("fails fast a still-running service that logged a startup error and went quiet", async () => {
    const root = createTempDir();
    const port = await freePort();
    // What `bun run --watch` looks like after an uncaught throw: the error line, then silence,
    // while the watcher keeps the process alive and the port never listens.
    const plan = planNativeRun(
      [
        nativeService(root, "api", {
          appType: "backend",
          command: watchLike("console.log('error: boom at start');setInterval(()=>{},60000)"),
          port,
        }),
      ],
      {},
      root,
    );
    expect(plan.errors).toEqual([]);
    const supervisor = new NativeSupervisor(
      root,
      plan.services,
      {},
      {
        readyTimeoutMs: 60_000,
        startupErrorQuietMs: 300,
      },
    );
    supervisors.push(supervisor);

    const started = Date.now();
    const failures = await supervisor.start();
    expect(Date.now() - started).toBeLessThan(30_000);
    expect(failures).toMatchObject([{ name: "api", reason: STARTUP_ERROR_REASON }]);
  });

  it("keeps waiting while the service keeps printing after an error line", async () => {
    const root = createTempDir();
    const port = await freePort();
    // A service can log an error and keep starting: only silence after it ends the wait early.
    const plan = planNativeRun(
      [
        nativeService(root, "api", {
          appType: "backend",
          command: watchLike(
            "console.log('error: boom at start');setInterval(()=>console.log('tick'),100)",
          ),
          port,
        }),
      ],
      {},
      root,
    );
    const supervisor = new NativeSupervisor(
      root,
      plan.services,
      {},
      {
        readyTimeoutMs: 800,
        startupErrorQuietMs: 300,
      },
    );
    supervisors.push(supervisor);

    const failures = await supervisor.start();
    expect(failures[0]?.reason).toContain("not ready after");
  });

  it("still reports ready when the port opens before the quiet window ends", async () => {
    const root = createTempDir();
    const port = await freePort();
    const plan = planNativeRun(
      [
        nativeService(root, "api", {
          appType: "backend",
          command: watchLike(
            "console.log('error: boom at start');setTimeout(()=>require('net').createServer().listen(process.env.PORT),200)",
          ),
          port,
        }),
      ],
      {},
      root,
    );
    const supervisor = new NativeSupervisor(
      root,
      plan.services,
      {},
      {
        readyTimeoutMs: 10_000,
        startupErrorQuietMs: 800,
      },
    );
    supervisors.push(supervisor);

    expect(await supervisor.start()).toEqual([]);
  });
});
