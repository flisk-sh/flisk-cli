import { Command } from "commander";
import { type MachineEnvelope } from "../utils/machine-output.js";
/**
 * The `flisk projects --check --json` envelope for one project. The command and the MCP `project_info` tool
 * both call it, so the tool answers in-process with the same report (#887).
 */
export declare function projectInfoEnvelope(projectRoot: string): MachineEnvelope<Record<string, unknown>>;
export declare const projectsCommand: Command;
