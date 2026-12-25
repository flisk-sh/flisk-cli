/**
 * True when the root package.json exists and none of its `workspaces` covers `folder` (relative to the root, with `/`), so
 * no service can import the package that lives there.
 */
export declare function isOutsideWorkspaces(projectRoot: string, folder: string): boolean;
