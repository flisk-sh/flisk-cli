// Temporary: `flisk up` with local processes, on whatever OS runs this. Prints PASS/FAIL per check; exits 1 on any FAIL.
import { spawn, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const win = process.platform === "win32";
const root = mkdtempSync(join(tmpdir(), "flisk n20 ")); // a space in the path, as in C:\Users\First Last
const app = join(root, "my app");
cpSync(process.argv[2], app, { recursive: true });
// The fixture is ES modules in .js files with no package.json: Node 22 detects that, Node 20.9 needs the type.
writeFileSync(join(app, "package.json"), '{"type":"module"}');
const failures = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const quote = (a) => (/[ "]/.test(a) ? `"${a}"` : a);
function flisk(args, cwd = app, timeout = 120000) {
  const t = Date.now();
  const r = spawnSync(`flisk ${args.map(quote).join(" ")}`, { cwd, shell: true, encoding: "utf8", timeout });
  console.log(`\n$ flisk ${args.join(" ")}  -> exit ${r.status} in ${Date.now() - t}ms\n${r.stdout}${r.stderr}`);
  return { code: r.status, out: r.stdout, all: r.stdout + r.stderr };
}
const check = (name, ok, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}: ${name} ${ok ? "" : extra}`);
  if (!ok) failures.push(name);
};
const get = async (url) => {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(3000) });
    return { status: r.status, body: await r.text() };
  } catch (e) {
    return { status: 0, body: String(e.cause ?? e) };
  }
};
const until = async (fn, ms = 60000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await sleep(500);
  }
  return false;
};
const up = async (port, path = "/health") => (await get(`http://localhost:${port}${path}`)).status === 200;
const closed = async (port) => (await get(`http://localhost:${port}/health`)).status === 0;

console.log(`${process.platform} ${process.arch} node ${process.version}`);
check("node is 20.9.0", process.version === "v20.9.0", process.version);
check("--version", flisk(["--version"]).code === 0);
const dry = flisk(["up", "--dry-run"]);
check("up --dry-run", dry.code === 0 && dry.all.includes("unopinionated-web"));

const fg = spawn("flisk up", { cwd: app, shell: true });
let fgOut = "";
let fgExit;
fg.stdout.on("data", (d) => (fgOut += d));
fg.stderr.on("data", (d) => (fgOut += d));
fg.on("exit", (c) => (fgExit = c));
check("flisk up: api and web answer", await until(async () => fgExit !== undefined || ((await up(4000)) && (await up(3000)))) && fgExit === undefined);
check("flisk up says it is up", await until(() => fgOut.includes("Flisk is up"), 20000));
console.log("web page:", (await get("http://localhost:3000/")).body.slice(0, 200));
const st = flisk(["status", "--json"]);
check("status --json", st.code === 0 && (() => { try { JSON.parse(st.out); return true; } catch { return false; } })());
check("logs", flisk(["logs", "--service", "unopinionated-api"]).all.includes("4000"));
check("restart", flisk(["restart", "unopinionated-api"]).code === 0);
check("api answers after restart", await until(() => up(4000), 30000));
check("flisk down", flisk(["down"]).code === 0);
check("ports are closed after down", await until(async () => (await closed(4000)) && (await closed(3000)), 10000));
check("the foreground flisk up ended", await until(() => fgExit !== undefined, 15000));
console.log(`--- foreground output (exit ${fgExit})\n${fgOut}`);

const w = flisk(["up", "--wait", "--json"]);
check("up --wait --json", w.code === 0 && (() => { try { return !!JSON.parse(w.out); } catch { return false; } })());
check("both answer after --wait", (await up(4000)) && (await up(3000)));
check("a second up --wait", flisk(["up", "--wait"]).code === 0);
check("down after --wait", flisk(["down"]).code === 0);
check("ports are closed again", await until(async () => (await closed(4000)) && (await closed(3000)), 10000));

const bad = join(app, "api", "service.json");
const good = readFileSync(bad, "utf8");
writeFileSync(bad, good.replace("node server.js", "node missing.js"));
const broken = flisk(["up", "--wait"]);
check("a service that crashes fails up and is named", broken.code === 1 && broken.all.includes("unopinionated-api"));
flisk(["down"]);

if (win) {
  const c = join(root, "container");
  mkdirSync(join(c, ".flisk"), { recursive: true });
  writeFileSync(join(c, ".flisk", "project.json"), "{}");
  const r = flisk(["up"], c);
  check("a container project is sent to WSL2", r.code !== 0 && /WSL2/.test(r.all));
}

const demo = join(root, "demo");
const d = flisk(["demo", "--no-docker", "--project", demo], root, 180000);
const url = d.all.match(/http:\/\/localhost:\d+/)?.[0];
check("demo without Docker", d.code === 0 && !!url && (await get(url)).status === 200);
check("demo again", flisk(["demo", "--no-docker", "--project", demo], root, 180000).code === 0);
check("demo down", flisk(["down"], demo).code === 0);
check("demo stopped", url ? await until(async () => (await get(url)).status === 0, 10000) : false);

console.log(failures.length ? `\nFAILED: ${failures.join("; ")}` : "\nALL PASS");
process.exit(failures.length ? 1 : 0);
