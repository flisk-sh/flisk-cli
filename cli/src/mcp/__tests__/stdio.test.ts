// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { serveMcpStdio } from "../../commands/mcp.js";
import { createTempProject } from "../../test-support/index.js";
import { createMcpServer, type McpTool } from "../server.js";

const cliBin = fileURLToPath(new URL("../../../bin/flisk.js", import.meta.url));

interface InitializeResponse {
  jsonrpc: string;
  id: number;
  result: {
    capabilities: { tools: { listChanged: boolean } };
    serverInfo: { name: string; version: string };
  };
}

interface ToolCallResponse {
  jsonrpc: string;
  id: number;
  result?: {
    isError?: boolean;
    structuredContent?: {
      schemaVersion: number;
      data: unknown;
      errors: { code: string }[];
    };
  };
}

describe("flisk mcp over stdio", () => {
  let child: ChildProcessWithoutNullStreams | undefined;

  afterEach(() => {
    if (child?.exitCode === null && child.signalCode === null) child.kill();
    child = undefined;
  });

  it("answers initialize from the built CLI with the same request id", async () => {
    const spawned = spawn(process.execPath, [cliBin, "mcp"], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    child = spawned;

    let stderr = "";
    spawned.stderr.setEncoding("utf8");
    spawned.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });

    const response = new Promise<InitializeResponse>((resolve, reject) => {
      const lines = createInterface({ input: spawned.stdout });
      // The full suite runs many CLI-spawning tests in parallel, so this budget is deliberately above vitest's
      // single-test timing. A passing run answers in well under a second.
      const timeout = setTimeout(() => {
        lines.close();
        reject(new Error(`timed out waiting for initialize response; stderr: ${stderr}`));
      }, 15_000);

      spawned.once("error", (error) => {
        clearTimeout(timeout);
        lines.close();
        reject(error);
      });
      spawned.once("exit", (code, signal) => {
        clearTimeout(timeout);
        lines.close();
        reject(
          new Error(`flisk mcp exited before initialize: ${code ?? signal}; stderr: ${stderr}`),
        );
      });
      lines.on("line", (line) => {
        // stdout carries only JSON-RPC messages; anything else is a protocol violation worth naming.
        let message: InitializeResponse;
        try {
          message = JSON.parse(line) as InitializeResponse;
        } catch {
          clearTimeout(timeout);
          lines.close();
          reject(new Error(`flisk mcp wrote non-JSON to stdout: ${line}; stderr: ${stderr}`));
          return;
        }
        if (message.id !== 1046) return;
        clearTimeout(timeout);
        lines.close();
        resolve(message);
      });
    });

    spawned.stdin.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 1046,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "smoke-test", version: "1.0.0" },
        },
      })}\n`,
    );

    await expect(response).resolves.toMatchObject({
      jsonrpc: "2.0",
      id: 1046,
      result: {
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "flisk" },
      },
    });
  });

  it("serializes pipelined requests in arrival order while keeping cancellation immediate (#1208)", async () => {
    let created = false;
    const order: string[] = [];
    const tools: McpTool[] = [
      {
        name: "create_thing",
        description: "slow mutating call",
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        handler: async () => {
          order.push("create:start");
          await new Promise((resolve) => setTimeout(resolve, 30));
          created = true;
          order.push("create:end");
          return { data: { created: true }, isError: false };
        },
      },
      {
        name: "list_things",
        description: "fast read call",
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        handler: async () => {
          order.push("list:start");
          const result = { data: { created }, isError: false };
          order.push("list:end");
          return result;
        },
      },
    ];
    const server = createMcpServer(tools, { name: "flisk", version: "1.0.0" });
    const input = new PassThrough();
    const output = new PassThrough();
    let stdout = "";
    output.setEncoding("utf8");
    output.on("data", (chunk: string) => {
      stdout += chunk;
    });

    const done = serveMcpStdio(server, input, output);
    const gotTwo = new Promise<void>((resolve) => {
      output.on("data", () => {
        if (stdout.trim().split("\n").length >= 2) resolve();
      });
    });

    input.write(
      `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "create_thing", arguments: {} } })}\n${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "list_things", arguments: {} } })}\n`,
    );
    await gotTwo;
    input.end();
    await done;

    expect(order).toEqual(["create:start", "create:end", "list:start", "list:end"]);
    const replies = stdout
      .trim()
      .split("\n")
      .map(
        (line) =>
          JSON.parse(line) as { id: number; result: { structuredContent: { created: boolean } } },
      );
    expect(replies.map((r) => r.id)).toEqual([1, 2]);
    expect(replies[1]?.result.structuredContent.created).toBe(true);
  });

  it("still delivers notifications/cancelled immediately while a slow request is running", async () => {
    let aborted = false;
    const tools: McpTool[] = [
      {
        name: "slow_op",
        description: "hangs until aborted",
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        handler: (_args, signal) =>
          new Promise((_resolve, reject) => {
            signal?.addEventListener("abort", () => {
              aborted = true;
              reject(new Error("aborted"));
            });
          }),
      },
    ];
    const server = createMcpServer(tools, { name: "flisk", version: "1.0.0" });
    const input = new PassThrough();
    const output = new PassThrough();

    const done = serveMcpStdio(server, input, output);
    input.write(
      `${JSON.stringify({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "slow_op", arguments: {} } })}\n`,
    );
    await new Promise((resolve) => setTimeout(resolve, 15));
    input.write(
      `${JSON.stringify({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 9 } })}\n`,
    );
    await new Promise((resolve) => setTimeout(resolve, 15));
    expect(aborted).toBe(true);
    input.end();
    await done;
  });

  it("holds a write back for an earlier read, but not for wait (#1363)", async () => {
    const order: string[] = [];
    const releases: (() => void)[] = [];
    const tool = (name: string, readOnlyHint: boolean): McpTool => ({
      name,
      description: name,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      annotations: { readOnlyHint },
      handler: async () => {
        order.push(`${name}:start`);
        if (readOnlyHint) await new Promise<void>((resolve) => releases.push(resolve));
        order.push(`${name}:end`);
        return { data: {}, isError: false };
      },
    });
    const server = createMcpServer(
      [tool("wait", true), tool("verify", true), tool("regenerate", false)],
      { name: "flisk", version: "1.0.0" },
    );
    const input = new PassThrough();
    const done = serveMcpStdio(server, input, new PassThrough());
    for (const [id, name] of ["wait", "verify", "regenerate"].entries()) {
      const params = { name, arguments: {} };
      input.write(`${JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params })}\n`);
    }
    await vi.waitFor(() => expect(order).toEqual(["wait:start", "verify:start"]));
    releases[1]();
    await vi.waitFor(() =>
      expect(order.slice(2)).toEqual(["verify:end", "regenerate:start", "regenerate:end"]),
    );
    releases[0]();
    input.end();
    await done;
  });

  it("does not run a request that was cancelled while it waited its turn", async () => {
    const ran: unknown[] = [];
    let release = () => {};
    const tools: McpTool[] = [
      {
        name: "write_thing",
        description: "records each call; the first one waits",
        inputSchema: { type: "object", properties: {}, additionalProperties: true },
        handler: async (args) => {
          ran.push(args.n);
          if (args.n === 1) await new Promise<void>((resolve) => (release = resolve));
          return { data: {}, isError: false };
        },
      },
    ];
    const server = createMcpServer(tools, { name: "flisk", version: "1.0.0" });
    const input = new PassThrough();
    const output = new PassThrough();
    let stdout = "";
    output.setEncoding("utf8");
    output.on("data", (chunk: string) => {
      stdout += chunk;
    });
    const call = (id: number) =>
      `${JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "write_thing", arguments: { n: id } } })}\n`;

    const done = serveMcpStdio(server, input, output);
    input.write(call(1) + call(2));
    input.write(
      `${JSON.stringify({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 2 } })}\n`,
    );
    input.write(call(3));
    await new Promise((resolve) => setTimeout(resolve, 15));
    release();
    await new Promise((resolve) => setTimeout(resolve, 30));
    input.end();
    await done;

    expect(ran).toEqual([1, 3]);
    const ids = stdout
      .trim()
      .split("\n")
      .map((line) => (JSON.parse(line) as { id: number }).id);
    expect(ids).toEqual([1, 3]);
  });

  it("returns NOT_IN_PROJECT for project_info outside a project (#1373)", async () => {
    const emptyDir = createTempProject({ projectJson: null });
    const spawned = spawn(process.execPath, [cliBin, "mcp"], {
      cwd: emptyDir,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    child = spawned;
    const lines = createInterface({ input: spawned.stdout });
    const pending = new Map<number, (message: ToolCallResponse) => void>();
    lines.on("line", (line) => {
      const message = JSON.parse(line) as ToolCallResponse;
      if (typeof message.id === "number") pending.get(message.id)?.(message);
    });
    const request = (payload: Record<string, unknown>, id: number) =>
      new Promise<ToolCallResponse>((resolve, reject) => {
        const timeout = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`timed out waiting for response ${id}`));
        }, 15_000);
        pending.set(id, (message) => {
          clearTimeout(timeout);
          pending.delete(id);
          resolve(message);
        });
        spawned.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, ...payload })}\n`);
      });

    const initialized = request(
      {
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "project-info-test", version: "1.0.0" },
        },
      },
      1047,
    );
    await expect(initialized).resolves.toMatchObject({ id: 1047 });
    spawned.stdin.write(
      `${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`,
    );

    const response = await request(
      {
        method: "tools/call",
        params: { name: "project_info", arguments: { projectPath: emptyDir } },
      },
      1048,
    );
    expect(response.result?.isError).toBe(true);
    expect(response.result?.structuredContent).toEqual({
      schemaVersion: 1,
      data: null,
      errors: [expect.objectContaining({ code: "NOT_IN_PROJECT" })],
    });
    lines.close();
  });

  /** A server on in-memory streams: send messages, then read the replies that arrived so far. */
  function connect(tools: McpTool[]) {
    const input = new PassThrough();
    const output = new PassThrough();
    const replies: unknown[] = [];
    createInterface({ input: output }).on("line", (line) => replies.push(JSON.parse(line)));
    const done = serveMcpStdio(createMcpServer(tools, { name: "t", version: "1" }), input, output);
    return {
      replies,
      send: (message: unknown) => input.write(`${JSON.stringify(message)}\n`),
      settle: () => new Promise((resolve) => setTimeout(resolve, 20)),
      close: async () => {
        input.end();
        await done;
      },
    };
  }
  const schema = { type: "object", properties: {}, additionalProperties: false };
  const request = (id: number, method: string, params?: unknown) => ({
    jsonrpc: "2.0",
    id,
    method,
    ...(params ? { params } : {}),
  });
  /** A tool that answers only when `release` is called. */
  function heldTool(name: string, readOnlyHint: boolean) {
    let release = (): void => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tool: McpTool = {
      name,
      description: name,
      inputSchema: schema,
      annotations: { readOnlyHint },
      handler: async () => {
        await gate;
        return { data: {}, isError: false };
      },
    };
    return { tool, release: () => release() };
  }
  const quick = (name: string, readOnlyHint: boolean): McpTool => ({
    name,
    description: name,
    inputSchema: schema,
    annotations: { readOnlyHint },
    handler: async () => ({ data: { name }, isError: false }),
  });

  it("answers ping and tools/list while a write runs, and holds later calls back (#1363)", async () => {
    const write = heldTool("write", false);
    const mcp = connect([write.tool, quick("read", true)]);
    mcp.send(request(1, "tools/call", { name: "write" }));
    mcp.send(request(2, "tools/call", { name: "read" }));
    mcp.send(request(3, "ping"));
    mcp.send(request(4, "tools/list"));
    await mcp.settle();
    expect(mcp.replies).toMatchObject([{ id: 3, result: {} }, { id: 4 }]);
    write.release();
    await mcp.settle();
    expect(mcp.replies.slice(2)).toMatchObject([{ id: 1 }, { id: 2 }]);
    await mcp.close();
  });

  it("runs other calls while a read such as wait is still running (#1363)", async () => {
    const wait = heldTool("wait", true);
    const mcp = connect([wait.tool, quick("read", true), quick("write", false)]);
    mcp.send(request(1, "tools/call", { name: "wait" }));
    mcp.send(request(2, "tools/call", { name: "read" }));
    mcp.send(request(3, "tools/call", { name: "write" }));
    await mcp.settle();
    expect(mcp.replies).toMatchObject([{ id: 2 }, { id: 3 }]);
    wait.release();
    await mcp.settle();
    expect(mcp.replies).toHaveLength(3);
    await mcp.close();
  });

  const initialize = (protocolVersion: string) => request(1, "initialize", { protocolVersion });

  it("answers a batch with one array in a 2025-03-26 session (#1364)", async () => {
    const mcp = connect([quick("read", true)]);
    mcp.send(initialize("2025-03-26"));
    mcp.send([
      request(2, "ping"),
      { jsonrpc: "2.0", method: "notifications/initialized" },
      request(3, "tools/call", { name: "read" }),
      7,
    ]);
    mcp.send([{ jsonrpc: "2.0", method: "notifications/initialized" }]);
    await mcp.settle();
    expect(mcp.replies).toHaveLength(2);
    expect(mcp.replies[1]).toMatchObject([
      { id: 2, result: {} },
      { id: 3 },
      { id: null, error: { code: -32600 } },
    ]);
    await mcp.close();
  });

  it("drops a batched request that is cancelled while it waits its turn (#1364)", async () => {
    const write = heldTool("write", false);
    const mcp = connect([write.tool, quick("read", true)]);
    mcp.send(initialize("2025-03-26"));
    mcp.send([
      request(2, "tools/call", { name: "write" }),
      request(3, "tools/call", { name: "read" }),
    ]);
    mcp.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 3 } });
    await mcp.settle();
    write.release();
    await mcp.settle();
    expect(mcp.replies[1]).toMatchObject([{ id: 2 }]);
    expect(mcp.replies[1]).toHaveLength(1);
    await mcp.close();
  });

  it("refuses a batch in a 2025-06-18 session and an empty one in any (#1364)", async () => {
    for (const [version, batch] of [
      ["2025-06-18", [request(2, "ping")]],
      ["2025-03-26", []],
    ] as const) {
      const mcp = connect([]);
      mcp.send(initialize(version));
      mcp.send(batch);
      await mcp.settle();
      expect(mcp.replies, version).toContainEqual({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Invalid request" },
      });
      await mcp.close();
    }
  });

  it("neither answers nor runs a message without an id (#1365)", async () => {
    let calls = 0;
    const mcp = connect([
      {
        ...quick("write", false),
        handler: async () => {
          calls += 1;
          return { data: {}, isError: false };
        },
      },
    ]);
    for (const method of ["ping", "initialize", "tools/list", "no/such"]) {
      mcp.send({ jsonrpc: "2.0", method });
    }
    mcp.send({ jsonrpc: "2.0", method: "tools/call", params: { name: "write" } });
    await mcp.settle();
    expect(mcp.replies).toEqual([]);
    expect(calls).toBe(0);
    await mcp.close();
  });
});
