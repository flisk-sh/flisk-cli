// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { cwd } from "node:process";
import { clearDiscoveryCache } from "../../utils/discovery-context.js";
import { errorFactories } from "../../utils/errors.js";
import {
  createMachineEnvelope,
  type MachineEnvelope,
  toMachineError,
} from "../../utils/machine-output.js";
import { findProjectRoot } from "../../utils/paths.js";
import type { McpToolResult } from "../server.js";
import { projectPath } from "./shared.js";

/**
 * The project root a read-only tool reads. It walks up from `projectPath` (or the directory the MCP server runs in)
 * exactly as the child's working directory did, so the tool and the CLI find the same project. A missing project is
 * thrown, not printed, so the handler can answer with the CLI's error envelope (#887).
 */
export function toolProjectRoot(value: unknown): string {
  const start = projectPath(value) ?? cwd();
  const root = findProjectRoot(start);
  if (!root) {
    throw errorFactories.notInProject(start);
  }
  // The server outlives many edits of service.json, and nothing tells it about them: each call reads the files again,
  // as the child process it replaces did.
  clearDiscoveryCache(root);
  return root;
}

/**
 * Runs a read-only report in the server process and returns it as a tool result: the same
 * `{schemaVersion, data, errors}` envelope the CLI prints, and the same error envelope it prints on failure, so a
 * caller cannot tell an in-process answer from a child's (#887). Nothing is printed and no child is spawned.
 */
export function inProcessResult(build: () => MachineEnvelope<unknown>): McpToolResult {
  try {
    const envelope = build();
    const data = envelope.data as { ok?: unknown } | null;
    // A skipped manifest or a failed runtime check is an error result, matching the CLI envelope (#1574, #887).
    return {
      data: envelope,
      isError: envelope.errors.length > 0 || data?.ok === false,
    };
  } catch (error) {
    const { error: machineError } = toMachineError(error);
    return { data: createMachineEnvelope(null, [machineError]), isError: true };
  }
}
