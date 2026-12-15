// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
// Failing-first test for #809: `FLISK_UP_READY_TIMEOUT_MS` must reach `runNativeUp`
// so local-process readiness stops ignoring `--wait-timeout` / the env var.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearDiscoveryCache } from "../../utils/discovery-context.js";
import { runCommandInProcess } from "../../test-support/run-in-process.js";
import { upCommand } from "../up.js";
import type { DiscoveredResource } from "../../types/index.js";

const mocks = vi.hoisted(() => ({
  runNativeUp: vi.fn(async (_input: Record<string, unknown>) => {}),
  findProjectRoot: vi.fn((): string | null => null),
  hasNearbyServiceJson: vi.fn(() => true),
  discoverResourcesStrict: vi.fn(() => [] as DiscoveredResource[]),
  discoverResourcesWithProblems: vi.fn(() => ({ resources: [] as unknown[], problems: [] })),
  isNativeService: vi.fn(() => true),
  isNativeProject: vi.fn(() => true),
  isNativeContainerService: vi.fn(() => false),
  resolveRuntimeMode: vi.fn(() => ({ mode: "native" as const })),
  enforceDiskGuard: vi.fn(() => ({ level: "ok", failBelowGib: 5, warnBelowGib: 1, message: "" })),
  readDockerVmFreeGib: vi.fn(() => null),
  recordProjectRoot: vi.fn(),
  applyProfiles: vi.fn(() => ({ kept: [] as DiscoveredResource[], skipped: [] })),
  enforceServiceConfigGate: vi.fn(),
  enforceSchemaVersionGate: vi.fn(),
  ensureGeneratedRootIgnored: vi.fn(),
  ensureGeneratedSecrets: vi.fn(),
  tryFastNoop: vi.fn(() => null),
  enforceFliskVersionGate: vi.fn(),
  isTiltfileOrchestration: vi.fn(() => false),
  projectNameAt: vi.fn(() => null),
}));

vi.mock("../../utils/native-up.js", () => ({ runNativeUp: mocks.runNativeUp }));
vi.mock("../../utils/native-project.js", () => ({
  hasNearbyServiceJson: mocks.hasNearbyServiceJson,
}));
vi.mock("../../utils/paths.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../utils/paths.js")>()),
  findProjectRoot: mocks.findProjectRoot,
}));
vi.mock("../../utils/services.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../utils/services.js")>()),
  discoverResourcesStrict: mocks.discoverResourcesStrict,
  discoverResourcesWithProblems: mocks.discoverResourcesWithProblems,
}));
vi.mock("../../utils/native-service.js", () => ({
  isNativeService: mocks.isNativeService,
  isNativeProject: mocks.isNativeProject,
  isNativeContainerService: mocks.isNativeContainerService,
  resolveRuntimeMode: mocks.resolveRuntimeMode,
}));
vi.mock("../../utils/disk-guard.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../utils/disk-guard.js")>()),
  enforceDiskGuard: mocks.enforceDiskGuard,
  readDockerVmFreeGib: mocks.readDockerVmFreeGib,
}));
vi.mock("../../utils/project-registry.js", () => ({
  recordProjectRoot: mocks.recordProjectRoot,
  projectNameAt: mocks.projectNameAt,
}));
vi.mock("../../utils/profiles.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../utils/profiles.js")>()),
  applyProfiles: mocks.applyProfiles,
}));
vi.mock("../../utils/service-config-checks.js", () => ({
  enforceServiceConfigGate: mocks.enforceServiceConfigGate,
}));
vi.mock("../../utils/schema-version-gate.js", () => ({
  enforceSchemaVersionGate: mocks.enforceSchemaVersionGate,
}));
vi.mock("../../utils/gitignore-generated.js", () => ({
  ensureGeneratedRootIgnored: mocks.ensureGeneratedRootIgnored,
}));
vi.mock("../../utils/generated-secrets.js", () => ({
  ensureGeneratedSecrets: mocks.ensureGeneratedSecrets,
}));
vi.mock("../../utils/up-fast-noop.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../utils/up-fast-noop.js")>()),
  tryFastNoop: mocks.tryFastNoop,
}));
vi.mock("../../utils/flisk-version-gate.js", () => ({
  enforceFliskVersionGate: mocks.enforceFliskVersionGate,
}));
vi.mock("../../generator/template-engine.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../generator/template-engine.js")>()),
  isTiltfileOrchestration: mocks.isTiltfileOrchestration,
}));

