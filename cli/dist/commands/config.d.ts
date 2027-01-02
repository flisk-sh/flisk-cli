import { Command } from "commander";
import { type MachineEnvelope } from "../utils/machine-output.js";
export type { RegenerateChange } from "./config/plan.js";
export { regeneratePlan } from "./config/plan.js";
/**
 * The `flisk config verify --json` envelope. The command and the MCP `config_verify` tool both call it (#887).
 * `warn` prints discovery warnings; the MCP tool leaves them off so stdout stays the envelope alone.
 */
export declare function configVerifyEnvelope(projectRoot: string, options?: {
    diffFiles?: string[];
    ignoreVersion?: boolean;
    warn?: boolean;
}): MachineEnvelope<Record<string, unknown>>;
export declare const configCommand: Command;
