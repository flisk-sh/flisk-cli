// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { execFileSync } from "node:child_process";
import { toComposeProjectName } from "./compose-project-name.js";

type CommandRunner = (command: string, args: string[]) => string;

const run: CommandRunner = (command, args) =>
  execFileSync(command, args, { encoding: "utf-8", stdio: "pipe", windowsHide: true });

/** Network names the engine creates per project (see engine/.../docker/constants.star and init-networks). */
const PROJECT_NETWORK_SUFFIXES = [
  "traefik-public",
  "traefik-private",
  "backend",
  "database",
  "infisical-network",
  "verdaccio-network",
  "proxy",
];

/** The engine prefixes networks with the project name, hyphens turned into underscores. */
export function projectNetworkNames(projectName: string): string[] {
  const prefix = toComposeProjectName(projectName);
  return PROJECT_NETWORK_SUFFIXES.map((suffix) => `${prefix}_${suffix}`);
}

/**
 * Prefixes of Flisk projects among `networkNames`, from the networks the engine creates. Generic suffixes such as
 * `backend` also occur in non-Flisk compose projects, so a prefix counts only if it has a Traefik network, which
 * only Flisk creates.
 */
export function fliskNetworkPrefixes(networkNames: string[]): Set<string> {
  const prefixes = new Set<string>();
  for (const name of networkNames) {
    for (const marker of ["traefik-public", "traefik-private"]) {
      if (name.endsWith(`_${marker}`)) prefixes.add(name.slice(0, -(marker.length + 1)));
    }
  }
  return prefixes;
}

/** The Flisk project prefix a network belongs to (`umami` for `umami_backend`), or null. */
export function fliskNetworkOwner(name: string, prefixes: Set<string>): string | null {
  for (const suffix of PROJECT_NETWORK_SUFFIXES) {
    if (name.endsWith(`_${suffix}`)) {
      const prefix = name.slice(0, -(suffix.length + 1));
      if (prefixes.has(prefix)) return prefix;
    }
  }
  return null;
}

export interface PruneNetworksResult {
  removed: string[];
  /** Networks that exist but Docker refused to remove, usually because a container is still attached. */
  kept: { name: string; reason: string }[];
}

export function parseNetworkNames(output: string): string[] {
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/** The names from `docker network ls`, for callers that already listed networks before pruning (#4173). */
export function listProjectNetworks(commandRunner: CommandRunner = run): string[] {
  return parseNetworkNames(commandRunner("docker", ["network", "ls", "--format", "{{.Name}}"]));
}

/**
 * Remove this project's own networks. Only the exact names the engine creates are touched, and `docker network rm`
 * itself refuses a network that still has containers attached, so another project's networks and in-use networks
 * are never removed. `existingNetworks` reuses a list read earlier on the idle path, avoiding a second network ls.
 *
 * All of this project's existing networks are removed in a single `docker network rm` call (#872): `ls` + `rm`
 * is two docker spawns regardless of how many networks exist. A network Docker refuses to remove is reported in
 * `kept` with the first error line that names it.
 */
export function pruneProjectNetworks(
  projectName: string,
  commandRunner: CommandRunner = run,
  existingNetworks?: readonly string[],
): PruneNetworksResult {
  const existing = new Set(existingNetworks ?? listProjectNetworks(commandRunner));
  const names = projectNetworkNames(projectName).filter((name) => existing.has(name));
  const result: PruneNetworksResult = { removed: [], kept: [] };
  if (names.length === 0) return result;
  try {
    commandRunner("docker", ["network", "rm", ...names]);
    result.removed.push(...names);
    return result;
  } catch (err) {
    const stderr = String((err as { stderr?: Buffer | string }).stderr ?? err).trim();
    // `docker network rm <names...>` removes the networks it can and reports each refusal on its own line,
    // naming the refused network in quotes. Anything not refused was removed.
    const refused = new Set<string>();
    for (const line of stderr.split(/\r?\n/)) {
      const match = /"([^"]+)"/.exec(line);
      if (match && names.includes(match[1] ?? "")) refused.add(match[1] as string);
    }
    const reason = stderr.split(/\r?\n/)[0] ?? "";
    if (refused.size === 0) {
      // Could not tell which networks Docker refused (for example the daemon is unreachable).
      // Report all as kept so nothing is falsely reported as removed.
      for (const name of names) result.kept.push({ name, reason });
      return result;
    }
    for (const name of names) {
      if (refused.has(name)) result.kept.push({ name, reason });
      else result.removed.push(name);
    }
    return result;
  }
}

export interface PruneNetworksPlan {
  /** Networks `--prune-networks` would remove: they exist and no container outside the stopped stacks is attached. */
  remove: string[];
  /** Networks it would leave in place, with the reason (another container is attached, or Docker could not list them). */
  keep: { name: string; reason: string }[];
}

/**
 * What {@link pruneProjectNetworks} would do, without removing anything: the same exact project network names, each
 * checked with one `docker ps` for running attached containers (the reason `docker network rm` refuses one).
 * `down` stops before it prunes, so containers of the compose projects in `stoppedByDown` (this project's stacks,
 * from {@link projectComposeProjects}) do not count: they will be gone by the time the network is removed.
 *
 * #872: lists every container's networks in a single `docker ps` call instead of one per network, so plan mode
 * spawns `ls` + `ps` regardless of how many networks exist.
 */
export function planProjectNetworkPrune(
  projectName: string,
  commandRunner: CommandRunner = run,
  stoppedByDown: readonly string[] = [],
): PruneNetworksPlan {
  const existing = new Set(listProjectNetworks(commandRunner));
  const stopped = new Set(stoppedByDown);
  const plan: PruneNetworksPlan = { remove: [], keep: [] };
  const names = projectNetworkNames(projectName).filter((name) => existing.has(name));
  if (names.length === 0) return plan;

  // One `docker ps` call listing every container's networks and compose project (#872): `ls` + `ps`
  // is two spawns regardless of how many networks exist.
  let lines: string[];
  try {
    lines = commandRunner("docker", [
      "ps",
      "--format",
      `{{.Networks}}\t{{.Label "com.docker.compose.project"}}`,
    ])
      .split(/\r?\n/)
      .filter(Boolean);
  } catch (err) {
    const stderr = String((err as { stderr?: Buffer | string }).stderr ?? err).trim();
    const reason = stderr.split(/\r?\n/)[0] ?? "";
    for (const name of names) plan.keep.push({ name, reason });
    return plan;
  }

  // How many non-stopped containers are attached to each of this project's networks.
  const attached = new Map<string, number>();
  for (const line of lines) {
    const [networksRaw, projectRaw] = line.split("\t");
    const project = projectRaw ?? "";
    if (stopped.has(project)) continue;
    const networks = (networksRaw ?? "").split(",").map((n) => n.trim()).filter(Boolean);
    for (const name of names) {
      if (networks.includes(name)) attached.set(name, (attached.get(name) ?? 0) + 1);
    }
  }

  for (const name of names) {
    const count = attached.get(name) ?? 0;
    if (count > 0) {
      plan.keep.push({
        name,
        reason: `${count} container${count === 1 ? " is" : "s are"} attached`,
      });
    } else {
      plan.remove.push(name);
    }
  }
  return plan;
}
