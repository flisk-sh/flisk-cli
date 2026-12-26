// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { argSpec, option } from "../../spec-args.js";

/** The `down` tool's arguments, bound to the `flisk down` spec. */
export const downArgs = argSpec(["down"], ["--json", option("--dry-run", { arg: "dryRun" })]);

/** `flisk down [--dry-run] --json`. */
/** Stopping many containers, or a `--purge`, can take minutes; killing `flisk down` half-way leaves some running (#889). */
export const DOWN_TIMEOUT_MS = 600_000;

export function buildDownArgs(args: Record<string, unknown>): string[] {
  return downArgs.build(args);
}
