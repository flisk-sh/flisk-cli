// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { FliskError } from "../utils/errors.js";
import { suggestClosest } from "../utils/suggestions.js";
import { bloodBackendProvider } from "./blood.js";
import { bunBackendProvider } from "./bun.js";
import { goBackendProvider } from "./go.js";
import { javaBackendProvider } from "./java.js";
import { nodeBackendProvider } from "./node.js";
import { pythonBackendProvider } from "./python.js";
import { rattleBackendProvider } from "./rattle.js";
import { rustBackendProvider } from "./rust.js";
import { springBootProvider } from "./spring-boot.js";
import type { BackendLanguageProvider } from "./types.js";

export const DEFAULT_BACKEND_LANGUAGE = "bun";

export const BACKEND_LANGUAGES: Record<string, BackendLanguageProvider> = {
  bun: bunBackendProvider,
  python: pythonBackendProvider,
  go: goBackendProvider,
  rust: rustBackendProvider,
  node: nodeBackendProvider,
  rattle: rattleBackendProvider,
  java: javaBackendProvider,
  blood: bloodBackendProvider,
};

/**
 * The frameworks a language offers beside its default one, by `--framework` id. Each is a whole scaffold whose `id` is the
 * language it belongs to, and `service.json` records it as `framework`. The default (Quarkus for Java) records none.
 */
export const LANGUAGE_FRAMEWORKS: Record<string, BackendLanguageProvider> = {
  "spring-boot": springBootProvider,
};

export interface LanguageFramework {
  id: string;
  provider: BackendLanguageProvider;
}

/** The extra framework an id names, or undefined for any other id. */
export function findLanguageFramework(frameworkId?: string): LanguageFramework | undefined {
  const id = frameworkId?.trim().toLowerCase();
  return id !== undefined && Object.hasOwn(LANGUAGE_FRAMEWORKS, id)
    ? { id, provider: LANGUAGE_FRAMEWORKS[id] }
    : undefined;
}

export function getBackendLanguage(languageId?: string): BackendLanguageProvider {
  const id = (languageId ?? DEFAULT_BACKEND_LANGUAGE).trim().toLowerCase();
  const provider = Object.hasOwn(BACKEND_LANGUAGES, id) ? BACKEND_LANGUAGES[id] : undefined;

  if (!provider) {
    const supportedIds = Object.keys(BACKEND_LANGUAGES).join(", ");
    const closest = suggestClosest(id, Object.keys(BACKEND_LANGUAGES));
    throw new FliskError(
      `Unknown backend language "${languageId}". Supported languages: ${supportedIds}.`,
      [
        ...(closest ? [`Did you mean "${closest}"?`] : []),
        `Use one of: ${supportedIds}`,
        `Omit --language to use ${DEFAULT_BACKEND_LANGUAGE}`,
      ],
    );
  }

  return provider;
}

/** Returns the provider for a backend, or undefined for other types. Rejects --language elsewhere. */
export function resolveBackendLanguage(
  resourceType: string,
  languageId?: string,
): BackendLanguageProvider | undefined {
  if (resourceType !== "backend") {
    if (languageId !== undefined) {
      const role =
        resourceType === "worker" || resourceType === "mcp" || resourceType === "agent"
          ? resourceType
          : undefined;
      const provider = role ? getBackendLanguage(languageId) : undefined;
      // The type's own files and command, under the language's id, ignore list and hints.
      if (role && provider?.[role]) return { ...provider, ...provider[role] };
      throw new FliskError(
        "--language can only be used with --type backend, or --type worker, mcp or agent with java.",
        ["Add --type backend, or drop --language for this resource type"],
      );
    }
    return undefined;
  }

  return getBackendLanguage(languageId);
}
