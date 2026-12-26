// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { createInterface } from "node:readline";
import { Command } from "commander";
import { resolveToolPolicy, toolsSkippedByReadOnly } from "../mcp/policy.js";
import { createMcpServer, type McpServer } from "../mcp/server.js";
import { createFliskTools } from "../mcp/tools.js";
import { getPackageVersion } from "../utils/paths.js";
import { createMcpCheckCommand } from "./mcp-check.js";

/** The fields of a JSON-RPC message that decide when it runs; the server validates the rest. */
interface IncomingMessage {
  jsonrpc?: unknown;
  method?: unknown;
  id?: unknown;
  params?: { requestId?: unknown };
}

/** The parsed line, or undefined for broken JSON: the server answers a broken line itself. */
function parseLine(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

/**
 * Read newline-delimited JSON-RPC messages from `input` and write responses to `output`. A tool call waits for the writes
 * sent before it, and a write also for the reads, so a pipelined `resource_create` followed by `agent_list` never races
 * (#1208). Everything else (ping, tools/list, a cancel) is answered at once, and `wait` holds nothing up (#1363). `notifications/cancelled`
 * aborts in-flight work and drops a request that is still waiting its turn. A batch is answered with one array once all its
 * requests are done.
 */
export async function serveMcpStdio(
  server: McpServer,
  input: NodeJS.ReadableStream = process.stdin,
  output: NodeJS.WritableStream = process.stdout,
): Promise<void> {
  const lines = createInterface({ input });
  const pending = new Set<Promise<void>>();
  let closed = false;
  /** Settles when every write received so far is done. */
  let writes: Promise<unknown> = Promise.resolve();
  /** The reads that are not done yet; a write waits for them. */
  const reads = new Set<Promise<unknown>>();

  // Requests that have not started yet. The server cannot abort what it has not seen, so a cancel is noted here.
  const waiting = new Set<{ key: string; cancelled: boolean }>();

  /** Runs one message when its turn comes and returns the response line, or null when there is none. */
  const answer = (line: string, parsed: unknown): Promise<string | null> => {
    const message = (parsed ?? {}) as IncomingMessage;
    if (message.jsonrpc === "2.0" && message.method === "notifications/cancelled") {
      const target = JSON.stringify(message.params?.requestId);
      for (const queued of waiting) if (queued.key === target) queued.cancelled = true;
    }
    const order = server.orderOf(parsed);
    if (order === "now") return server.handleLine(line);
    // JSON keeps the number 1 and the string "1" apart, as the server does.
    const entry = { key: JSON.stringify(message.id) ?? "", cancelled: false };
    waiting.add(entry);
    const run = async (): Promise<string | null> => {
      waiting.delete(entry);
      // A cancelled request gets no reply and must not run.
      return closed || entry.cancelled ? null : server.handleLine(line);
    };
    const before = order === "write" ? [writes, ...reads] : [writes];
    const task = Promise.allSettled(before).then(run);
    if (order === "write") writes = task;
    if (order === "read") {
      reads.add(task);
      void task.finally(() => reads.delete(task));
    }
    return task;
  };

  const answerBatch = async (batch: unknown[]): Promise<string | null> => {
    const replies = await Promise.all(batch.map((item) => answer(JSON.stringify(item), item)));
    const sent = replies.filter((reply) => reply !== null);
    return sent.length > 0 ? `[${sent.join(",")}]` : null;
  };

  lines.on("line", (line) => {
    const parsed = parseLine(line);
    const isBatch = Array.isArray(parsed) && parsed.length > 0 && server.acceptsBatches();
    const task = (isBatch ? answerBatch(parsed) : answer(line, parsed)).then((response) => {
      if (response && !closed) output.write(`${response}\n`);
    });
    pending.add(task);
    void task.finally(() => pending.delete(task));
  });

  await new Promise<void>((resolve) => lines.once("close", resolve));
  // stdin closed: nobody will read the replies, so abort in-flight calls (and their child processes) instead of
  // waiting for them to finish or time out.
  closed = true;
  server.close();
  await Promise.allSettled(pending);
}

export const mcpCommand = new Command("mcp")
  .description("Run a Model Context Protocol server over stdio for coding agents")
  // `flisk mcp` with no subcommand is still the stdio server; `flisk mcp check` is the only subcommand.
  .addCommand(createMcpCheckCommand())
  .option(
    "--read-only",
    "List and allow only the tools that change nothing (env FLISK_MCP_READ_ONLY=1)",
  )
  .option(
    "--tools <names>",
    "List and allow only these comma-separated tools (env FLISK_MCP_TOOLS)",
  )
  .addHelpText(
    "after",
    [
      "",
      "The server reads JSON-RPC on stdin and waits for a client, so it prints nothing in a terminal.",
      "Add it to an MCP client instead:",
      '  { "command": "flisk", "args": ["mcp"] }',
      "",
      "Examples:",
      "  flisk mcp                # started by an MCP client",
      "  flisk mcp --read-only    # for a reviewer or CI agent: doctor, status, logs and the other read tools only",
      "  flisk mcp --tools status,logs,doctor",
      "  flisk mcp check tools    # check the MCP resource named tools",
      "",
      "With both --read-only and --tools, only the named tools that change nothing are served. Each named",
      "tool that --read-only removes is reported on stderr (`up is not read-only; skipped because of",
      '--read-only`) and the server still starts. An unknown tool name, or an empty --tools "", is an',
      "error (exit code 1).",
    ].join("\n"),
  )
  .action(async (options: { readOnly?: boolean; tools?: string }) => {
    const tools = createFliskTools();
    const policy = resolveToolPolicy(tools, options);
    // Stdout is the protocol channel, so a named tool that read-only removes is reported on stderr. Without this,
    // `--read-only --tools up,status` served only `status` and said nothing about `up`.
    for (const name of toolsSkippedByReadOnly(tools, options)) {
      process.stderr.write(
        `${name} is not read-only; skipped because of --read-only (or FLISK_MCP_READ_ONLY)\n`,
      );
    }
    const server = createMcpServer(
      tools,
      {
        name: "flisk",
        version: getPackageVersion(),
        icons: [
          { src: "https://mcp.flisk.sh/icon-512.png", mimeType: "image/png", sizes: ["512x512"] },
        ],
      },
      policy,
    );
    // Stdout is the protocol channel. Nothing else may write to it; diagnostics go to stderr.
    await serveMcpStdio(server);
  });
