/** The `down` tool's arguments, bound to the `flisk down` spec. */
export declare const downArgs: import("../../spec-args.js").ArgSpec;
/** `flisk down [--dry-run] --json`. */
/** Stopping many containers, or a `--purge`, can take minutes; killing `flisk down` half-way leaves some running (#889). */
export declare const DOWN_TIMEOUT_MS = 600000;
export declare function buildDownArgs(args: Record<string, unknown>): string[];
