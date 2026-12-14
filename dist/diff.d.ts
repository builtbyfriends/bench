import type { ComponentManifest, ComponentPropDoc } from "./manifest.ts";
type PropChange = {
    name: string;
    before: string;
    after: string;
};
type ComponentPropDiff = {
    component: string;
    storyFile: string;
    added: ReadonlyArray<ComponentPropDoc>;
    removed: ReadonlyArray<ComponentPropDoc>;
    changed: ReadonlyArray<PropChange>;
};
export type ManifestDiffResult = {
    base: string;
    addedComponents: ReadonlyArray<string>;
    removedComponents: ReadonlyArray<string>;
    addedStories: ReadonlyArray<string>;
    removedStories: ReadonlyArray<string>;
    changedProps: ReadonlyArray<ComponentPropDiff>;
};
export declare function diffManifests(baseLabel: string, before: ComponentManifest, after: ComponentManifest): ManifestDiffResult;
export declare function diffAgainstGitBase(rootDir: string, baseRef?: string): ManifestDiffResult;
export {};
//# sourceMappingURL=diff.d.ts.map