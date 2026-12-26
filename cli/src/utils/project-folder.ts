// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { cwd } from "node:process";
import { PROJECT_JSON } from "./constants.js";

/** The nearest folder, from `startDir` up, that holds `file`. The file system root itself does not count. */
export function findFolderWith(startDir: string, file: string): string | null {
  let currentDir = resolve(startDir);
  const root = resolve("/");

  while (currentDir !== root) {
    if (existsSync(join(currentDir, file))) {
      return currentDir;
    }

    const parentDir = dirname(currentDir);
    if (parentDir === currentDir) {
      break;
    }
    currentDir = parentDir;
  }

  return null;
}

/** What `.flisk` and `.flisk/.flisk-out` were called before the rename (#2039). */
export const OLD_PROJECT_FOLDER = ".tdk";
export const OLD_OUTPUT_FOLDER = ".tdk-out";

/** The nearest folder with a project.json in the old project folder. */
export function findOldLayoutRoot(startDir: string = cwd()): string | null {
  return findFolderWith(startDir, join(OLD_PROJECT_FOLDER, PROJECT_JSON));
}
