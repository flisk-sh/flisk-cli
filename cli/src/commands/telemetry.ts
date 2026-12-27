// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
/** `flisk telemetry [on|off]`: shows or changes the answer to the telemetry question. */
import { Argument, Command } from "commander";
import { FliskError, getErrorMessage } from "../utils/errors.js";
import { createMachineEnvelope, writeMachineError } from "../utils/machine-output.js";
import {
  readTelemetryState,
  setTelemetryAnswer,
  TELEMETRY_URL,
  telemetryBlockedBy,
  telemetryFile,
} from "../utils/telemetry.js";

export const telemetryCommand = new Command("telemetry")
  .description("Show, turn on or turn off the weekly count of healthy stacks (off by default)")
  .addArgument(new Argument("[state]", "Turn it on or off").choices(["on", "off"]))
  .option("--json", "Print one JSON envelope on stdout", false)
  .addHelpText(
    "after",
    "\nOff until you say yes. When on, Flisk sends one number a week: how many projects had a healthy stack on this computer." +
      "\nDO_NOT_TRACK=1, FLISK_TELEMETRY=0, FLISK_OFFLINE=1 and CI keep it off whatever you chose." +
      "\n\nExamples:\n  flisk telemetry\n  flisk telemetry off",
  )
  .action((state: "on" | "off" | undefined, options: { json?: boolean }) => {
    const file = telemetryFile();
    if (state) {
      try {
        setTelemetryAnswer(state === "on" ? "yes" : "no", file);
      } catch (cause) {
        const error = new FliskError(
          `Cannot save the answer in ${file}: ${getErrorMessage(cause)}`,
          ["Set FLISK_TELEMETRY=0 to keep telemetry off without the file."],
        );
        if (options.json) writeMachineError(error);
        throw error;
      }
    }
    const { answer, week = null, projects = [] } = readTelemetryState(file);
    const blockedBy = telemetryBlockedBy();
    const isOn = answer === "yes" && blockedBy === null;
    if (options.json) {
      const data = {
        isOn,
        answer: answer ?? null,
        blockedBy,
        week,
        projects,
        file,
        url: TELEMETRY_URL,
      };
      console.log(JSON.stringify(createMachineEnvelope(data)));
      return;
    }
    console.log(`Telemetry is ${isOn ? "on" : "off"}.`);
    if (answer === "yes" && blockedBy)
      console.log(`You said yes, but ${blockedBy} keeps it off here.`);
    if (isOn) {
      console.log(`Counted ${week ? `in ${week}` : "so far"}: ${projects.length}`);
      for (const project of projects) console.log(`  ${project}`);
      console.log(
        `Only the week and the count go to ${TELEMETRY_URL}. The folders stay in ${file}.`,
      );
    }
  });
