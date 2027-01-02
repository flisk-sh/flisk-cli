// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
/// <reference types="vite/client" />

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";

import { tmpdir } from "node:os";

import { join } from "node:path";

import { beforeEach, describe, expect, it } from "vitest";
import {
  fakeUp,
  loadRegisteredCommandMap,
  recordingTools,
  resetSpawnMock,
} from "./test-support.js";

beforeEach(() => {
  resetSpawnMock();
});

import { FliskError } from "../../../utils/errors.js";
import { TOOL_TABLE } from "../../tools/table.js";
import { createFliskTools } from "../../tools.js";

describe("tool annotations", () => {
  const tools = createFliskTools(async () => ({ exitCode: 0, stdout: "{}", stderr: "" }));
  const byName = new Map(tools.map((tool) => [tool.name, tool]));

  it("gives every tool behavior hints", () => {
    for (const tool of tools) {
      expect(tool.annotations, tool.name).toBeDefined();
    }
  });

  it("marks the inspection tools read-only and the rest as writes", () => {
    const readOnly = [
      "doctor",
      "status",
      "wait",
      "logs",
      "resource_list",
      "agent_list",
      "agent_sessions",
      "stack_list",
      "project_info",
      "project_templates",
      "network_list",
      "config_verify",
      "config_explain",
      "runtime_check",
    ];
    for (const name of readOnly) {
      expect(byName.get(name)?.annotations?.readOnlyHint, name).toBe(true);
    }
    for (const tool of tools.filter((t) => !readOnly.includes(t.name))) {
      expect(tool.annotations?.readOnlyHint, tool.name).toBe(false);
    }
  });

  it("maps every read-only MCP tool to a registered CLI command or lists it as MCP-only", () => {
    const commands = loadRegisteredCommandMap();
    const mcpOnlyReadTools = new Set<string>(["project_templates"]);
    const readOnlyToolToCli: Record<string, [string] | [string, string]> = {
      doctor: ["doctor"],
      status: ["status"],
      wait: ["wait"],
      logs: ["logs"],
      resource_list: ["resources"],
      agent_list: ["agent", "list"],
      agent_sessions: ["agent", "sessions"],
      stack_list: ["stacks"],
      project_info: ["info"],
      network_list: ["networks"],
      config_verify: ["config", "verify"],
      config_explain: ["config", "explain"],
      runtime_check: ["runtime"],
    };

    const readOnlyTools = tools.filter((t) => t.annotations?.readOnlyHint === true);
    expect(readOnlyTools.length).toBeGreaterThan(0);

    for (const tool of readOnlyTools) {
      if (mcpOnlyReadTools.has(tool.name)) {
        expect(
          readOnlyToolToCli[tool.name],
          `${tool.name} cannot be both MCP-only and CLI-mapped`,
        ).toBeUndefined();
        continue;
      }

      const cliPath = readOnlyToolToCli[tool.name];
      expect(
        cliPath,
        `Read-only MCP tool "${tool.name}" must be mapped to a CLI command or listed in mcpOnlyReadTools`,
      ).toBeDefined();

      const [rootName, subName] = cliPath;
      const rootCmd = commands.get(rootName);
      expect(rootCmd, `CLI command "flisk ${rootName}" for tool "${tool.name}"`).toBeDefined();

      const targetCmd = subName
        ? rootCmd?.commands.find((c) => c.name() === subName || c.aliases().includes(subName))
        : rootCmd;
      expect(
        targetCmd,
        `CLI command "flisk ${cliPath.join(" ")}" for read-only MCP tool "${tool.name}"`,
      ).toBeDefined();

      const hasJsonOption = targetCmd?.options.some((opt) => opt.long === "--json");
      expect(hasJsonOption, `CLI command "flisk ${cliPath.join(" ")}" must support --json`).toBe(
        true,
      );

      // When a read-only tool is named `<group>_<subcommand>` and `flisk <group>` is a command group with subcommands,
      // `flisk <group> <subcommand>` must exist so CLI users following MCP naming do not hit "unknown command".
      const parts = tool.name.split("_");
      if (parts.length === 2) {
        const [groupName, actionName] = parts;
        const groupCmd = commands.get(groupName);
        if (groupCmd && groupCmd.commands.length > 0) {
          const matchingSub = groupCmd.commands.find(
            (c) => c.name() === actionName || c.aliases().includes(actionName),
          );
          expect(
            matchingSub,
            `Read-only tool "${tool.name}" implies "flisk ${groupName} ${actionName}" on command group "${groupName}"`,
          ).toBeDefined();
        }
      }
    }
  });

  it("flags the tools that can discard or overwrite files as destructive", () => {
    for (const name of [
      "down",
      "config_regenerate",
      "resource_create",
      "tool_add",
      "project_import",
    ]) {
      expect(byName.get(name)?.annotations?.destructiveHint, name).toBe(true);
    }
  });
});

