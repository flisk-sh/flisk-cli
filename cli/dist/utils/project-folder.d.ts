/** The nearest folder, from `startDir` up, that holds `file`. The file system root itself does not count. */
export declare function findFolderWith(startDir: string, file: string): string | null;
/** What `.flisk` and `.flisk/.flisk-out` were called before the rename (#2039). */
export declare const OLD_PROJECT_FOLDER = ".tdk";
export declare const OLD_OUTPUT_FOLDER = ".tdk-out";
/** The nearest folder with a project.json in the old project folder. */
export declare function findOldLayoutRoot(startDir?: string): string | null;
