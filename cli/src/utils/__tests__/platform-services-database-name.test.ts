// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import type { DiscoveredResource } from "../../types/index.js";
import { explicitSharedPostgresUsers, statusSharedPostgresUsers } from "../platform-services.js";

const backend = (name: string, config: Record<string, unknown>) =>
  ({
    name,
    config: { appType: "backend", dependsOn: [], ...config },
  }) as unknown as DiscoveredResource;

describe("a written databaseName uses the shared PostgreSQL", () => {
  it("lists that backend and leaves a plain one out", () => {
    const resources = [backend("api", { databaseName: "analytics" }), backend("plain", {})];
    expect(statusSharedPostgresUsers(resources)).toEqual(["api"]);
    expect(explicitSharedPostgresUsers(resources)).toEqual(["api"]);
  });
});
