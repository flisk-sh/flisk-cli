import { promptConfirm } from "./prompt.js";
export declare const TELEMETRY_URL = "https://analytics.flisk.si/cli";
export declare const TELEMETRY_QUESTION: string;
export interface TelemetryState {
    /** Missing until the person has answered. */
    answer?: "yes" | "no";
    /** Set by the first healthy stack, so the question waits until Flisk has worked once. */
    hasHadHealthyStack?: boolean;
    /** The ISO week that `projects` belongs to, in UTC, for example "2026-W52". */
    week?: string;
    /** Folders with a healthy stack in that week. They stay in this file; only their count is sent. */
    projects?: string[];
}
export interface TelemetryReport {
    week: string;
    healthyStacks: number;
}
export interface TelemetryOptions {
    /** Where the answer and this week's list are kept. */
    file?: string;
    env?: NodeJS.ProcessEnv;
    now?: Date;
    fetch?: typeof fetch;
}
export interface TelemetryQuestionOptions extends TelemetryOptions {
    isInteractive?: boolean;
    isCloudAgent?: boolean;
    confirm?: typeof promptConfirm;
}
export declare function telemetryFile(home?: string): string;
/** The environment variable that keeps telemetry off here whatever the person answered, or null. */
export declare function telemetryBlockedBy(env?: NodeJS.ProcessEnv): string | null;
/** The ISO 8601 week of a moment, in UTC: weeks start on Monday, and week 1 holds the first Thursday of the year. */
export declare function isoWeek(date: Date): string;
/** An unreadable file counts as "not answered", so it can never turn telemetry on. */
export declare function readTelemetryState(file?: string): TelemetryState;
/** Saves the answer. A no also deletes the list of this week. */
export declare function setTelemetryAnswer(answer: "yes" | "no", file?: string): void;
/**
 * Called when a stack is healthy: a service whose health check is optional does not hold it back. After a yes it adds the project to this week's list, and the first
 * healthy stack of a new week sends the count of the week before.
 */
export declare function recordHealthyStack(projectRoot: string, options?: TelemetryOptions): Promise<void>;
/**
 * Asks once, in a terminal, when an earlier stack was healthy. Enter means no.
 * Returns false when the person ended the question (Ctrl+C or Ctrl+D): the command should then stop too.
 */
export declare function askTelemetryOnce(options?: TelemetryQuestionOptions): Promise<boolean>;