describe("confirm safeguards and output masking", () => {
  it("refuses resource_run without confirm, with a message the agent can act on", async () => {
    const { seen, tools } = recordingTools("{}");
    const run = tools.find((t) => t.name === "resource_run");
    await expect(run?.handler({ resource: "api", command: ["node", "seed.js"] })).rejects.toThrow(
      "needs confirm: true",
    );
    await expect(
      run?.handler({ resource: "api", command: ["node", "seed.js"], confirm: false }),
    ).rejects.toThrow("confirm: true");
    expect(seen).toEqual([]);
    await run?.handler({ resource: "api", command: ["node", "seed.js"], confirm: true });
    expect(seen.map((s) => s.args)).toEqual([["run", "api", "--json", "--", "node", "seed.js"]]);
  });

  it.each([
    { part: 8080, confirm: undefined },
    { part: true, confirm: undefined },
    { part: 8080, confirm: false },
    { part: true, confirm: false },
    { part: 8080, confirm: true },
    { part: true, confirm: true },
  ])("refuses non-string command part $part with confirm=$confirm", async ({ part, confirm }) => {
    const { seen, tools } = recordingTools("{}");
    const run = tools.find((t) => t.name === "resource_run");
    await expect(
      run?.handler({ resource: "api", command: ["echo", "--port", part, "--force"], confirm }),
    ).rejects.toThrow("command parts must be strings");
    expect(seen).toEqual([]);
  });

  it("preserves every string command part including spaces and empty strings", async () => {
    const { seen, tools } = recordingTools("{}");
    const run = tools.find((t) => t.name === "resource_run");
    const command = ["printf", "%s", "hello world", "", "--force"];
    await run?.handler({ resource: "api", command, confirm: true });
    expect(seen.map((s) => s.args)).toEqual([["run", "api", "--json", "--", ...command]]);
  });

  it("refuses project_import with force unless confirm or dryRun", async () => {
    const { seen, tools } = recordingTools("{}");
    const imp = tools.find((t) => t.name === "project_import");
    await expect(imp?.handler({ force: true })).rejects.toThrow("needs confirm: true");
    expect(seen).toEqual([]);
    await imp?.handler({});
    await imp?.handler({ force: true, dryRun: true });
    await imp?.handler({ force: true, confirm: true });
    expect(seen.map((s) => s.args)).toEqual([
      ["import", "--json"],
      ["import", "--dry-run", "--force", "--json"],
      ["import", "--force", "--json"],
    ]);
  });

  it("no longer suggests printenv of a secret in the resource_run description", () => {
    const tools = createFliskTools(async () => ({ exitCode: 0, stdout: "", stderr: "" }));
    const run = tools.find((t) => t.name === "resource_run");
    expect(JSON.stringify(run)).not.toContain("DATABASE_URL");
  });

  it("masks a .env value in the resource_run result", async () => {
    const secretDir = mkdtempSync(join(tmpdir(), "flisk-mcp-secret-"));
    try {
      mkdirSync(join(secretDir, ".flisk"), { recursive: true });
      writeFileSync(join(secretDir, ".flisk", "project.json"), JSON.stringify({ name: "s" }));
      writeFileSync(
        join(secretDir, ".env"),
        "DATABASE_URL=postgres://u:hunter2-very-secret@db/app\n",
      );
      const stdout = JSON.stringify({
        schemaVersion: 1,
        data: { exitCode: 0, stdout: "postgres://u:hunter2-very-secret@db/app\n", stderr: "" },
        errors: [],
      });
      const { tools } = recordingTools(stdout);
      const result = await tools
        .find((t) => t.name === "resource_run")
        ?.handler({
          projectPath: secretDir,
          resource: "api",
          command: ["env"],
          confirm: true,
        });
      expect(JSON.stringify(result)).not.toContain("hunter2-very-secret");
      expect(JSON.stringify(result)).toContain("[REDACTED]");
    } finally {
      rmSync(secretDir, { recursive: true, force: true });
    }
  });

  it.each([
    ["resource_list", {}],
    ["stack_list", { services: true }],
    ["status", {}],
  ])(
    "%s shows a service name equal to a .env value, not [REDACTED] (#1372)",
    async (name, args) => {
      const nameDir = mkdtempSync(join(tmpdir(), "flisk-mcp-name-"));
      try {
        mkdirSync(join(nameDir, ".flisk"), { recursive: true });
        writeFileSync(join(nameDir, ".flisk", "project.json"), JSON.stringify({ name: "n" }));
        mkdirSync(join(nameDir, "services", "storefront"), { recursive: true });
        writeFileSync(
          join(nameDir, "services", "storefront", "service.json"),
          JSON.stringify({ appName: "storefront", appType: "backend", port: 3020, stack: "main" }),
        );
        writeFileSync(join(nameDir, ".env"), "APP_NAME=storefront\n");
        const stdout = JSON.stringify({
          schemaVersion: 1,
          data: { name: "storefront", path: "services/storefront" },
          errors: [],
        });
        const { tools } = recordingTools(stdout);
        const result = await tools
          .find((t) => t.name === name)
          ?.handler({ ...args, projectPath: nameDir });
        const json = JSON.stringify(result);
        expect(json).toContain("storefront");
        expect(json).not.toContain("[REDACTED]");
      } finally {
        rmSync(nameDir, { recursive: true, force: true });
      }
    },
  );

  it("still masks secrets under any variable name, and masks a name that is a value in resource_run stdout (#1372)", async () => {
    const nameDir = mkdtempSync(join(tmpdir(), "flisk-mcp-name-"));
    try {
      mkdirSync(join(nameDir, ".flisk"), { recursive: true });
      writeFileSync(join(nameDir, ".flisk", "project.json"), JSON.stringify({ name: "n" }));
      mkdirSync(join(nameDir, "services", "main", "storefront"), { recursive: true });
      writeFileSync(
        join(nameDir, "services", "main", "storefront", "service.json"),
        JSON.stringify({ appName: "storefront", appType: "backend", port: 3020, stack: "main" }),
      );
      writeFileSync(
        join(nameDir, ".env"),
        [
          "APP_NAME=storefront",
          "API_TOKEN=tok-abcdef123456",
          "AUTH=auth-secret-98765",
          "DSN=dsn-secret-55555",
          "",
        ].join("\n"),
      );
      const stdout = JSON.stringify({
        schemaVersion: 1,
        data: {
          exitCode: 0,
          stdout: "storefront tok-abcdef123456 auth-secret-98765 dsn-secret-55555\n",
          stderr: "",
        },
        errors: [],
      });
      const { tools } = recordingTools(stdout);
      const result = await tools
        .find((t) => t.name === "resource_run")
        ?.handler({ projectPath: nameDir, resource: "api", command: ["env"], confirm: true });
      const json = JSON.stringify(result);
      expect(json).not.toContain("storefront");
      expect(json).not.toContain("tok-abcdef123456");
      expect(json).not.toContain("auth-secret-98765");
      expect(json).not.toContain("dsn-secret-55555");
      expect(json).toContain("[REDACTED]");
    } finally {
      rmSync(nameDir, { recursive: true, force: true });
    }
  });

  it("shows a service name that equals a secret in identity fields only, and masks that value in command output (#1372)", async () => {
    const collideDir = mkdtempSync(join(tmpdir(), "flisk-mcp-collide-"));
    try {
      mkdirSync(join(collideDir, ".flisk"), { recursive: true });
      writeFileSync(join(collideDir, ".flisk", "project.json"), JSON.stringify({ name: "n" }));
      mkdirSync(join(collideDir, "services", "main", "storefront"), { recursive: true });
      writeFileSync(
        join(collideDir, "services", "main", "storefront", "service.json"),
        JSON.stringify({ appName: "storefront", appType: "backend", port: 3020, stack: "main" }),
      );
      writeFileSync(join(collideDir, ".env"), "API_TOKEN=storefront\n");

      const listStdout = JSON.stringify({
        schemaVersion: 1,
        data: { name: "storefront", path: "services/main/storefront" },
        errors: [],
      });
      const listed = recordingTools(listStdout).tools.find((t) => t.name === "resource_list");
      const listJson = JSON.stringify(await listed?.handler({ projectPath: collideDir }));
      expect(listJson).toContain("storefront");
      expect(listJson).not.toContain("[REDACTED]");

      const runStdout = JSON.stringify({
        schemaVersion: 1,
        data: { exitCode: 0, stdout: "API_TOKEN=storefront\n", stderr: "storefront\n" },
        errors: [],
      });
      const ran = recordingTools(runStdout).tools.find((t) => t.name === "resource_run");
      const runJson = JSON.stringify(
        await ran?.handler({
          projectPath: collideDir,
          resource: "storefront",
          command: ["env"],
          confirm: true,
        }),
      );
      expect(runJson).not.toContain("storefront");
      expect(runJson).toContain("[REDACTED]");
    } finally {
      rmSync(collideDir, { recursive: true, force: true });
    }
  });

  it.each([
    [
      "status",
      {},
      // Shape of `flisk status --json` (data.stacks, data.platformServices, data.unassignedResources, data.unhealthy).
      {
        stacks: [
          {
            name: "main",
            resourceCount: 1,
            resources: ["storefront"],
            healthyCount: 0,
            healthTotal: 1,
          },
        ],
        platformServices: [
          {
            capability: "database",
            name: "PostgreSQL",
            isEnabled: true,
            users: ["storefront"],
            reason: "on: used by 1 resource",
          },
        ],
        unassignedResources: ["storefront"],
        unhealthy: ["storefront"],
      },
    ],
    [
      "project_info",
      {},
      // Shape of `flisk projects --json` for one project: data.stacks is a list of stack names.
      {
        projectRoot: "/project",
        configured: true,
        missingFiles: [],
        resources: 1,
        stacks: ["storefront"],
        unassignedResources: 0,
      },
    ],
    [
      "stack_assign",
      { stack: "main", resources: ["storefront"] },
      // Shape of `flisk stack --json`: each assigned entry carries its name and service.json path.
      {
        stack: "main",
        assigned: [{ name: "storefront", configPath: "services/storefront/service.json" }],
        stacks: [{ name: "main", resourceCount: 1 }],
        unassigned: [],
      },
    ],
  ])(
    "%s shows names that equal a .env value in its name lists, not [REDACTED] (#1372)",
    async (name, args, data) => {
      const listDir = mkdtempSync(join(tmpdir(), "flisk-mcp-lists-"));
      try {
        mkdirSync(join(listDir, ".flisk"), { recursive: true });
        writeFileSync(join(listDir, ".flisk", "project.json"), JSON.stringify({ name: "n" }));
        mkdirSync(join(listDir, "services", "storefront"), { recursive: true });
        writeFileSync(
          join(listDir, "services", "storefront", "service.json"),
          JSON.stringify({ appName: "storefront", appType: "backend", port: 3020, stack: "main" }),
        );
        writeFileSync(join(listDir, ".env"), "API_TOKEN=storefront\n");
        const stdout = JSON.stringify({ schemaVersion: 1, data, errors: [] });
        const { tools } = recordingTools(stdout);
        const result = await tools
          .find((t) => t.name === name)
          ?.handler({ ...args, projectPath: listDir });
        const json = JSON.stringify(result);
        // project_info reports stack names, not resource names; the others list storefront.
        expect(json).toContain(name === "project_info" ? "main" : "storefront");
        expect(json).not.toContain("[REDACTED]");
      } finally {
        rmSync(listDir, { recursive: true, force: true });
      }
    },
  );
});

