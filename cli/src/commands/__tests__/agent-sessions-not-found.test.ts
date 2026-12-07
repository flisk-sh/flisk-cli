// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as http from "node:http";
import type { AddressInfo } from "node:net";
import * as net from "node:net";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { getCustomAgentIndexTemplate } from "../../agent-runtimes/custom-index-template.js";
import { createFliskTools } from "../../mcp/tools.js";
import { createTempProject } from "../../test-support/index.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const cliPath = path.join(repoRoot, "cli", "bin", "flisk.js");

function runFliskAsync(args: string[], cwd: string, env: Record<string, string> = {}) {
  return new Promise<{ status: number | null; stdout: string; stderr: string; output: string }>(
    (resolve) => {
      const child = spawn(process.execPath, [cliPath, ...args], {
        cwd,
        env: { ...process.env, NO_COLOR: "1", ...env },
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk) => {
        stdout += chunk;
      });
      child.stderr.on("data", (chunk) => {
        stderr += chunk;
      });
      child.on("close", (status) => resolve({ status, stdout, stderr, output: stdout + stderr }));
    },
  );
}

async function allocateFreePort(): Promise<number> {
  const probe = net.createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const port = (probe.address() as AddressInfo).port;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
}

async function waitForHealth(port: number, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`);
      if (res.ok) return;
    } catch {
      // Agent still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Generated agent on port ${port} did not become healthy in ${timeoutMs}ms`);
}

