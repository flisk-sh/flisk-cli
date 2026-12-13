import type { DiscoveredResource } from "../types/index.js";
export declare const DEFAULT_MODEL_PULL_RETRIES = 3;
export declare const DEFAULT_MODEL_PULL_DELAY_MS = 5000;
/** One deadline covers every attempt of every model, instead of one 10-minute timeout per attempt (#884). */
export declare const DEFAULT_MODEL_PULL_DEADLINE_MS = 600000;
/** Models pulled at the same time; the registry and Docker Model Runner handle a small pool well. */
export declare const DEFAULT_MODEL_PULL_CONCURRENCY = 2;
export interface ModelPullExecResult {
    status: number | null;
    stdout?: string;
    stderr?: string;
    error?: Error;
}
/** A pull runner. The default one is asynchronous, so a pending pull does not block the event loop. */
export type ModelPullExec = (command: string, args: string[]) => ModelPullExecResult | Promise<ModelPullExecResult>;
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
    onAttempt?: (info: {
        model: string;
        attempt: number;
        maxAttempts: number;
    }) => void;
    onRetry?: (info: {
        model: string;
        attempt: number;
        maxAttempts: number;
        delayMs: number;
        error: string;
    }) => void;
    onSuccess?: (info: {
        model: string;
        attempt: number;
    }) => void;
    onSkip?: (info: {
        model: string;
    }) => void;
}
export interface ModelPreflightOptions extends ModelPullOptions {
    /** Models already present locally are skipped. Defaults to `docker model list --json`. */
    listLocal?: ModelListLocal;
    /** How many missing models to pull at the same time. Defaults to DEFAULT_MODEL_PULL_CONCURRENCY. */
    concurrency?: number;
}
export type ModelPullResult = {
    ok: true;
    model: string;
    attempts: number;
} | {
    ok: false;
    model: string;
    attempts: number;
    error: string;
};
export type ModelPreflightResult = {
    ok: true;
    pulled: string[];
    skipped: string[];
} | {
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
export declare function resolveModelReference(rawModel: string, lookupEnv?: (name: string) => string | undefined): string;
/**
 * Collects and deduplicates required model names across the given services.
 * Deduplication preserves first-seen order and skips empty or non-string model entries.
 */
export declare function collectRequiredModels(resources: readonly DiscoveredResource[], lookupEnv?: (name: string) => string | undefined): string[];
/** `ai/smollm2` and `ai/smollm2:latest` name the same local model. */
export declare function normalizeModelName(raw: string): string;
/**
 * Reads the model names out of `docker model list --json`. The command prints an array of objects with
 * `model`, `name` or `id`; a wrapper object with `models` or `data` is also accepted. Unknown output yields [].
 */
export declare function parseModelListJson(raw: string): string[];
/**
 * Pulls a single model using Docker Model Runner with bounded retries.
 * Retries up to maxAttempts (default 3) with retryDelayMs (default 5000ms) between failures, and stops
 * when the one overall deadline (default 10 minutes) passes, so attempts cannot stack up.
 */
export declare function pullModelWithRetries(model: string, options?: ModelPullOptions): Promise<ModelPullResult>;
/**
 * Runs preflight pulls for the given models. Models Docker Model Runner already has are skipped, and the
 * missing ones are pulled through a small pool, so one slow pull no longer blocks the others.
 * The first exhausted model stops the run and is reported with the models pulled before it.
 */
export declare function runModelPreflight(models: readonly string[], options?: ModelPreflightOptions): Promise<ModelPreflightResult>;
