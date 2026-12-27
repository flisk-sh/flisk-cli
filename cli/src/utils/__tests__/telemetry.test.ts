// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  askTelemetryOnce,
  isoWeek,
  readTelemetryState,
  recordHealthyStack,
  setTelemetryAnswer,
  TELEMETRY_URL,
  telemetryBlockedBy,
} from "../telemetry.js";

const WEEK_52 = new Date("2026-12-23T12:00:00Z");
const WEEK_53 = new Date("2026-12-29T12:00:00Z");

let dir: string;
let file: string;
const send = vi.fn<typeof fetch>();

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "flisk-telemetry-"));
  file = join(dir, "flisk", "telemetry.json");
  send.mockReset().mockResolvedValue(new Response(null, { status: 204 }));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const healthy = (project: string, now = WEEK_52, env: NodeJS.ProcessEnv = {}) =>
  recordHealthyStack(project, { file, env, now, fetch: send });

describe("isoWeek", () => {
  it.each([
    ["2026-12-27T23:59:59Z", "2026-W52"],
    ["2026-12-28T00:00:00Z", "2026-W53"],
    ["2027-01-01T00:00:00Z", "2026-W53"],
    ["2027-01-04T00:00:00Z", "2027-W01"],
    ["2024-12-30T00:00:00Z", "2025-W01"],
  ])("%s is %s", (moment, week) => {
    expect(isoWeek(new Date(moment))).toBe(week);
  });
});

describe("telemetryBlockedBy", () => {
  it.each([
    [{ DO_NOT_TRACK: "1" }, "DO_NOT_TRACK"],
    [{ CI: "true" }, "CI"],
    [{ FLISK_OFFLINE: "1" }, "FLISK_OFFLINE"],
    [{ FLISK_TELEMETRY: "0" }, "FLISK_TELEMETRY"],
    [{ FLISK_TELEMETRY: "false" }, "FLISK_TELEMETRY"],
    [{ FLISK_TELEMETRY: "off" }, "FLISK_TELEMETRY"],
    [{ FLISK_TELEMETRY: "no" }, "FLISK_TELEMETRY"],
    [{ FLISK_TELEMETRY: "" }, "FLISK_TELEMETRY"],
    [{ FLISK_TELEMETRY: "on" }, null],
    [{ FLISK_TELEMETRY: "1", CI: "false", DO_NOT_TRACK: "0" }, null],
    [{}, null],
  ])("%j gives %s", (env, expected) => {
    expect(telemetryBlockedBy(env)).toBe(expected);
  });
});

describe("recordHealthyStack", () => {
  it("lists and sends nothing before an answer, and only remembers that Flisk worked", async () => {
    await healthy("/a");
    await healthy("/b", WEEK_53);
    expect(readTelemetryState(file)).toEqual({ hasHadHealthyStack: true });
    expect(send).not.toHaveBeenCalled();
  });

  it("lists and sends nothing after a no", async () => {
    setTelemetryAnswer("no", file);
    await healthy("/a");
    await healthy("/a", WEEK_53);
    expect(readTelemetryState(file)).toEqual({ answer: "no" });
    expect(send).not.toHaveBeenCalled();
  });

  it("sends last week's count once, with nothing but the week and the number", async () => {
    setTelemetryAnswer("yes", file);
    await healthy("/a");
    await healthy("/a");
    await healthy("/b");
    expect(send).not.toHaveBeenCalled();

    await healthy("/a", WEEK_53);
    await healthy("/c", WEEK_53);
    expect(send).toHaveBeenCalledTimes(1);
    const [url, init] = send.mock.calls[0] ?? [];
    expect(url).toBe(TELEMETRY_URL);
    expect(init?.body).toBe('{"week":"2026-W52","healthyStacks":2}');
    expect(init?.headers).toEqual({ "content-type": "application/json" });
    expect(readTelemetryState(file)).toEqual({
      answer: "yes",
      week: "2026-W53",
      projects: ["/a", "/c"],
    });
  });

  it("does not fail or try again when the request fails", async () => {
    setTelemetryAnswer("yes", file);
    await healthy("/a");
    send.mockRejectedValue(new Error("offline"));
    await expect(healthy("/a", WEEK_53)).resolves.toBeUndefined();
    await healthy("/b", WEEK_53);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("writes nothing when the environment keeps telemetry off", async () => {
    await healthy("/a", WEEK_52, { DO_NOT_TRACK: "1" });
    expect(existsSync(file)).toBe(false);
  });

  it("reads a damaged file as no answer", async () => {
    setTelemetryAnswer("yes", file);
    writeFileSync(file, '{"answer":"yes"');
    await healthy("/a", WEEK_53);
    expect(readTelemetryState(file)).toEqual({ hasHadHealthyStack: true });
    expect(send).not.toHaveBeenCalled();
  });
});

describe("setTelemetryAnswer", () => {
  it("deletes this week's list on a no", async () => {
    setTelemetryAnswer("yes", file);
    await healthy("/secret-client");
    setTelemetryAnswer("no", file);
    expect(readFileSync(file, "utf-8")).not.toContain("secret-client");
  });
});

describe("askTelemetryOnce", () => {
  const confirm = vi.fn<(options: { message: string; initial?: boolean }) => Promise<boolean>>();
  const ask = (options: Parameters<typeof askTelemetryOnce>[0] = {}) =>
    askTelemetryOnce({
      file,
      env: {},
      isInteractive: true,
      isCloudAgent: false,
      confirm,
      ...options,
    });

  beforeEach(() => {
    confirm.mockReset().mockResolvedValue(true);
  });

  it("does not ask before the first healthy stack", async () => {
    expect(await ask()).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("asks once after it, with no as the default, and keeps the yes", async () => {
    await healthy("/a");
    await ask();
    await ask();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0]?.[0].initial).toBe(false);
    expect(readTelemetryState(file).answer).toBe("yes");
  });

  it("keeps a no", async () => {
    await healthy("/a");
    confirm.mockResolvedValue(false);
    expect(await ask()).toBe(true);
    expect(readTelemetryState(file).answer).toBe("no");
  });

  it("takes an interrupted question as a no and tells the command to stop", async () => {
    await healthy("/a");
    confirm.mockRejectedValue(new Error("closed"));
    expect(await ask()).toBe(false);
    expect(await ask()).toBe(true);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(readTelemetryState(file).answer).toBe("no");
  });

  it.each([
    ["no terminal", { isInteractive: false }],
    ["a cloud coding agent", { isCloudAgent: true }],
    ["CI", { env: { CI: "true" } }],
  ])("does not ask with %s, and leaves the question open", async (_name, options) => {
    await healthy("/a");
    expect(await ask(options)).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    expect(readTelemetryState(file).answer).toBeUndefined();
  });
});