describe("unknown arguments over the real tool registry", () => {
  it("refuses a made-up argument on every tool without running the CLI", async () => {
    const { createMcpServer } = await import("../../server.js");
    const { seen, tools } = recordingTools("{}");
    const server = createMcpServer(tools, { name: "flisk", version: "1.0.0" });
    for (const tool of tools) {
      const line = await server.handleLine(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: tool.name, arguments: { bogusArgument: 1 } },
        }),
      );
      const result = (
        JSON.parse(line as string) as { result: { isError: boolean; content: { text: string }[] } }
      ).result;
      expect(result.isError, tool.name).toBe(true);
      expect(result.content[0]?.text, tool.name).toContain("Unknown argument: bogusArgument");
    }
    expect(seen).toEqual([]);
  });
  it("points logs {resource} at services and resource_restart {name} at resource", async () => {
    const { createMcpServer } = await import("../../server.js");
    const { tools } = recordingTools("{}");
    const server = createMcpServer(tools, { name: "flisk", version: "1.0.0" });
    const text = async (name: string, args: unknown): Promise<string> => {
      const line = await server.handleLine(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      );
      return (
        (JSON.parse(line as string) as { result: { content: { text: string }[] } }).result
          .content[0]?.text ?? ""
      );
    };
    expect(await text("logs", { resource: "agent" })).toContain(
      `Did you mean "services" instead of "resource"?`,
    );
    expect(await text("resource_restart", { name: "agent" })).toContain(
      `Did you mean "resource" instead of "name"?`,
    );
  });
});

