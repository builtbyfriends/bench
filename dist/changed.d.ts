import type { ComponentManifest, StoryEntry } from "./manifest.ts";
export type ChangedStoriesResult = {
    base: string;
    changedFiles: ReadonlyArray<string>;
    affectedStories: ReadonlyArray<StoryEntry>;
};
export declare function findAffectedStories(rootDir: string, changedFiles: ReadonlyArray<string>): ReadonlyArray<StoryEntry>;
export declare function findChangedStoriesAgainstGit(rootDir: string, baseRef?: string): ChangedStoriesResult;
export type ChangedComponentDiff = {
    slug: string;
    name: string;
    files: ReadonlyArray<string>;
    addedProps: ReadonlyArray<string>;
    removedProps: ReadonlyArray<string>;
    changedProps: ReadonlyArray<string>;
    addedStories: ReadonlyArray<string>;
    removedStories: ReadonlyArray<string>;
    summary: string;
};
export type ChangedReviewPayload = {
    available: boolean;
    base: string;
    changedFiles: ReadonlyArray<string>;
    affectedSlugs: ReadonlyArray<string>;
    affectedStoryIds: ReadonlyArray<string>;
    components: Record<string, ChangedComponentDiff>;
};
export declare function computeChangedReviewPayload(rootDir: string, manifest?: ComponentManifest, baseRef?: string): ChangedReviewPayload;
//# sourceMappingURL=changed.d.ts.map