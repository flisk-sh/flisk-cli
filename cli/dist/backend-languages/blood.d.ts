import type { BackendLanguageProvider } from "./types.js";
/**
 * Blood (https://github.com/anomalyco/blood) is compiled into the image and has no reload process, so the dev command is
 * only what a developer would run by hand. Tilt rebuilds the image when a watched file changes.
 */
export declare const BLOOD_DEV_COMMAND = "blood run";
export declare const bloodBackendProvider: BackendLanguageProvider;
