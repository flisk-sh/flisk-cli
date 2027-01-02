export declare function quotePosixWord(word: string): string;
/** Render a success-only chain of trusted shell commands for the host's copy/paste hints. */
export declare function commandHint(steps: readonly string[], { cwd, platform, scoped, }?: {
    cwd?: string;
    platform?: NodeJS.Platform;
    scoped?: boolean;
}): string;
