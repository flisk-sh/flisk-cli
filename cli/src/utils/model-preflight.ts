// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { DiscoveredResource } from "../types/index.js";

const execFileAsync = promisify(execFile);

export const DEFAULT_MODEL_PULL_RETRIES = 3;
export const DEFAULT_MODEL_PULL_DELAY_MS = 5000;
/** One deadline covers every attempt of every model, instead of one 10-minute timeout per attempt (#884). */
export const DEFAULT_MODEL_PULL_DEADLINE_MS = 600_000;
/** Models pulled at the same time; the registry and Docker Model Runner handle a small pool well. */
export const DEFAULT_MODEL_PULL_CONCURRENCY = 2;
const MODEL_LIST_TIMEOUT_MS = 15_000;
const MODEL_PULL_MAX_BUFFER = 10 * 1024 * 1024;

export interface ModelPullExecResult {
  status: number | null;
  stdout?: string;
  stderr?: string;
  error?: Error;
}

/** A pull runner. The default one is asynchronous, so a pending pull does not block the event loop. */
export type ModelPullExec = (
  command: string,
  args: string[],
) => ModelPullExecResult | Promise<ModelPullExecResult>;
export type ModelPullSleep = (ms: number) => Promise<void>;
/** Lists the models Docker Model Runner already has, or returns null when the list cannot be read. */
export type ModelListLocal = () => Promise<string[] | null>;

export interface ModelPullOptions {
  maxAttempts?: number;
  retryDelayMs?: number;
  /** Total time allowed for all attempts of one model. Defaults to DEFAULT_MODEL_PULL_DEADLINE_MS. */
  deadlineMs?: number;
  /** Absolute deadline in epoch milliseconds; overrides deadlineMs when set. */
  deadlineAt?: number;
  now?: () => number;
  exec?: ModelPullExec;
  sleep?: ModelPullSleep;
  lookupEnv?: (name: string) => string | undefined;
  onAttempt?: (info: { model: string; attempt: number; maxAttempts: number }) => void;
  onRetry?: (info: {
    model: string;
    attempt: number;
    maxAttempts: number;
    delayMs: number;
    error: string;
  }) => void;
  onSuccess?: (info: { model: string; attempt: number }) => void;
  onSkip?: (info: { model: string }) => void;
}

export interface ModelPreflightOptions extends ModelPullOptions {
  /** Models already present locally are skipped. Defaults to `docker model list --json`. */
  listLocal?: ModelListLocal;
  /** How many missing models to pull at the same time. Defaults to DEFAULT_MODEL_PULL_CONCURRENCY. */
  concurrency?: number;
}

export type ModelPullResult =
  | { ok: true; model: string; attempts: number }
  | { ok: false; model: string; attempts: number; error: string };

export type ModelPreflightResult =
  | { ok: true; pulled: string[]; skipped: string[] }
  | {
      ok: false;
      failedModel: string;
      attempts: number;
      error: string;
      pulled: string[];
      skipped: string[];
    };

/**
 * Resolves a model reference from service.json, evaluating Compose variable expansions
 * such as `${NAME}`, `${NAME:-default}`, or `${NAME-default}` against the environment lookup.
 */
export function resolveModelReference(
  rawModel: string,
  lookupEnv: (name: string) => string | undefined = (name) => process.env[name],
): string {
  const trimmed = rawModel.trim();
  if (!trimmed.startsWith("${") || !trimmed.endsWith("}")) {
    return trimmed;
  }
  const inner = trimmed.slice(2, -1);
  const colonDash = inner.indexOf(":-");
  if (colonDash !== -1) {
    const varName = inner.slice(0, colonDash);
    const fallback = inner.slice(colonDash + 2);
    const val = lookupEnv(varName);
    return val !== undefined && val.trim() !== "" ? val.trim() : fallback.trim();
  }
  const dash = inner.indexOf("-");
  if (dash !== -1) {
    const varName = inner.slice(0, dash);
    const fallback = inner.slice(dash + 1);
    const val = lookupEnv(varName);
    return val !== undefined ? val.trim() : fallback.trim();
  }
  const val = lookupEnv(inner);
  return val ? val.trim() : "";
}

