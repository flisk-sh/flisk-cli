// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import { envInterpolationFindings, importCoverage } from "../summary.js";

describe("import summary matching without regexes", () => {
  it("opens and closes the skipped section on its headers, with trailing space", () => {
    const skip = "  web [ports]: ports is not imported";
    const coverage = (header: string) =>
      importCoverage([header, skip].join("\n")).dropped.map((finding) => finding.label);

    expect(coverage("Skipped / not fully imported:  ")).toEqual(["ports is not imported"]);
    expect(coverage("Skipped / not fully imported: none")).toEqual([]);
    expect(
      importCoverage(["Skipped / not fully imported:", "Scan notes:  ", skip].join("\n")).dropped,
    ).toEqual([]);
  });

  it("reads an explicit `? key` in a flow mapping as the key itself", () => {
    const compose = ["services:", "  web: {? image : nginx:$TAG}"].join("\n");
    const { dropped } = envInterpolationFindings(".", ["docker-compose.yml"], () => compose);

    expect(dropped).toHaveLength(1);
    expect(dropped[0].label).toMatch(/^image in web uses \$TAG,/);
  });
});