describe("flisk agent sessions --session-id unknown vs zero-turn sessions (#485)", () => {
  it("fails with SESSION_NOT_FOUND for unknown ids, returns the same via MCP agent_sessions, and still shows existing zero-turn sessions on a real generated agent", async () => {
    const port = await allocateFreePort();
    const projectRoot = createTempProject({
      resources: {
        a1: { appType: "agent", port, command: "node index.ts" },
      },
    });
    const agentDir = path.join(projectRoot, "services", "a1");
    const stateDir = path.join(agentDir, ".agent-state");
    fs.mkdirSync(stateDir, { recursive: true });
    const indexPath = path.join(agentDir, "index.ts");
    fs.writeFileSync(indexPath, getCustomAgentIndexTemplate("a1", "files", { port }));
    // Pre-seed an existing session that has zero turns recorded.
    fs.writeFileSync(
      path.join(stateDir, "empty-existing.json"),
      JSON.stringify({ sessionId: "empty-existing", messages: [] }),
    );

    const agentProcess = spawn(process.execPath, [indexPath], {
      cwd: agentDir,
      env: { ...process.env, PORT: String(port), AGENT_STATE_DIR: stateDir },
      stdio: ["ignore", "pipe", "pipe"],
    });

    try {
      await waitForHealth(port);

      // 1. Direct HTTP GET /session for an unknown id returns 404 session_not_found.
      const missingHttp = await fetch(`http://127.0.0.1:${port}/session`, {
        headers: { "x-session-id": "typo-id" },
      });
      expect(missingHttp.status).toBe(404);
      expect(await missingHttp.json()).toEqual({
        error: "session_not_found",
        sessionId: "typo-id",
      });

      // 2. CLI --json exits 1 with SESSION_NOT_FOUND and the command to list sessions.
      const cliJson = await runFliskAsync(
        ["agent", "sessions", "a1", "--session-id", "typo-id", "--json"],
        projectRoot,
      );
      expect(cliJson.status).toBe(1);
      const envelope = JSON.parse(cliJson.stdout);
      expect(envelope.data).toBeNull();
      expect(envelope.errors).toEqual([
        {
          code: "SESSION_NOT_FOUND",
          message: 'Session "typo-id" not found on agent "a1".',
          suggestions: ["List sessions with: flisk agent sessions a1"],
        },
      ]);

      // 3. CLI human output exits 1 with the error and list-sessions hint.
      const cliHuman = await runFliskAsync(
        ["agent", "sessions", "a1", "--session-id", "typo-id"],
        projectRoot,
      );
      expect(cliHuman.status).toBe(1);
      expect(cliHuman.output).toContain('Session "typo-id" not found on agent "a1".');
      expect(cliHuman.output).toContain("flisk agent sessions a1");

      // 4. MCP tool `agent_sessions` returns the same SESSION_NOT_FOUND error.
      const tools = createFliskTools(async (args, opts) => {
        const res = await runFliskAsync(args, opts?.cwd ?? projectRoot);
        return { exitCode: res.status, stdout: res.stdout, stderr: res.stderr };
      });
      const agentSessionsTool = tools.find((tool) => tool.name === "agent_sessions");
      expect(agentSessionsTool).toBeDefined();
      const mcpResult = await agentSessionsTool?.handler({
        resource: "a1",
        sessionId: "typo-id",
        projectPath: projectRoot,
      });
      expect(mcpResult?.isError).toBe(true);
      expect(mcpResult?.data).toMatchObject({
        data: null,
        errors: [
          {
            code: "SESSION_NOT_FOUND",
            message: 'Session "typo-id" not found on agent "a1".',
            suggestions: ["List sessions with: flisk agent sessions a1"],
          },
        ],
      });

      // 5. An existing session with zero turns is still shown (exit 0).
      const emptyExisting = await runFliskAsync(
        ["agent", "sessions", "a1", "--session-id", "empty-existing", "--json"],
        projectRoot,
      );
      expect(emptyExisting.status).toBe(0);
      expect(JSON.parse(emptyExisting.stdout).data).toEqual({
        agent: "a1",
        port,
        session: { sessionId: "empty-existing", turns: 0, messages: [] },
      });

      // 6. A session with a recorded turn continues to work normally.
      const turnRes = await fetch(`http://127.0.0.1:${port}/turn`, {
        method: "POST",
        headers: { "x-session-id": "real-sess", "content-type": "application/json" },
        body: JSON.stringify({ input: "hi" }),
      });
      expect(turnRes.status).toBe(200);

      const realSession = await runFliskAsync(
        ["agent", "sessions", "a1", "--session-id", "real-sess", "--json"],
        projectRoot,
      );
      expect(realSession.status).toBe(0);
      expect(JSON.parse(realSession.stdout).data.session).toMatchObject({
        sessionId: "real-sess",
        turns: 1,
      });
    } finally {
      agentProcess.kill("SIGTERM");
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  }, 30_000);

  it("rejects fabricated empty 200 sessions from older agents while still showing listed zero-turn sessions", async () => {
    const server = http.createServer((req, res) => {
      res.setHeader("content-type", "application/json");
      if (req.url?.endsWith("/sessions")) {
        res.end(
          JSON.stringify({
            sessions: [
              {
                sessionId: "zero-turn-real",
                lastActivity: "2026-12-06T00:00:00.000Z",
                status: "idle",
                checkpointBytes: 42,
              },
            ],
            total: 1,
          }),
        );
        return;
      }
      const id = String(req.headers["x-session-id"] ?? "");
      res.end(JSON.stringify({ sessionId: id, turns: 0, messages: [] }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    const projectRoot = createTempProject({
      resources: { bot: { appType: "agent", port, command: "node index.ts" } },
    });

    try {
      const missing = await runFliskAsync(
        ["agent", "sessions", "bot", "--session-id", "typo-id", "--json"],
        projectRoot,
      );
      expect(missing.status).toBe(1);
      expect(JSON.parse(missing.stdout).errors).toEqual([
        {
          code: "SESSION_NOT_FOUND",
          message: 'Session "typo-id" not found on agent "bot".',
          suggestions: ["List sessions with: flisk agent sessions bot"],
        },
      ]);

      const existing = await runFliskAsync(
        ["agent", "sessions", "bot", "--session-id", "zero-turn-real", "--json"],
        projectRoot,
      );
      expect(existing.status).toBe(0);
      expect(JSON.parse(existing.stdout).data.session).toEqual({
        sessionId: "zero-turn-real",
        turns: 0,
        messages: [],
      });
    } finally {
      server.close();
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  }, 30_000);
});
