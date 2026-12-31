import type { BackendLanguageProvider } from "./types.js";
/**
 * Blood (https://github.com/anomalyco/blood) is compiled into the image and has no reload process, so the dev command is
 * what `--local` runs and what a developer would run by hand. `blood run` does not write the lock file a new service lacks,
 * so the command locks first. Tilt rebuilds the image when a watched file changes.
 */
export declare const BLOOD_DEV_COMMAND = "blood pkg lock && blood run";
export declare const bloodBackendProvider: BackendLanguageProvider;
