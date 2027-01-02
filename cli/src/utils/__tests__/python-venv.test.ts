// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DiscoveredResource } from "../../types/index.js";
import { checkNativeCommands } from "../doctor-native.js";
import { findMissingPrograms, planNativeRun } from "../native-runtime/plan.js";
import { serviceOnPath } from "../native-runtime/ready.js";
import { NativeSupervisor } from "../native-runtime/supervisor.js";
import { venvBinDir, venvInstallCommand, withVenvPath } from "../python-venv.js";

const program = process.platform === "win32" ? "venv-only-server.cmd" : "venv-only-server";
const binName = process.platform === "win32" ? "Scripts" : "bin";

describe("a local Python service's .venv (#1537)", () => {
  let root: string;
  let service: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "flisk-venv-"));
    service = join(root, "services", "api");
    mkdirSync(service, { recursive: true });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const api = (config: Record<string, unknown> = {}) =>
    ({
      name: "api",
      path: service,
      config: { appType: "backend", language: "python", command: program, ...config },
    }) as unknown as DiscoveredResource;

  function install(dir: string): string {
    const bin = join(dir, ".venv", binName);
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, program), "#!/bin/sh\n");
    chmodSync(join(bin, program), 0o755);
    return bin;
  }

  const plans = (config?: Record<string, unknown>) =>
    planNativeRun([api(config)], {}, root, undefined, { persistCheckout: false }).services;

  it("finds the program in the service's .venv, so up and doctor accept it", () => {
    const bin = install(service);

    expect(plans()[0]?.venvBin).toBe(bin);
    expect(findMissingPrograms(plans(), () => null)).toEqual([]);
    expect(checkNativeCommands([api()], () => null).didPass).toBe(true);
    expect(serviceOnPath(plans()[0] as never)(program)).toBe(true);
  });

  it.skipIf(process.platform === "win32")(
    "starts the service with .venv/bin first on its PATH",
    async () => {
      const bin = install(service);
      writeFileSync(join(bin, program), '#!/bin/sh\nprintf %s "$PATH" > path.txt\n');

      const supervisor = new NativeSupervisor(root, plans({ restart: "no" }), {});
      try {
        await supervisor.start();
      } finally {
        await supervisor.stop();
      }

      expect(readFileSync(join(service, "path.txt"), "utf-8").split(delimiter)[0]).toBe(bin);
    },
  );

  it("still reports a program that neither the .venv nor PATH holds", () => {
    install(service);

    expect(findMissingPrograms(plans({ command: "not-there" }), () => null)).toEqual([
      { name: "api", program: "not-there" },
    ]);
  });

  it("uses a .venv at the project root for a Python service only", () => {
    const bin = install(root);

    expect(venvBinDir(api(), root)).toBe(bin);
    expect(venvBinDir(api({ language: "node" }), root)).toBeUndefined();
  });

  it("leaves a .venv in a Node service's folder alone", () => {
    install(service);

    expect(venvBinDir(api({ language: "node" }), root)).toBeUndefined();
  });

  it("runs a migrator with its .venv too", () => {
    const bin = install(service);

    expect(plans({ appType: "migrator" })[0]?.venvBin).toBe(bin);
  });

  it("looks in Scripts on Windows", () => {
    expect(venvBinDir(api(), root, "win32", (path) => path.endsWith("Scripts"))).toBe(
      join(service, ".venv", "Scripts"),
    );
    expect(venvInstallCommand("win32")).toBe(
      'cmd /d /e:on /v:off /s /c "py -m venv .venv && .venv\\Scripts\\pip install -e .[dev]"',
    );
  });

  it("puts the .venv first on the PATH the process gets", () => {
    expect(withVenvPath({ PATH: "/usr/bin" }, "/s/.venv/bin", "linux").PATH).toBe(
      `/s/.venv/bin${delimiter}/usr/bin`,
    );
    expect(withVenvPath({ Path: "C:\\bin" }, "V", "win32")).toEqual({
      Path: `V${delimiter}C:\\bin`,
    });
    // The project's .env set PATH, the shell Path, and the service's env replaced PATH in place.
    const merged = { ...{ PATH: "C:\\dotenv", Path: "C:\\shell" }, ...{ PATH: "C:\\service" } };
    const path = `V${delimiter}C:\\service`;
    expect(withVenvPath(merged, "V", "win32")).toEqual({ PATH: path, Path: path });
    expect(withVenvPath({ PATH: "/usr/bin" }, undefined)).toEqual({ PATH: "/usr/bin" });
  });
});
