// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "./env-validator.js";

/**
 * `extraPorts[].publish` (#2947): the host side of a Compose port mapping, `"${WEB_HTTP_BIND:-127.0.0.1:80}"`, so a
 * `.env` setting that Compose projects already use keeps working. Mirrors _publish_default in
 * engine/.../compose/byo_ports.star. The string is written into the generated Compose file as it is, so only digits, `.`, `:`,
 * `${NAME:-default}`, `${NAME-default}`, bare `${NAME}`, and `${NAME:?message}` / `${NAME?message}` (printable ASCII without
 * quotes, `$`, backslashes or braces) are accepted.
 */
export interface PublishVariable {
  name: string;
  fallback: string;
  /** `${NAME-default}` / `${NAME?msg}`: only when NAME is unset; `:-` / `:?` also apply when NAME is empty. */
  unsetOnly: boolean;
  /** False for a bare `${NAME}` or required `${NAME:?msg}`: the host side comes from the .env only. */
  hasDefault: boolean;
}

export interface HostMapping {
  /** The host address, or null when the mapping names only a port (Docker then publishes on every interface). */
  address: string | null;
  port: number;
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const LITERAL = /^[0-9.:]*$/;
// Printable ASCII (0x20..0x7E) minus `"`, `$`, `\`, `{`, `}` — mirrors _REQUIRED_MSG_CHARS in byo_ports.star.
const REQUIRED_MSG = /^[\x20-\x21\x23\x25-\x5b\x5d-\x7a\x7c\x7e]*$/;
const BODY_PREFIX = /^([A-Za-z0-9_]*)(.*)$/s;

/** The variables a `publish` template names, or the reason it is refused. */
export function publishVariables(publish: string): PublishVariable[] | string {
  const [head = "", ...restParts] = publish.split("${");
  if (!LITERAL.test(head)) return "expected digits, '.', ':' and ${NAME:-default} only";
  const variables: PublishVariable[] = [];
  for (const part of restParts) {
    const close = part.indexOf("}");
    if (close < 0) return "has a ${ without a closing }";
    const body = part.slice(0, close);
    const tail = part.slice(close + 1);
    const match = BODY_PREFIX.exec(body);
    const name = match?.[1] ?? "";
    const rest = match?.[2] ?? "";
    if (!NAME.test(name)) return "variable names must be letters, digits or _";
    if (rest === "") {
      // A bare ${NAME} (any-sync: "127.0.0.1:${REDIS_PORT}"): the value comes from the .env.
      if (!LITERAL.test(tail)) {
        return "expected digits, '.', ':' and ${NAME:-default} only";
      }
      variables.push({ name, fallback: "", unsetOnly: true, hasDefault: false });
      continue;
    }
    if (rest.startsWith(":?") || rest.startsWith("?")) {
      const unsetOnly = !rest.startsWith(":?");
      const requiredMessage = rest.slice(unsetOnly ? 1 : 2);
      if (!REQUIRED_MSG.test(requiredMessage)) {
        return `error message for \${${name}} contains unsupported characters`;
      }
      if (!LITERAL.test(tail)) {
        return "expected digits, '.', ':' and ${NAME:-default} only";
      }
      variables.push({ name, fallback: "", unsetOnly, hasDefault: false });
      continue;
    }
    if (!rest.startsWith(":-") && !rest.startsWith("-")) {
      return "variable names must be letters, digits or _";
    }
    const unsetOnly = !rest.startsWith(":-");
    const fallback = rest.slice(unsetOnly ? 1 : 2);
    if (!LITERAL.test(fallback) || !fallback) {
      return `the default of \${${name}} must be a port or address:port`;
    }
    if (!LITERAL.test(tail)) {
      return "expected digits, '.', ':' and ${NAME:-default} only";
    }
    variables.push({ name, fallback, unsetOnly, hasDefault: true });
  }
  return variables;
}

/**
 * Substitutes each variable like Compose: `${VAR:-default}` with `lookup(name)` when it is non-empty, `${VAR-default}` when it
 * is set at all, and otherwise with the default. Unsatisfied required expressions (`:?` when unset or empty, `?` when unset)
 * stay unresolved so callers do not treat surrounding digits as a valid host port.
 */
export function substitutePublish(
  publish: string,
  lookup: (name: string) => string | undefined = () => undefined,
): string {
  return publish.replace(
    /\$\{([A-Za-z_][A-Za-z0-9_]*)(?:(:?[-?])([^}]*))?\}/g,
    (match, name: string, operator: string | undefined, fallback: string | undefined) => {
      const value = lookup(name);
      if (operator === undefined) return value ?? "";
      if (operator === "?") return value !== undefined ? value : match;
      if (operator === ":?") return value ? value : match;
      if (operator === "-") return value !== undefined ? value : (fallback ?? "");
      return value ? value : (fallback ?? "");
    },
  );
}

/** `80` or `127.0.0.1:8080` as a host mapping, or null when it is neither. */
export function parseHostMapping(value: string): HostMapping | null {
  const parts = value.split(":");
  if (parts.length > 2) return null;
  const portText = parts[parts.length - 1] ?? "";
  if (!/^[0-9]{1,5}$/.test(portText)) return null;
  const port = Number(portText);
  if (port < 1 || port > 65535) return null;
  if (parts.length === 1) return { address: null, port };
  const address = parts[0] ?? "";
  const octets = address.split(".");
  const valid =
    octets.length === 4 &&
    octets.every((octet) => /^[0-9]{1,3}$/.test(octet) && Number(octet) <= 255);
  return valid ? { address, port } : null;
}

/** Where Compose reads a variable from: the shell of `flisk up` first, then the project `.env`. */
export function projectEnvLookup(
  projectRoot: string | undefined,
): (name: string) => string | undefined {
  let file: Map<string, string> | undefined;
  return (name) => {
    const fromShell = process.env[name];
    if (fromShell) return fromShell;
    if (!projectRoot) return undefined;
    if (!file) {
      const path = join(projectRoot, ".env");
      try {
        file = existsSync(path) ? parseEnv(readFileSync(path, "utf-8")) : new Map();
      } catch {
        file = new Map();
      }
    }
    return file.get(name);
  };
}
