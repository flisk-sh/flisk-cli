// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
// #342: `flisk status` must not say PostgreSQL is used by a resource that declares no database.
import { describe, expect, it } from "vitest";
import { createTempProject, runFlisk } from "../../test-support/index.js";

function project(appType: string, extra: Record<string, unknown> = {}): string {
  return createTempProject({
    projectJson: {},
    resources: {
      "main/bot": {
        appType,
        stack: "main",
        schemaVersion: 1,
        port: 4000,
        dependsOn: [],
        ...extra,
      },
    },
  });
}

describe.each(["agent", "backend", "worker"] as const)(
  "flisk status PostgreSQL users for a %s with dependsOn [] (#342)",
  (appType) => {
    it("reports PostgreSQL on by default with no users", () => {
      const cwd = project(appType, appType === "agent" ? { agent: { durability: "files" } } : {});
      const json = runFlisk(["status", "--json"], { cwd, timeout: 60_000 });
      const envelope = JSON.parse(json.stdout) as {
        data: {
          platformServices: Array<{
            capability: string;
            users: string[];
            reason: string;
            isEnabled: boolean;
          }>;
        };
      };
      const database = envelope.data.platformServices.find(
        (service) => service.capability === "database",
      );
      expect(database).toMatchObject({
        isEnabled: true,
        users: [],
        reason: "on: default (no resource depends on it)",
      });

      const text = runFlisk(["status"], { cwd, timeout: 60_000 });
      expect(text.stdout).toContain("PostgreSQL: on: default (no resource depends on it)");
      expect(text.stdout).not.toContain("PostgreSQL: on: used by 1 resource");
    });
  },
);

it.each([
  ["depends on postgres", { dependsOn: ["postgres"] }],
  ["names its own database", { databaseName: "analytics" }],
])("still lists a resource that %s as a PostgreSQL user", (_case, extra) => {
  const cwd = project("backend", extra);
  const json = runFlisk(["status", "--json"], { cwd, timeout: 60_000 });
  const envelope = JSON.parse(json.stdout) as {
    data: { platformServices: Array<{ capability: string; users: string[]; reason: string }> };
  };
  const database = envelope.data.platformServices.find(
    (service) => service.capability === "database",
  );
  expect(database).toMatchObject({
    users: ["bot"],
    reason: "on: used by 1 resource",
  });
});

it("lists a stack resource that depends on a database in another stack (#342)", () => {
  const cwd = createTempProject({
    projectJson: {},
    stacks: {
      main: {
        api: { appType: "backend", stack: "main", schemaVersion: 1, port: 3001, dependsOn: ["db"] },
      },
      storage: {
        db: {
          appType: "database",
          stack: "storage",
          schemaVersion: 1,
          framework: "postgres",
          port: 5432,
        },
      },
    },
  });
  const json = runFlisk(["status", "--stack", "main", "--json"], { cwd, timeout: 60_000 });
  const envelope = JSON.parse(json.stdout) as {
    data: { platformServices: Array<{ capability: string; users: string[]; reason: string }> };
  };
  const database = envelope.data.platformServices.find(
    (service) => service.capability === "database",
  );
  expect(database).toMatchObject({
    users: ["api"],
    reason: "on: used by 1 resource",
  });
});
