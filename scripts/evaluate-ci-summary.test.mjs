// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import YAML from "yaml";
import { evaluateCiSummary } from "./evaluate-ci-summary.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function makeNeeds(overrides = {}, docsOnly = "false") {
	return {
		changes: { result: "success", outputs: { docs_only: docsOnly } },
		lint: { result: "success" },
		"quick-checks": { result: "success" },
		"repo-scripts": { result: "success" },
		test: { result: "success" },
		package: { result: "success" },
		"package-smoke": { result: "success" },
		"dependency-review": { result: "skipped" },
		"workflow-audit": { result: "skipped" },
		...overrides,
	};
}

describe("evaluateCiSummary (#467)", () => {
	it("passes on a normal code PR or merge_group when required checks succeed and conditional checks skip", () => {
		const res = evaluateCiSummary(makeNeeds());
		assert.equal(res.ok, true);
		assert.deepEqual(res.reasons, []);
		assert.match(res.markdown, /\| test \| ✅ Passed \|/);
		assert.match(res.markdown, /\| workflow-audit \| ⏭️ Skipped \|/);
	});

	it("passes on a docs-only PR when changes and quick-checks succeed and code jobs skip", () => {
		const res = evaluateCiSummary(
			makeNeeds(
				{
					lint: { result: "skipped" },
					"repo-scripts": { result: "skipped" },
					test: { result: "skipped" },
					package: { result: "skipped" },
					"package-smoke": { result: "skipped" },
				},
				"true",
			),
		);
		assert.equal(res.ok, true);
		assert.deepEqual(res.reasons, []);
	});

	it("fails when test is skipped on a non-docs-only PR (no false green)", () => {
		const res = evaluateCiSummary(makeNeeds({ test: { result: "skipped" } }));
		assert.equal(res.ok, false);
		assert.ok(res.reasons.some((r) => r.includes('"test"') && r.includes("skipped")));
	});

	it("fails when test fails or is cancelled", () => {
		const failed = evaluateCiSummary(makeNeeds({ test: { result: "failure" } }));
		assert.equal(failed.ok, false);
		assert.ok(failed.reasons.some((r) => r.includes('"test"') && r.includes("failure")));

		const cancelled = evaluateCiSummary(makeNeeds({ test: { result: "cancelled" } }));
		assert.equal(cancelled.ok, false);
		assert.ok(cancelled.reasons.some((r) => r.includes('"test"') && r.includes("cancelled")));
	});

	it("fails when changes fails and every downstream job is skipped", () => {
		const res = evaluateCiSummary({
			changes: { result: "failure", outputs: {} },
			lint: { result: "skipped" },
			"quick-checks": { result: "skipped" },
			"repo-scripts": { result: "skipped" },
			test: { result: "skipped" },
			package: { result: "skipped" },
			"package-smoke": { result: "skipped" },
			"dependency-review": { result: "skipped" },
			"workflow-audit": { result: "skipped" },
		});
		assert.equal(res.ok, false);
		assert.ok(res.reasons.some((r) => r.includes('"changes"') && r.includes("failure")));
		assert.ok(res.reasons.some((r) => r.includes('"test"') && r.includes("skipped")));
	});

	it("fails when a conditional job like workflow-audit fails or is cancelled", () => {
		const res = evaluateCiSummary(makeNeeds({ "workflow-audit": { result: "failure" } }));
		assert.equal(res.ok, false);
		assert.ok(res.reasons.some((r) => r.includes('"workflow-audit"') && r.includes("failure")));
	});

	it("fails when quick-checks is skipped even on a docs-only PR", () => {
		const res = evaluateCiSummary(
			makeNeeds(
				{
					"quick-checks": { result: "skipped" },
					lint: { result: "skipped" },
					"repo-scripts": { result: "skipped" },
					test: { result: "skipped" },
					package: { result: "skipped" },
					"package-smoke": { result: "skipped" },
				},
				"true",
			),
		);
		assert.equal(res.ok, false);
		assert.ok(res.reasons.some((r) => r.includes('"quick-checks"') && r.includes("skipped")));
	});
});

describe("CI summary and fork notice workflow contracts (#467)", () => {
	it("ci.yml summary job depends on changes and runs evaluate-ci-summary.mjs", () => {
		const ci = YAML.parse(
			readFileSync(path.join(REPO_ROOT, ".github", "workflows", "ci.yml"), "utf8"),
		);
		const summary = ci.jobs.summary;
		assert.equal(summary.if, "always()");
		assert.ok(summary.needs.includes("changes"));
		assert.ok(summary.needs.includes("test"));
		assert.ok(
			summary.steps.some((step) => String(step.run ?? "").includes("scripts/evaluate-ci-summary.mjs")),
		);
	});

	it("fork-ci-notice.yml never checks out or executes fork code", () => {
		const raw = readFileSync(
			path.join(REPO_ROOT, ".github", "workflows", "fork-ci-notice.yml"),
			"utf8",
		);
		const workflow = YAML.parse(raw);
		for (const [jobId, job] of Object.entries(workflow.jobs ?? {})) {
			for (const step of job.steps ?? []) {
				assert.ok(
					!String(step.uses ?? "").startsWith("actions/checkout"),
					`fork-ci-notice.yml job "${jobId}" must not use actions/checkout`,
				);
			}
		}
		assert.ok(workflow.concurrency?.group, "fork-ci-notice.yml must declare concurrency");
		assert.ok(workflow.permissions, "fork-ci-notice.yml must declare top-level permissions");
	});
});
