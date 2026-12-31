// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import { LOCAL_FRONTEND_CORS_REASON } from "../../utils/generated-cors.js";
import { bindToLocalhost } from "../../utils/resource-local.js";
import { BLOOD_DEV_COMMAND, bloodBackendProvider } from "../blood.js";
import { getBackendLanguage } from "../registry.js";

const files = () =>
  Object.fromEntries(
    (bloodBackendProvider.createFiles?.("orders-api") ?? []).map((f) => [f.filename, f.content]),
  );

describe("the Blood backend provider", () => {
  it("is found by its id in any case", () => {
    expect(getBackendLanguage(" Blood ")).toBe(bloodBackendProvider);
    expect(bloodBackendProvider.devCommand).toBe(BLOOD_DEV_COMMAND);
  });

  it("writes a package and one source file with its tests", () => {
    expect(Object.keys(files()).sort()).toEqual(["main.blood", "package.blood"]);
    expect(files()["package.blood"]).toContain('entry: "app.main"');
    expect(files()["package.blood"]).toContain('Dep { name: "http", source: .Blood');
  });

  it("serves the health route on every interface, under the resource's name", () => {
    const source = files()["main.blood"];
    expect(source).toContain('priv const SERVICE: str = "orders-api"');
    expect(source).toContain('b.add(http.Method.Get, "/health", ROUTE_HEALTH)?');
    expect(source).toContain('var_non_empty("PORT")');
    expect(source).toContain("addr: http.ANY_ADDR");
    expect(source).toContain(LOCAL_FRONTEND_CORS_REASON);
    expect(source).toContain('listening on 0.0.0.0:$port"');
    expect(source).not.toContain("undefined");
  });
});

describe("a local Blood scaffold", () => {
  it("listens on loopback only", () => {
    const tasks = (bloodBackendProvider.createFiles?.("api") ?? []).map((file) => ({
      type: "text" as const,
      ...file,
    }));
    bindToLocalhost(tasks);
    const source = String(tasks.find((task) => task.filename === "main.blood")?.content);
    expect(source).toContain("addr: http.LOOPBACK");
    expect(source).not.toContain("ANY_ADDR");
  });

  it("installs with one command, as `flisk create` runs it without a shell", () => {
    expect(bloodBackendProvider.installHint.split("#")[0].trim()).toBe("blood pkg lock");
  });
});
