import type { StoryEntry } from "./manifest.ts";
export type ChangedStoriesResult = {
    base: string;
    changedFiles: ReadonlyArray<string>;
    affectedStories: ReadonlyArray<StoryEntry>;
};
export declare function findAffectedStories(rootDir: string, changedFiles: ReadonlyArray<string>): ReadonlyArray<StoryEntry>;
export declare function findChangedStoriesAgainstGit(rootDir: string, baseRef?: string): ChangedStoriesResult;
//# sourceMappingURL=changed.d.ts.map