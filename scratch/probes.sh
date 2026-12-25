#!/bin/bash
set -u
H="--health-interval 1s --health-timeout 1s --health-retries 2"
L="--label com.docker.compose.service"
docker run -d $L=exec $H --health-cmd 'curl -f localhost' alpine:3 sleep 600
docker run -d $L=fails $H --health-cmd 'false' alpine:3 sleep 600
docker run -d $L=twice $H --health-cmd 'curl x' alpine:3 sleep 600
docker run -d $L=twice $H --health-cmd 'curl x' alpine:3 sleep 600
docker run -d $L=later $H --health-cmd '/tmp/check' --name later alpine:3 sleep 600
sleep 12
docker ps --format '{{.Label "com.docker.compose.service"}} {{.Status}}'
cat > /tmp/p.mjs <<'J'
import { execFileSync, execFile } from "node:child_process";
import { pathToFileURL } from "node:url";
const m = await import(pathToFileURL(process.env.GITHUB_WORKSPACE + "/cli/dist/utils/up-readiness.js"));
const names = ["exec", "fails", "twice", "later", "absent"];
const old = names.filter((n) => m.healthProbeCannotRun(n));
const check = m.createProbeCheck();
const eq = (l, a, b) => console.log(JSON.stringify(a) === JSON.stringify(b) ? "PASS" : "FAIL", l, JSON.stringify(a));
eq("one call agrees with one call per service", [...(await check(names))], old);
eq("the two whose command is missing", old, ["exec", "later"]);
execFileSync("docker", ["exec", "later", "sh", "-c", "printf '#!/bin/sh\\necho broken; exit 1\\n' > /tmp/check; chmod +x /tmp/check"]);
await new Promise((r) => setTimeout(r, 4000));
eq("a command that appears counts from then on", [...(await check(names))], ["exec"]);
J
node /tmp/p.mjs