describe("the tool data table", () => {
  it("has a name, description, schema and run adapter on every row", () => {
    const seen = new Set<string>();
    for (const spec of TOOL_TABLE) {
      expect(spec.name, spec.name).toMatch(/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/);
      expect(seen.has(spec.name), spec.name).toBe(false);
      seen.add(spec.name);
      expect(spec.description.trim(), spec.name).toMatch(/[.!?]["')`]?$/);
      expect(spec.inputSchema.type, spec.name).toBe("object");
      expect(spec.annotations, spec.name).toBeDefined();
      expect(typeof spec.run, spec.name).toBe("function");
      for (const alias of spec.aliases ?? []) expect(typeof alias).toBe("string");
    }
    expect(seen.size).toBe(TOOL_TABLE.length);
  });

  it("maps every row to an McpTool and runs it through the generic handler path", async () => {
    const { seen, tools } = recordingTools("{}", {}, fakeUp({ logs: [""] }).deps);
    expect(tools.map((t) => t.name)).toEqual(TOOL_TABLE.map((spec) => spec.name));
    for (const tool of tools) {
      expect(typeof tool.description, tool.name).toBe("string");
      expect(tool.inputSchema.type, tool.name).toBe("object");
      expect(tool.annotations, tool.name).toBeDefined();
      expect(typeof tool.handler, tool.name).toBe("function");
      const before = seen.length;
      try {
        // waitSeconds: 0 returns `up`'s detached child at once; the other rows ignore the argument.
        const result = await tool.handler({ waitSeconds: 0 });
        expect(typeof result.isError, tool.name).toBe("boolean");
        expect(result, tool.name).toHaveProperty("data");
        if (seen.length > before) {
          expect(
            seen.at(-1)?.args.every((arg) => typeof arg === "string"),
            tool.name,
          ).toBe(true);
        }
      } catch (error) {
        // A row with required arguments rejects before the CLI runs; its run adapter is still exercised.
        expect(error, tool.name).toBeInstanceOf(FliskError);
      }
    }
    // The CLI-backed rows all reached the fake runner (the rest: up, project_templates, and the rows that
    // need an argument).
    expect(seen.length).toBeGreaterThan(TOOL_TABLE.length / 3);
  });

  it("forwards the AbortSignal to the CLI runner for every CLI-backed tool", async () => {
    const { seen, tools } = recordingTools(
      JSON.stringify({ schemaVersion: 1, data: { ok: true }, errors: [] }),
      {},
      fakeUp({ logs: [""] }).deps,
    );
    const inProcessOrCustomRunner = new Set([
      "up",
      "resource_list",
      "stack_list",
      "project_info",
      "config_verify",
      "runtime_check",
      "project_templates",
    ]);
    const validArgsByTool: Record<string, Record<string, unknown>> = {
      resource_restart: { resource: "api" },
      resource_run: { resource: "api", command: ["echo", "ok"], confirm: true },
      agent_sessions: { resource: "bot" },
      config_explain: { file: "Tiltfile" },
      resource_create: { name: "orders-api" },
      tool_add: { tool: "postgresql" },
      stack_assign: { stack: "main", resources: ["api"] },
      project_eject: { confirm: true },
    };

    const checked: string[] = [];
    for (const tool of tools) {
      if (inProcessOrCustomRunner.has(tool.name)) continue;
      const controller = new AbortController();
      const before = seen.length;
      await tool.handler(validArgsByTool[tool.name] ?? {}, controller.signal);
      expect(seen.length, `${tool.name} should invoke the CLI runner`).toBe(before + 1);
      expect(seen.at(-1)?.signal, `${tool.name} must forward AbortSignal to the CLI runner`).toBe(
        controller.signal,
      );
      checked.push(tool.name);
    }

    expect(checked).toContain("wait");
    expect(checked).toContain("status");
    expect(checked).toContain("config_explain");
    expect(checked).toContain("stack_assign");
  });

  it("cancels an in-flight wait call via notifications/cancelled and answers ping right away", async () => {
    const { createMcpServer } = await import("../../server.js");
    let waitSignal: AbortSignal | undefined;
    const tools = createFliskTools(
      (_args, options) =>
        new Promise((_resolve, reject) => {
          waitSignal = options?.signal;
          const onAbort = () => reject(new Error("flisk run was cancelled"));
          if (options?.signal?.aborted) {
            onAbort();
            return;
          }
          options?.signal?.addEventListener("abort", onAbort, { once: true });
        }),
    );
    const server = createMcpServer(tools, { name: "flisk", version: "1.0.0" });

    const waitReply = server.handleLine(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "wait", arguments: { timeoutSeconds: 12 } },
      }),
    );
    await new Promise((resolve) => setImmediate(resolve));
    expect(waitSignal).toBeDefined();
    expect(waitSignal?.aborted).toBe(false);

    const cancelReply = await server.handleLine(
      JSON.stringify({
        jsonrpc: "2.0",
        method: "notifications/cancelled",
        params: { requestId: 1 },
      }),
    );
    expect(cancelReply).toBeNull();
    expect(waitSignal?.aborted).toBe(true);
    expect(await waitReply).toBeNull();

    const pingLine = await server.handleLine(
      JSON.stringify({ jsonrpc: "2.0", id: 2, method: "ping" }),
    );
    expect(JSON.parse(pingLine as string)).toMatchObject({ id: 2, result: {} });
  });
});
