// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

/**
 * The offer to install Bun. The default API runs on Bun, so on a computer with only Node.js `flisk create` would otherwise end at
 * "bun is not installed" before the new user has anything. npm is there on such a computer, and it installs Bun.
 */

import { spawnSync } from "node:child_process";
import chalk from "chalk";
import { arrowSelect } from "../../utils/arrow-prompt.js";
import { isWindows } from "../../utils/platform.js";
import { clearFindOnPathCache, findOnPath } from "../../utils/which.js";

export const BUN_NPM_COMMAND = "npm install -g bun";

/**
 * Asks to install Bun when it is the only thing missing and npm can do it. Returns true when Bun is ready to use. Nothing is
 * installed without a yes; the caller prints the command for a no, a failure, or a run with nobody to ask.
 */
export async function offerBunInstall(
  missing: readonly string[],
  isInteractive: boolean,
  onPath: (program: string) => boolean = (program) => findOnPath(program) !== null,
): Promise<boolean> {
  if (!isInteractive || missing.length !== 1 || missing[0] !== "bun" || !onPath("npm")) {
    return false;
  }
  const answer = await arrowSelect<"install" | "skip">({
    message: "This project needs Bun, which is not on this computer. Install it now?",
    choices: [
      { title: "Yes, install Bun", value: "install", hint: `Runs: ${BUN_NPM_COMMAND}` },
      { title: "No, I will do it myself", value: "skip", hint: "Nothing is installed." },
    ],
  });
  if (answer !== "install") return false;

  console.log(chalk.dim(`\nRunning ${BUN_NPM_COMMAND} ...`));
  const [command, ...args] = BUN_NPM_COMMAND.split(" ");
  // On Windows npm is npm.cmd, which only a shell can start. The command is a constant, so nothing needs quoting.
  const result = spawnSync(command, args, { stdio: "inherit", shell: isWindows() });
  clearFindOnPathCache();
  if (!result.error && result.status === 0 && onPath("bun")) {
    console.log(`${chalk.green("✔")} Bun is installed\n`);
    return true;
  }
  console.log(
    chalk.yellow(
      result.status === 0
        ? "npm finished, but this terminal cannot find bun yet. Open a new terminal and try again."
        : "npm could not install Bun. Its message is above.",
    ),
  );
  return false;
}
