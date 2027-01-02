// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";
import { getBackendLanguage } from "../backend-languages/registry.js";
import type { DiscoveredResource } from "../types/index.js";
import { commandHint } from "./command-hint.js";
import { byCodeUnit } from "./compare.js";

/**
 * The `.venv` of a local Python service: `flisk doctor` and the next steps say how to create it, and a local process
 * runs with its programs first on PATH (#1537).
 */

/**
 * The command that creates the service's `.venv` and installs into it, run in the service folder. Windows gets the `py`
 * launcher, because `python` there is often the Microsoft Store alias.
 */
export function venvInstallCommand(
  platform: NodeJS.Platform = process.platform,
  cwd?: string,
): string {
  const hint = getBackendLanguage("python").installHint;
  const install = hint.split("#")[0]?.trim() ?? hint;
  const steps =
    platform === "win32"
      ? [
          "py -m venv .venv",
          install.replace(/^pip\b/, ".venv\\Scripts\\pip").replace('".[dev]"', ".[dev]"),
        ]
      : ["python3 -m venv .venv", install.replace(/^pip\b/, ".venv/bin/pip")];
  return commandHint(steps, { platform, cwd, scoped: cwd !== undefined });
}

/** A service that names Python, or names no language and holds only Python's manifest files. */
export function isPythonService(
  resource: DiscoveredResource,
  exists: (path: string) => boolean = existsSync,
): boolean {
  const raw = resource.config?.language;
  const language = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (language) return language === "python";
  return (
    !exists(join(resource.path, "package.json")) &&
    (exists(join(resource.path, "pyproject.toml")) ||
      exists(join(resource.path, "requirements.txt")))
  );
}

/**
 * Where a Python service's programs are installed: its own `.venv`, or one at the project root, the same two places
 * doctor accepts. Undefined when there is none, and for a service in another language, even one that holds a `.venv`.
 */
export function venvBinDir(
  resource: DiscoveredResource,
  projectRoot: string,
  platform: NodeJS.Platform = process.platform,
  exists: (path: string) => boolean = existsSync,
): string | undefined {
  if (!isPythonService(resource, exists)) return undefined;
  return [resource.path, projectRoot]
    .map((dir) => join(dir, ".venv", platform === "win32" ? "Scripts" : "bin"))
    .find((dir) => exists(dir));
}

/** `env` with `venvBin` first on its PATH. Windows spells the variable `Path` too, and ignores the case. */
export function withVenvPath(
  env: NodeJS.ProcessEnv,
  venvBin: string | undefined,
  platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
  if (!venvBin) return env;
  const found =
    platform === "win32"
      ? Object.keys(env)
          .filter((key) => key.toUpperCase() === "PATH")
          .sort(byCodeUnit)
      : [];
  const keys = found.length > 0 ? found : ["PATH"];
  // Of several spellings, a process on Windows gets the first in code-unit order, whichever was set last.
  const path = [venvBin, env[keys[0] as string]].filter(Boolean).join(delimiter);
  return { ...env, ...Object.fromEntries(keys.map((key) => [key, path])) };
}
