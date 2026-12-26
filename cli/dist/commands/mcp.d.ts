import { Command } from "commander";
import { type McpServer } from "../mcp/server.js";
/**
 * Read newline-delimited JSON-RPC messages from `input` and write responses to `output`. A tool call waits for the writes
 * sent before it, and a write also for the reads, so a pipelined `resource_create` followed by `agent_list` never races
 * (#1208). Everything else (ping, tools/list, a cancel) is answered at once, and `wait` holds nothing up (#1363). `notifications/cancelled`
 * aborts in-flight work and drops a request that is still waiting its turn. A batch is answered with one array once all its
 * requests are done.
 */
export declare function serveMcpStdio(server: McpServer, input?: NodeJS.ReadableStream, output?: NodeJS.WritableStream): Promise<void>;
export declare const mcpCommand: Command;
