// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** The `workspaces` globs of the root package.json, in either of its two forms; undefined when it does not decide this. */
function readWorkspaceGlobs(projectRoot: string): string[] | undefined {
  // pnpm reads its own file and ignores this field.
  if (existsSync(join(projectRoot, "pnpm-workspace.yaml"))) return undefined;
  try {
    const { workspaces } = JSON.parse(readFileSync(join(projectRoot, "package.json"), "utf-8")) as {
      workspaces?: string[] | { packages?: string[] };
    };
    const globs = Array.isArray(workspaces) ? workspaces : workspaces?.packages;
    return (globs ?? []).filter((glob) => typeof glob === "string");
  } catch {
    return undefined;
  }
}

function matches(glob: string[], folder: string[]): boolean {
  const [head, ...rest] = glob;
  if (head === undefined) return folder.length === 0;
  if (head === "**") return folder.some((_, i) => matches(rest, folder.slice(i))) || !rest.length;
  if (folder.length === 0) return false;
  const pattern = head.split("*");
  const name = folder[0] ?? "";
  const isMatch =
    pattern.length === 1
      ? name === head
      : name.length >= head.length - (pattern.length - 1) &&
        name.startsWith(pattern[0] ?? "") &&
        name.endsWith(pattern.at(-1) ?? "");
  return isMatch && matches(rest, folder.slice(1));
}

/**
 * True when the root package.json exists and none of its `workspaces` covers `folder` (relative to the root, with `/`), so
 * no service can import the package that lives there.
 */
export function isOutsideWorkspaces(projectRoot: string, folder: string): boolean {
  const globs = readWorkspaceGlobs(projectRoot);
  const parts = folder.split("/").filter((part) => part && part !== ".");
  return (
    globs !== undefined &&
    !globs.some((glob) =>
      matches(
        glob.split("/").filter((part) => part && part !== "."),
        parts,
      ),
    )
  );
}
