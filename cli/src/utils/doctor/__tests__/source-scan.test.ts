// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkHealthRoutes } from "../../doctor-runtime.js";
import { checkFrontendBackendUrls, checkMigrationsInApi } from "../../doctor-wiring.js";
import {
  createDoctorSourceScan,
  HEALTH_SOURCE_EXTENSIONS,
  SOURCE_EXTENSIONS,
} from "../source-scan.js";

let root: string;

function service(
  name: string,
  config: Record<string, unknown>,
  files: Record<string, string> = {},
): string {
  const dir = join(root, "services", "shop", name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "service.json"),
    JSON.stringify({ appName: name, stack: "shop", port: 4000, ...config }),
  );
  writeFileSync(join(dir, "package.json"), "{}");
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(join(dir, file, ".."), { recursive: true });
    writeFileSync(join(dir, file), content);
  }
  return dir;
}

/** A scan whose reads are counted per resolved path but otherwise read for real. */
function countingScan(): {
  scan: ReturnType<typeof createDoctorSourceScan>;
  readsOf: (path: string) => number;
} {
  const counts = new Map<string, number>();
  const scan = createDoctorSourceScan({
    readFile: (path) => {
      const key = resolve(path);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return readFileSync(path, "utf-8");
    },
  });
  return { scan, readsOf: (path) => counts.get(resolve(path)) ?? 0 };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "flisk-source-scan-"));
  mkdirSync(join(root, ".flisk"), { recursive: true });
  writeFileSync(
    join(root, ".flisk", "project.json"),
    JSON.stringify({ project: { name: "shop" } }),
  );
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("createDoctorSourceScan", () => {
  it("reads each file at most once per scan, including failures", () => {
    const dir = service("orders-api", { appType: "backend" }, { "src/index.ts": "export {};" });
    const file = join(dir, "src", "index.ts");
    const missing = join(dir, "src", "gone.ts");
    const { scan, readsOf } = countingScan();

    expect(scan.readText(file)).toBe("export {};");
    expect(scan.readText(file)).toBe("export {};");
    expect(scan.readText(missing)).toBeUndefined();
    expect(scan.readText(missing)).toBeUndefined();
    expect(readsOf(file)).toBe(1);
    expect(readsOf(missing)).toBe(1);
  });

  it("does not share reads across scans (no global persistent cache)", () => {
    const dir = service("orders-api", { appType: "backend" }, { "src/index.ts": "export {};" });
    const file = join(dir, "src", "index.ts");
    // Both scans delegate to one counting reader: a shared/global cache would
    // make the second scan free, a per-scan cache makes it read again.
    const counts = new Map<string, number>();
    const countingReadFile = (path: string): string => {
      const key = resolve(path);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return readFileSync(path, "utf-8");
    };
    const first = createDoctorSourceScan({ readFile: countingReadFile });
    const second = createDoctorSourceScan({ readFile: countingReadFile });

    expect(first.readText(file)).toBe("export {};");
    expect(second.readText(file)).toBe("export {};");
    expect(counts.get(resolve(file))).toBe(2);
    // A new scan also sees the current disk contents, while the old one keeps
    // its run snapshot.
    writeFileSync(file, "changed");
    expect(createDoctorSourceScan().readText(file)).toBe("changed");
    expect(first.readText(file)).toBe("export {};");
  });

  it("lists a directory once per scan and filters extensions per caller", () => {
    const dir = service(
      "orders-api",
      { appType: "backend" },
      { "src/index.ts": "export {};", "src/page.vue": "<template/>", "src/readme.md": "hi" },
    );
    const src = join(dir, "src");
    const scan = createDoctorSourceScan();

    expect(scan.listSourceFiles(src).sort()).toEqual([
      join(src, "index.ts"),
      join(src, "page.vue"),
    ]);
    expect(scan.listSourceFiles(src, HEALTH_SOURCE_EXTENSIONS)).toEqual([join(src, "index.ts")]);
    expect(scan.listSourceFiles(src, SOURCE_EXTENSIONS).length).toBe(2);

    // The listing is cached for this scan: a later file is invisible to it…
    writeFileSync(join(src, "late.ts"), "export {};");
    expect(scan.listSourceFiles(src).length).toBe(2);
    // …but a fresh scan (the next doctor run) sees it.
    expect(createDoctorSourceScan().listSourceFiles(src).length).toBe(3);
  });

  it("applies one skip policy: build outputs, coverage and hidden dirs are not walked", () => {
    const dir = service(
      "orders-api",
      { appType: "backend" },
      {
        "src/index.ts": "export {};",
        "src/build/compiled.ts": "export {};",
        "src/coverage/lcov.ts": "export {};",
        "src/.next/cache.ts": "export {};",
        "src/.hidden/secret.ts": "export {};",
        "src/node_modules/dep/index.ts": "export {};",
        "src/dist/out.ts": "export {};",
        "src/.autogenerated/env.ts": "export {};",
        "src/index.test.ts": "export {};",
      },
    );
    expect(createDoctorSourceScan().listSourceFiles(join(dir, "src"))).toEqual([
      join(dir, "src", "index.ts"),
    ]);
  });

  it("keeps per-caller test filtering: basename for health, relative segments for wiring", () => {
    const dir = service(
      "orders-api",
      { appType: "backend" },
      {
        "src/index.ts": "export {};",
        "src/index.test.ts": "export {};",
        "src/test/helper.ts": "export {};",
        "src/nested/test/deep.ts": "export {};",
        "src/tests/ignored.ts": "export {};",
      },
    );
    const src = join(dir, "src");
    const scan = createDoctorSourceScan();

    // Wiring (default): test/spec basenames and test/tests/__tests__ segments
    // relative to the scanned root are excluded.
    expect(scan.listSourceFiles(src)).toEqual([join(src, "index.ts")]);
    // Health legacy: only the basename matters, so files under a nested
    // `test/` directory still count (the `tests/` dir itself is never walked).
    expect(scan.listSourceFiles(src, undefined, { testFiles: "basename" }).sort()).toEqual([
      join(src, "index.ts"),
      join(src, "nested", "test", "deep.ts"),
      join(src, "test", "helper.ts"),
    ]);
  });

  it("does not exclude files because an ancestor project segment is named test", () => {
    const ancestorRoot = join(root, "test", "ancestor-project");
    const apiDir = join(ancestorRoot, "services", "shop", "orders-api");
    mkdirSync(join(apiDir, "src"), { recursive: true });
    mkdirSync(join(ancestorRoot, ".flisk"), { recursive: true });
    writeFileSync(
      join(ancestorRoot, ".flisk", "project.json"),
      JSON.stringify({ project: { name: "shop" } }),
    );
    writeFileSync(
      join(apiDir, "service.json"),
      JSON.stringify({ appName: "orders-api", stack: "shop", appType: "backend", port: 4000 }),
    );
    writeFileSync(join(apiDir, "package.json"), "{}");
    writeFileSync(
      join(apiDir, "src", "index.ts"),
      "app.get('/health', (c) => c.json({ status: 'ok' }));",
    );
    writeFileSync(
      join(apiDir, "src", "db.ts"),
      'execFileSync("bunx", ["prisma", "migrate", "deploy"]);',
    );

    const scan = createDoctorSourceScan();
    expect(scan.listSourceFiles(join(apiDir, "src")).sort()).toEqual([
      join(apiDir, "src", "db.ts"),
      join(apiDir, "src", "index.ts"),
    ]);
    expect(checkHealthRoutes(ancestorRoot, scan).didPass).toBe(true);
    expect(checkMigrationsInApi(ancestorRoot, scan).message.replace(/\\/g, "/")).toContain(
      "src/db.ts",
    );
  });

  it("surfaces unreadable files and directories only to strict callers", () => {
    const dir = service("orders-api", { appType: "backend" }, { "src/index.ts": "export {};" });
    const file = join(dir, "src", "index.ts");
    const missing = join(dir, "src", "gone.ts");
    const missingDir = join(dir, "src", "nope");
    const { scan, readsOf } = countingScan();

    // Legacy wiring behaviour: guarded reads/listings degrade to undefined/[].
    expect(scan.readText(missing)).toBeUndefined();
    expect(scan.listSourceFiles(missingDir)).toEqual([]);
    // Legacy health/URL behaviour: the same failures surface as errors, and a
    // failed read is never cached as empty content — a later strict read retries.
    expect(() => scan.readTextStrict(missing)).toThrow();
    expect(() => scan.listSourceFiles(missingDir, undefined, { throwOnListError: true })).toThrow();
    writeFileSync(missing, "export {};");
    expect(scan.readTextStrict(missing)).toBe("export {};");
    expect(readsOf(missing)).toBe(3);
    expect(scan.readText(file)).toBe("export {};");
  });
});

