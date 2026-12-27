// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
/**
 * Opt-in telemetry: one number a week, only from people who said yes (docs/design/adr-opt-in-telemetry.md).
 *
 * The number is how many project folders had a healthy stack on this computer in one week. Without a yes nothing is
 * counted and nothing is sent. Everything here is best effort: a failure never reaches `flisk up`.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { detectHost, isCloudAgentHost } from "./agent-host.js";
import { writeTextFileAtomic } from "./atomic-write.js";
import { promptConfirm } from "./prompt.js";

export const TELEMETRY_URL = "https://analytics.flisk.si/cli";
/** `flisk up` may wait this long, at most once a week. */
const SEND_TIMEOUT_MS = 2_000;

export const TELEMETRY_QUESTION =
  "Share one number a week with Flisk: how many projects had a healthy stack on this computer?\n" +
  "No project names, code or ID. Turn it off at any time with `flisk telemetry off`. Share it?";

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

// Not ~/.flisk: that is a project's own folder when the home folder is a Flisk project, and can end up in git.
export function telemetryFile(home: string = homedir()): string {
  return join(home, ".config", "flisk", "telemetry.json");
}

const isSet = (value: string | undefined): boolean =>
  value !== undefined && value !== "" && value !== "0" && value.toLowerCase() !== "false";

/** The environment variable that keeps telemetry off here whatever the person answered, or null. */
export function telemetryBlockedBy(env: NodeJS.ProcessEnv = process.env): string | null {
  // Someone who sets it to "off", "no" or anything else we do not know wants it off.
  const { FLISK_TELEMETRY: own } = env;
  if (own !== undefined && !["1", "true", "yes", "on"].includes(own.toLowerCase())) {
    return "FLISK_TELEMETRY";
  }
  return ["DO_NOT_TRACK", "CI", "FLISK_OFFLINE"].find((name) => isSet(env[name])) ?? null;
}

/** The ISO 8601 week of a moment, in UTC: weeks start on Monday, and week 1 holds the first Thursday of the year. */
export function isoWeek(date: Date): string {
  const thursday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  thursday.setUTCDate(thursday.getUTCDate() + 4 - (thursday.getUTCDay() || 7));
  const year = thursday.getUTCFullYear();
  const week = Math.ceil(((thursday.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/** An unreadable file counts as "not answered", so it can never turn telemetry on. */
export function readTelemetryState(file: string = telemetryFile()): TelemetryState {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf-8"));
    if (typeof parsed !== "object" || parsed === null) return {};
    const { answer, hasHadHealthyStack, week, projects } = parsed as Record<string, unknown>;
    return {
      ...(answer === "yes" || answer === "no" ? { answer } : {}),
      ...(hasHadHealthyStack === true ? { hasHadHealthyStack } : {}),
      ...(typeof week === "string" && Array.isArray(projects)
        ? { week, projects: projects.filter((item): item is string => typeof item === "string") }
        : {}),
    };
  } catch {
    return {};
  }
}

function writeTelemetryState(file: string, state: TelemetryState): void {
  mkdirSync(dirname(file), { recursive: true });
  writeTextFileAtomic(file, `${JSON.stringify(state, null, 2)}\n`);
}

/** Saves the answer. A no also deletes the list of this week. */
export function setTelemetryAnswer(answer: "yes" | "no", file: string = telemetryFile()): void {
  const state = readTelemetryState(file);
  writeTelemetryState(
    file,
    answer === "yes"
      ? { ...state, answer }
      : { answer, hasHadHealthyStack: state.hasHadHealthyStack },
  );
}

/** One attempt, no retry: a lost week is better than a request that repeats. */
async function sendReport(report: TelemetryReport, fetchFn: typeof fetch): Promise<void> {
  await fetchFn(TELEMETRY_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(report),
    redirect: "error",
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  });
}

/**
 * Called when a stack is healthy: a service whose health check is optional does not hold it back. After a yes it adds the project to this week's list, and the first
 * healthy stack of a new week sends the count of the week before.
 */
export async function recordHealthyStack(
  projectRoot: string,
  options: TelemetryOptions = {},
): Promise<void> {
  const { file = telemetryFile(), env = process.env, now = new Date() } = options;
  if (telemetryBlockedBy(env)) return;
  try {
    const state = readTelemetryState(file);
    if (state.answer !== "yes") {
      if (!state.answer && !state.hasHadHealthyStack) {
        writeTelemetryState(file, { hasHadHealthyStack: true });
      }
      return;
    }
    const week = isoWeek(now);
    const { week: listedWeek, projects = [] } = state;
    const isSameWeek = listedWeek === week;
    if (isSameWeek && projects.includes(projectRoot)) return;
    // Saved before the request, so a second `flisk up` does not send the same week again.
    writeTelemetryState(file, {
      ...state,
      week,
      projects: isSameWeek ? [...projects, projectRoot] : [projectRoot],
    });
    if (listedWeek && !isSameWeek && projects.length > 0) {
      await sendReport(
        { week: listedWeek, healthyStacks: projects.length },
        options.fetch ?? fetch,
      );
    }
  } catch {
    // No network, a read-only home folder, a server that does not answer: the stack is up, and that is what counts.
  }
}

/**
 * Asks once, in a terminal, when an earlier stack was healthy. Enter means no.
 * Returns false when the person ended the question (Ctrl+C or Ctrl+D): the command should then stop too.
 */
export async function askTelemetryOnce(options: TelemetryQuestionOptions = {}): Promise<boolean> {
  const {
    file = telemetryFile(),
    env = process.env,
    isInteractive = Boolean(process.stdin.isTTY && process.stdout.isTTY),
    isCloudAgent = isCloudAgentHost(detectHost().kind),
    confirm = promptConfirm,
  } = options;
  if (!isInteractive || isCloudAgent || telemetryBlockedBy(env)) return true;
  const state = readTelemetryState(file);
  if (state.answer || !state.hasHadHealthyStack) return true;
  try {
    // A no is saved first, so an interrupted question is not asked again. If it cannot be saved, it is not asked at all.
    setTelemetryAnswer("no", file);
  } catch {
    return true;
  }
  let isYes: boolean;
  try {
    isYes = await confirm({ message: TELEMETRY_QUESTION, initial: false });
  } catch {
    return false;
  }
  try {
    if (isYes) setTelemetryAnswer("yes", file);
  } catch {
    // The saved no stands.
  }
  return true;
}
