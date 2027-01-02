import type { DiscoveredResource } from "../types/index.js";
/**
 * The `.venv` of a local Python service: `flisk doctor` and the next steps say how to create it, and a local process
 * runs with its programs first on PATH (#1537).
 */
/**
 * The command that creates the service's `.venv` and installs into it, run in the service folder. Windows gets the `py`
 * launcher, because `python` there is often the Microsoft Store alias.
 */
export declare function venvInstallCommand(platform?: NodeJS.Platform, cwd?: string): string;
/** A service that names Python, or names no language and holds only Python's manifest files. */
export declare function isPythonService(resource: DiscoveredResource, exists?: (path: string) => boolean): boolean;
/**
 * Where a Python service's programs are installed: its own `.venv`, or one at the project root, the same two places
 * doctor accepts. Undefined when there is none, and for a service in another language, even one that holds a `.venv`.
 */
export declare function venvBinDir(resource: DiscoveredResource, projectRoot: string, platform?: NodeJS.Platform, exists?: (path: string) => boolean): string | undefined;
/** `env` with `venvBin` first on its PATH. Windows spells the variable `Path` too, and ignores the case. */
export declare function withVenvPath(env: NodeJS.ProcessEnv, venvBin: string | undefined, platform?: NodeJS.Platform): NodeJS.ProcessEnv;
