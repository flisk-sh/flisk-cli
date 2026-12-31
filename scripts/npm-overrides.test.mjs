// An npm override that repeats the range of a direct dependency breaks Dependabot: it raises the dependency,
// leaves the override, and npm stops with EOVERRIDE. A reference ("$name") follows the dependency by itself.
// A file: path is not raised by Dependabot, so it may be repeated.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

export function repeatedOverrides(manifest) {
	const direct = { ...manifest.dependencies, ...manifest.devDependencies, ...manifest.optionalDependencies };
	return Object.entries(manifest.overrides ?? {})
		.filter(([name]) => name in direct)
		.filter(([name, value]) => value !== `$${name}` && !(typeof value === "string" && value.startsWith("file:")))
		.map(([name]) => name);
}

test("finds an override that repeats a direct dependency", () => {
	const manifest = { devDependencies: { a: "^1.0.0", b: "file:b.tgz" }, overrides: { a: "^1.0.0", b: "file:b.tgz", c: "^2" } };
	assert.deepEqual(repeatedOverrides(manifest), ["a"]);
});

test("no package.json in the repository overrides its own direct dependency with a range", () => {
	const files = execFileSync("git", ["-C", root, "ls-files", "--", "package.json", "*/package.json"], { encoding: "utf8" })
		.split("\n")
		.filter(Boolean);
	const bad = [];
	for (const file of files) {
		let manifest;
		try {
			manifest = JSON.parse(readFileSync(join(root, file), "utf8"));
		} catch {
			continue; // templates with placeholders are not JSON
		}
		for (const name of repeatedOverrides(manifest)) bad.push(`${file}: overrides.${name} should be "$${name}"`);
	}
	assert.deepEqual(bad, []);
});

// glob below 15.0.14 has published advisories. An override that holds it on 14 makes Dependabot's security update
// fail ("the latest possible version that can be installed is 14.0.7").
test("the folders Dependabot failed on lock a glob without the advisories", () => {
	for (const folder of ["scripts/ajv-cli", "examples/byo/nitro"]) {
		const lock = JSON.parse(readFileSync(join(root, folder, "package-lock.json"), "utf8"));
		const old = Object.entries(lock.packages)
			.filter(([path]) => path === "node_modules/glob" || path.endsWith("/node_modules/glob"))
			.map(([, entry]) => entry.version)
			.filter((version) => version.localeCompare("15.0.14", "en", { numeric: true }) < 0);
		assert.deepEqual(old, [], folder);
	}
});
