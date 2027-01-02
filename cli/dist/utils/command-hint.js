// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { win32 } from "node:path";
export function quotePosixWord(word) {
    return `'${word.replace(/'/g, `'\\''`)}'`;
}
/** Render a success-only chain of trusted shell commands for the host's copy/paste hints. */
export function commandHint(steps, { cwd, platform = process.platform, scoped = false, } = {}) {
    if (platform === "win32") {
        const directory = cwd === undefined ? undefined : win32.normalize(cwd);
        const chain = steps.join(" && ");
        const flags = "/d /e:on /v:off /s /c";
        if (/["$`“”]/.test(chain) || (directory !== undefined && /[%$`“”]/.test(directory))) {
            // The shell hosting the pasted command must not expand the directory or consume
            // quotes within an argument. Pass the raw command line to a child cmd instead.
            const literal = (value) => `'${value.replace(/['‘’]/g, "$&$&")}'`;
            const changeDirectory = directory === undefined ? "" : 'pushd "%FLISK_HINT_DIRECTORY%" && ';
            const args = `${flags} "${changeDirectory}${chain}"`;
            const script = [
                "$info = New-Object System.Diagnostics.ProcessStartInfo",
                "$info.FileName = $env:ComSpec",
                "$info.UseShellExecute = $false",
                ...(directory === undefined
                    ? []
                    : [`$info.EnvironmentVariables['FLISK_HINT_DIRECTORY'] = ${literal(directory)}`]),
                `$info.Arguments = ${literal(args)}`,
                "$child = [System.Diagnostics.Process]::Start($info)",
                "$child.WaitForExit()",
                "exit $child.ExitCode",
            ].join("\n");
            const encoded = Buffer.from(script, "utf16le").toString("base64");
            return `powershell -NoProfile -EncodedCommand ${encoded}`;
        }
        // With command extensions, pushd accepts spaces without surrounding quotes. Keep one
        // outer pair of quotes so both parent shells hand the whole chain to the child cmd.
        const changeDirectory = directory === undefined ? "" : `pushd ${directory.replace(/[&()^]/g, "^$&")} && `;
        return `cmd ${flags} "${changeDirectory}${chain}"`;
    }
    const directory = cwd === undefined
        ? ""
        : `cd ${/^[A-Za-z0-9_./+-]+$/.test(cwd) ? cwd : quotePosixWord(cwd)} && `;
    const chain = directory + steps.join(" && ");
    return scoped ? `(${chain})` : chain;
}
