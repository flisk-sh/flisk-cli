import { Command } from "commander";
import { createMachineEnvelope } from "../utils/machine-output.js";
/** The `flisk runtime --check-assets --json` envelope, shared with the MCP `runtime_check` tool (#887). */
export declare function runtimeCheckEnvelope(): ReturnType<typeof createMachineEnvelope>;
export declare const runtimeCommand: Command;