/**
 * Collects and deduplicates required model names across the given services.
 * Deduplication preserves first-seen order and skips empty or non-string model entries.
 */
export function collectRequiredModels(
  resources: readonly DiscoveredResource[],
  lookupEnv: (name: string) => string | undefined = (name) => process.env[name],
): string[] {
  const models = new Set<string>();
  for (const resource of resources) {
    const serviceModels = (
      resource.config as { models?: Array<{ name?: string; model?: string }> } | undefined
    )?.models;
    if (!Array.isArray(serviceModels)) continue;
    for (const entry of serviceModels) {
      if (!entry || typeof entry.model !== "string") continue;
      const resolved = resolveModelReference(entry.model, lookupEnv);
      if (resolved) {
        models.add(resolved);
      }
    }
  }
  return [...models];
}

/** `ai/smollm2` and `ai/smollm2:latest` name the same local model. */
export function normalizeModelName(raw: string): string {
  const trimmed = raw.trim();
  return trimmed.endsWith(":latest") ? trimmed.slice(0, -":latest".length) : trimmed;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Reads the model names out of `docker model list --json`. The command prints an array of objects with
 * `model`, `name` or `id`; a wrapper object with `models` or `data` is also accepted. Unknown output yields [].
 */
export function parseModelListJson(raw: string): string[] {
  const text = raw.trim();
  if (!text) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  const entries = Array.isArray(parsed)
    ? parsed
    : isRecord(parsed) && Array.isArray(parsed.models)
      ? parsed.models
      : isRecord(parsed) && Array.isArray(parsed.data)
        ? parsed.data
        : [];
  const names = new Set<string>();
  for (const entry of entries) {
    if (typeof entry === "string") {
      if (entry.trim()) names.add(entry.trim());
      continue;
    }
    if (!isRecord(entry)) continue;
    for (const key of ["model", "name", "id", "ID"]) {
      const value = entry[key];
      if (typeof value === "string" && value.trim()) names.add(value.trim());
    }
  }
  return [...names];
}

async function defaultListLocalModels(): Promise<string[] | null> {
  try {
    const { stdout } = await execFileAsync("docker", ["model", "list", "--json"], {
      encoding: "utf-8",
      timeout: MODEL_LIST_TIMEOUT_MS,
      windowsHide: true,
    });
    return parseModelListJson(stdout ?? "");
  } catch {
    // No Docker Model Runner, or a version without --json: pull as before rather than skip a needed model.
    return null;
  }
}

async function defaultExec(command: string, args: string[]): Promise<ModelPullExecResult> {
  try {
    const res = await execFileAsync(command, args, {
      encoding: "utf-8",
      timeout: DEFAULT_MODEL_PULL_DEADLINE_MS,
      windowsHide: true,
      maxBuffer: MODEL_PULL_MAX_BUFFER,
    });
    return { status: 0, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
  } catch (err) {
    const failure = err as {
      code?: number | string;
      stdout?: string;
      stderr?: string;
    } & Error;
    return {
      status: typeof failure.code === "number" ? failure.code : null,
      stdout: failure.stdout ?? "",
      stderr: failure.stderr ?? "",
      error: failure.code === undefined ? failure : undefined,
    };
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Pulls a single model using Docker Model Runner with bounded retries.
 * Retries up to maxAttempts (default 3) with retryDelayMs (default 5000ms) between failures, and stops
 * when the one overall deadline (default 10 minutes) passes, so attempts cannot stack up.
 */
export async function pullModelWithRetries(
  model: string,
  options: ModelPullOptions = {},
): Promise<ModelPullResult> {
  const maxAttempts = options.maxAttempts ?? DEFAULT_MODEL_PULL_RETRIES;
  const retryDelayMs = options.retryDelayMs ?? DEFAULT_MODEL_PULL_DELAY_MS;
  const exec = options.exec ?? defaultExec;
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;
  const deadlineAt =
    options.deadlineAt ??
    (options.deadlineMs === undefined ? undefined : now() + options.deadlineMs);

  let lastError = "";
  let attempts = 0;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const remainingMs = deadlineAt === undefined ? Number.POSITIVE_INFINITY : deadlineAt - now();
    if (remainingMs <= 0) {
      lastError = lastError || "Model pull did not finish before its deadline";
      break;
    }
    attempts = attempt;
    options.onAttempt?.({ model, attempt, maxAttempts });
    try {
      const res = await exec("docker", ["model", "pull", model]);
      if (res.status === 0 && !res.error) {
        options.onSuccess?.({ model, attempt });
        return { ok: true, model, attempts: attempt };
      }
      const rawError = (res.stderr || res.stdout || res.error?.message || "").trim();
      lastError = rawError || `docker model pull exited with code ${res.status ?? "unknown"}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }

    if (attempt < maxAttempts) {
      if (deadlineAt !== undefined && now() + retryDelayMs >= deadlineAt) {
        break;
      }
      options.onRetry?.({
        model,
        attempt,
        maxAttempts,
        delayMs: retryDelayMs,
        error: lastError,
      });
      await sleep(retryDelayMs);
    }
  }

  return {
    ok: false,
    model,
    attempts: Math.max(attempts, 1),
    error: lastError || "Model pull did not finish before its deadline",
  };
}

/**
 * Runs preflight pulls for the given models. Models Docker Model Runner already has are skipped, and the
 * missing ones are pulled through a small pool, so one slow pull no longer blocks the others.
 * The first exhausted model stops the run and is reported with the models pulled before it.
 */
export async function runModelPreflight(
  models: readonly string[],
  options: ModelPreflightOptions = {},
): Promise<ModelPreflightResult> {
  const required = [
    ...new Set(models.filter((model) => typeof model === "string" && model.trim())),
  ];
  if (required.length === 0) {
    return { ok: true, pulled: [], skipped: [] };
  }

  const listLocal = options.listLocal ?? defaultListLocalModels;
  const localNames = await listLocal();
  const present = new Set((localNames ?? []).map(normalizeModelName));

  const skipped: string[] = [];
  const missing: string[] = [];
  for (const model of required) {
    if (present.has(normalizeModelName(model))) skipped.push(model);
    else missing.push(model);
  }
  for (const model of skipped) options.onSkip?.({ model });
  if (missing.length === 0) {
    return { ok: true, pulled: [], skipped };
  }

  const now = options.now ?? Date.now;
  const deadlineAt =
    options.deadlineAt ?? now() + (options.deadlineMs ?? DEFAULT_MODEL_PULL_DEADLINE_MS);
  const limit = Math.max(
    1,
    Math.min(options.concurrency ?? DEFAULT_MODEL_PULL_CONCURRENCY, missing.length),
  );

  const pulled: string[] = [];
  const queue = [...missing];
  const failures: Array<{ failedModel: string; attempts: number; error: string }> = [];

  const worker = async (): Promise<void> => {
    for (;;) {
      if (failures.length > 0) return;
      const model = queue.shift();
      if (model === undefined) return;
      const res = await pullModelWithRetries(model, { ...options, deadlineAt });
      if (res.ok) {
        pulled.push(model);
        continue;
      }
      failures.push({ failedModel: res.model, attempts: res.attempts, error: res.error });
      return;
    }
  };

  await Promise.all(Array.from({ length: limit }, () => worker()));

  const failure = failures[0];
  if (failure) {
    return {
      ok: false,
      failedModel: failure.failedModel,
      attempts: failure.attempts,
      error: failure.error,
      pulled,
      skipped,
    };
  }
  return { ok: true, pulled, skipped };
}