describe("doctor checks sharing one source scan (#879)", () => {
  it("reads each backend src file once across the health-route and migration checks", () => {
    const dir = service(
      "orders-api",
      { appType: "backend" },
      {
        "src/index.ts": "app.get('/health', (c) => c.json({ status: 'ok' }));",
        "src/db.ts": 'execFileSync("bunx", ["prisma", "migrate", "deploy"]);',
      },
    );
    const { scan, readsOf } = countingScan();

    const health = checkHealthRoutes(root, scan);
    const migrations = checkMigrationsInApi(root, scan);

    // Diagnostics unchanged…
    expect(health.didPass).toBe(true);
    expect(migrations.didPass).toBe(false);
    expect(migrations.message.replace(/\\/g, "/")).toContain("src/db.ts");
    // …and each src file was read once in total, not once per check.
    expect(readsOf(join(dir, "src", "index.ts"))).toBe(1);
    expect(readsOf(join(dir, "src", "db.ts"))).toBe(1);
  });

  it("keeps the migration check's broad extensions and the health check's narrow ones", () => {
    service(
      "orders-api",
      { appType: "backend" },
      {
        "src/index.ts": "app.get('/orders', h);",
        // A migration command in a .vue file is flagged (broad set)…
        "src/page.vue": "prisma migrate deploy",
        // …but a health route only in a .jsx file does not satisfy the health check (narrow set).
        "src/widget.jsx": "app.get('/health', h);",
      },
    );
    const scan = createDoctorSourceScan();
    expect(checkMigrationsInApi(root, scan).message.replace(/\\/g, "/")).toContain("src/page.vue");
    expect(checkHealthRoutes(root, scan).didPass).toBe(false);
  });

  it("keeps the frontend URL check's broad extensions through the shared scan", () => {
    service("orders-api", { appType: "backend", port: 4100 });
    service(
      "web",
      { appType: "frontend", port: 3300 },
      { "src/page.vue": "fetch('http://localhost:4100')" },
    );
    const result = checkFrontendBackendUrls(root, createDoctorSourceScan());
    expect(result.didPass).toBe(false);
    expect(result.message.replace(/\\/g, "/")).toContain(
      "src/page.vue:1 calls localhost:4100 (orders-api)",
    );
  });

  it("does not count a health route that only exists in a skipped build dir", () => {
    service(
      "orders-api",
      { appType: "backend" },
      {
        "src/index.ts": "app.get('/orders', h);",
        "src/build/compiled.ts": "app.get('/health', h);",
      },
    );
    expect(checkHealthRoutes(root, createDoctorSourceScan()).didPass).toBe(false);
  });

  it("stays correct when checks run concurrently (--all) on one scan", async () => {
    const dir = service(
      "orders-api",
      { appType: "backend" },
      {
        "src/index.ts": "app.get('/health', (c) => c.json({ status: 'ok' }));",
        "src/db.ts": 'execFileSync("bunx", ["prisma", "migrate", "deploy"]);',
      },
    );
    const { scan, readsOf } = countingScan();

    const [health, migrations] = await Promise.all([
      Promise.resolve().then(() => checkHealthRoutes(root, scan)),
      Promise.resolve().then(() => checkMigrationsInApi(root, scan)),
    ]);

    expect(health.didPass).toBe(true);
    expect(migrations.message.replace(/\\/g, "/")).toContain("src/db.ts");
    expect(readsOf(join(dir, "src", "index.ts"))).toBe(1);
    expect(readsOf(join(dir, "src", "db.ts"))).toBe(1);
  });

  it("counts a health route under a nested test/ directory (legacy health semantics)", () => {
    service(
      "orders-api",
      { appType: "backend" },
      {
        "src/index.ts": "app.get('/orders', h);",
        "src/test/health.ts": "app.get('/health', h);",
      },
    );
    expect(checkHealthRoutes(root, createDoctorSourceScan()).didPass).toBe(true);
  });

  it("does not count a health route that only exists in a .test. basename", () => {
    service(
      "orders-api",
      { appType: "backend" },
      {
        "src/index.ts": "app.get('/orders', h);",
        "src/index.test.ts": "app.get('/health', h);",
      },
    );
    expect(checkHealthRoutes(root, createDoctorSourceScan()).didPass).toBe(false);
  });

  it("excludes nested test/ directories from the migration and URL checks (legacy wiring semantics)", () => {
    service("orders-api", { appType: "backend", port: 4100 });
    service(
      "web",
      {
        appType: "frontend",
        port: 3300,
      },
      {
        "src/test/helper.ts": "fetch('http://localhost:4100')",
        "src/test/migrate.ts": "prisma migrate deploy",
      },
    );
    const scan = createDoctorSourceScan();
    expect(checkFrontendBackendUrls(root, scan).didPass).toBe(true);
    // The backend fixture has no src of its own; give the migration check a
    // backend src file under test/ and confirm it stays unflagged.
    service(
      "orders-api",
      { appType: "backend", port: 4100 },
      { "src/test/migrate.ts": "prisma migrate deploy" },
    );
    expect(checkMigrationsInApi(root, createDoctorSourceScan()).didPass).toBe(true);
  });

  it("preserves per-caller unreadable-file behaviour", () => {
    service(
      "orders-api",
      { appType: "backend", port: 4100 },
      {
        "src/index.ts": "app.get('/health', h);",
        "src/db.ts": "prisma migrate deploy",
      },
    );
    service(
      "web",
      { appType: "frontend", port: 3300 },
      { "src/page.ts": "fetch('http://localhost:4100')" },
    );
    const throwingScan = createDoctorSourceScan({
      readFile: () => {
        throw new Error("EACCES: simulated unreadable file");
      },
    });
    // Health and URL checks surfaced read errors before the shared scan.
    expect(() => checkHealthRoutes(root, throwingScan)).toThrow("EACCES");
    expect(() => checkFrontendBackendUrls(root, throwingScan)).toThrow("EACCES");
    // The migrations check always used the guarded read: unreadable looks absent.
    expect(checkMigrationsInApi(root, throwingScan).didPass).toBe(true);
  });
});
