// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

import { execFile } from "node:child_process";
import { redactProjectText } from "../secret-redaction.js";
import { findOnPath } from "../which.js";

/** Resolve the `tilt` binary once per process, so every `flisk up --wait` tick reuses it instead of re-walking PATH. (#870) */
const tiltPath = findOnPath("tilt") ?? "tilt";

export function tiltGetUiResources(port: number): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      tiltPath,
      ["get", "uiresources", "-o", "json", "--port", String(port)],
      { timeout: 15_000, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout) => resolve(error ? null : stdout),
    );
  });
}

/** Raw `tilt get session -o json` answer, or null when Tilt cannot be read. Its `spec.tiltfilePath` names the loaded Tiltfile. */
export function tiltGetSession(port: number): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      tiltPath,
      ["get", "session", "-o", "json", "--port", String(port)],
      { timeout: 15_000, maxBuffer: 1024 * 1024 },
      (error, stdout) => resolve(error ? null : stdout),
    );
  });
}

export function tiltResourceLogs(port: number, name: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      tiltPath,
      ["logs", name, "--port", String(port)],
      { timeout: 15_000, maxBuffer: 16 * 1024 * 1024 },
      // An application can print its own environment, so what the user or an agent reads is masked here, at the one place every
      // `flisk up` log excerpt comes from (failure reasons, timeouts, URL checks).
      (error, stdout) => resolve(error ? null : redactProjectText(stdout)),
    );
  });
}

export function formatTail(text: string, maxLines = 10): string {
  const lines = text
    .trimEnd()
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0);
  return lines.slice(-maxLines).join("\n");
}
