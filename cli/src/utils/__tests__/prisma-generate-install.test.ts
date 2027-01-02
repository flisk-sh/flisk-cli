import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SOURCE = join(
  __dirname,
  "../../../../runtime/engine/topologies/platform/docker/layers/prisma/constants.star",
);

describe("the Prisma CLI added only to run generate", () => {
  it("runs no install script of the package", () => {
    const add = /bun add\b[^;]*prisma@/.exec(readFileSync(SOURCE, "utf-8"))?.[0] ?? "";
    expect(add).toMatch(/(?:^|\s)--ignore-scripts(?:\s|$)/);
  });
});
