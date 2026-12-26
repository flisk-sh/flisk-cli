import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { PIN_FILE } from "./pin-toolchain.mjs";
import { toolchainKey } from "./toolchain-key.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const workflow = readFileSync(
	join(root, ".github/workflows/rattle-toolchain.yml"),
	"utf8",
);
const commit = readFileSync(
	join(root, "scripts/rattle/rattle-commit"),
	"utf8",
).trim();
const { tag } = toolchainKey(commit);

/** The text of one job, up to the next one. */
function job(name) {
	const lines = workflow.split("\n");
	const start = lines.indexOf(`  ${name}:`);
	assert.ok(start > 0, `no job ${name}`);
	const length = lines
		.slice(start + 1)
		.findIndex((line) => /^ {2}[a-z]/.test(line));
	return lines
		.slice(start, length < 0 ? undefined : start + 1 + length)
		.join("\n");
}

/** Runs the "Pick what to build" step with a fake gh and returns its outputs. */
function pick({ released, pinned }) {
	const script = job("resolve")
		.split("        run: |\n")[1]
		.replace(/^ {10}/gm, "");
	const dir = mkdtempSync(join(tmpdir(), "rattle-pick-"));
	const gh = `#!/bin/sh\ncase "$*" in\n"release view"*) exit ${released ? 0 : 1};;\n*artifacts*) ;;\n*commits*) echo ${commit};;\nesac\n`;
	writeFileSync(join(dir, "gh"), gh);
	chmodSync(join(dir, "gh"), 0o755);
	const pin = join(dir, "pin.star");
	writeFileSync(
		pin,
		pinned
			? `"url": "https://github.com/x/y/releases/download/${tag}/a.tar.gz"`
			: `"url": "${tag}-old"`,
	);
	execFileSync("bash", ["-e", "-c", script], {
		cwd: root,
		env: {
			...process.env,
			PATH: `${dir}:${process.env.PATH}`,
			REQUESTED: "",
			EVENT: "push",
			REPO_ID: "1",
			GITHUB_REPOSITORY: "flisk-sh/flisk-cli",
			GITHUB_OUTPUT: join(dir, "out"),
			GITHUB_STEP_SUMMARY: join(dir, "summary"),
			PIN_FILE: pin,
		},
	});
	const lines = readFileSync(join(dir, "out"), "utf8").trim().split("\n");
	return Object.fromEntries(
		lines.map((line) => line.split(/=(.*)/s).slice(0, 2)),
	);
}

test("a toolchain is done only when it is released and main pins it", () => {
	const released = pick({ released: true, pinned: true });
	assert.deepEqual(
		[released.tag, released.build, released.done],
		[tag, "none", "true"],
	);
	const unpinned = pick({ released: true, pinned: false });
	assert.deepEqual([unpinned.build, unpinned.done], ["none", "false"]);
	const unreleased = pick({ released: false, pinned: true });
	assert.deepEqual([unreleased.build, unreleased.done], ["full", "false"]);
});

test("the step reads the file that the pin is written to", () => {
	const file = /^ {10}PIN_FILE: (.*)$/m.exec(job("resolve"))?.[1];
	assert.equal(join(root, file ?? ""), PIN_FILE);
});

test("the gate is skipped only when there is nothing to publish, and publishing needs a green gate", () => {
	assert.match(
		job("release-gate"),
		/if: always\(\) && .* && needs\.resolve\.outputs\.done != 'true'\n/,
	);
	assert.match(
		job("publish"),
		/if: .* && needs\.release-gate\.result == 'success'\n/,
	);
});

test("the report counts a failed gate as a failure", () => {
	assert.match(job("report"), /needs: \[.*\brelease-gate\b.*\]/);
});