const api: DiscoveredResource = {
  name: "api",
  path: "/tmp/api",
  configPath: "/tmp/api/service.json",
  config: { appName: "api", appType: "backend", command: "node server.js", port: 4100 },
} as DiscoveredResource;

function resetOptions(): void {
  for (const name of [
    "verbose",
    "quiet",
    "dryRun",
    "force",
    "ignoreDrift",
    "ignoreVersion",
    "database",
    "gateway",
    "json",
    "wait",
    "only",
    "profile",
    "envFile",
    "waitTimeout",
  ]) {
    upCommand.setOptionValue(name, name === "database" || name === "gateway" ? true : undefined);
  }
  upCommand.setOptionValue("verbose", false);
  upCommand.setOptionValue("quiet", false);
  upCommand.setOptionValue("dryRun", false);
  upCommand.setOptionValue("force", false);
  upCommand.setOptionValue("ignoreDrift", false);
  upCommand.setOptionValue("ignoreVersion", false);
  upCommand.setOptionValue("json", false);
  upCommand.setOptionValue("wait", false);
}

let projectDir: string;
let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flisk-up-timeout-home-"));
  projectDir = mkdtempSync(join(tmpdir(), "flisk-up-timeout-project-"));
  vi.stubEnv("HOME", home);
  vi.stubEnv("FLISK_ALLOW_NATIVE_WINDOWS", "1");
  delete process.env.TILT_PORT;
  delete process.env.FLISK_UP_READY_TIMEOUT_MS;
  mkdirSync(join(projectDir, ".flisk"), { recursive: true });
  writeFileSync(
    join(projectDir, ".flisk", "project.json"),
    `${JSON.stringify({ version: "1.0.0", project: { name: "shop" } })}\n`,
  );
  mkdirSync(join(projectDir, "services", "api"), { recursive: true });
  writeFileSync(
    join(projectDir, "services", "api", "service.json"),
    `${JSON.stringify({ schemaVersion: 1, appName: "api", appType: "backend", command: "node server.js", port: 4100 })}\n`,
  );
  clearDiscoveryCache(projectDir);
  mocks.findProjectRoot.mockReturnValue(projectDir);
  mocks.discoverResourcesWithProblems.mockReturnValue({ resources: [api], problems: [] });
  mocks.applyProfiles.mockReturnValue({ kept: [api], skipped: [] });
  resetOptions();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(home, { recursive: true, force: true });
  rmSync(projectDir, { recursive: true, force: true });
});

describe("flisk up native readiness timeout (#809)", () => {
  it("forwards FLISK_UP_READY_TIMEOUT_MS as readyTimeoutMs to runNativeUp", async () => {
    vi.stubEnv("FLISK_UP_READY_TIMEOUT_MS", "120000");
    const { status } = await runCommandInProcess(upCommand, [], projectDir);
    expect(status).toBeUndefined();
    expect(mocks.runNativeUp).toHaveBeenCalledTimes(1);
    const input = mocks.runNativeUp.mock.calls[0][0] as { readyTimeoutMs?: number };
    expect(input.readyTimeoutMs).toBe(120000);
  });

  it("passes undefined readyTimeoutMs when the env var is absent", async () => {
    const { status } = await runCommandInProcess(upCommand, [], projectDir);
    expect(status).toBeUndefined();
    expect(mocks.runNativeUp).toHaveBeenCalledTimes(1);
    const input = mocks.runNativeUp.mock.calls[0][0] as { readyTimeoutMs?: number };
    expect(input.readyTimeoutMs).toBeUndefined();
  });
});
