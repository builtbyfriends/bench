export type ComponentPropDoc = {
    name: string;
    type: string;
    required: boolean;
};
export type ComponentSource = {
    package: string;
    label: string;
    rootDir: string;
};
export type StoryEntry = {
    id: string;
    exportName: string;
    name: string;
    title: string;
    filePath: string;
    line: number;
    tags: ReadonlyArray<string>;
    source?: ComponentSource | undefined;
};
export type CompositionNode = {
    name: string;
    kind?: "component" | "slot" | undefined;
    children: ReadonlyArray<CompositionNode>;
};
export type ComponentEntry = {
    name: string;
    title: string;
    storyFile: string;
    componentFile?: string | undefined;
    props: ReadonlyArray<ComponentPropDoc>;
    composition?: ReadonlyArray<CompositionNode> | undefined;
    stories: ReadonlyArray<StoryEntry>;
    source?: ComponentSource | undefined;
};
export type TokenSummary = {
    path: string;
    topLevelKeys: ReadonlyArray<string>;
    rawJson: string;
};
export type ComponentManifest = {
    generatedAt: string;
    rootDir: string;
    components: ReadonlyArray<ComponentEntry>;
    stories: ReadonlyArray<StoryEntry>;
    tokens?: TokenSummary | undefined;
};
export type ComposeScanSource = {
    package: string;
    label: string;
    rootDir: string;
    storyGlobs?: ReadonlyArray<string> | undefined;
};
export type ScanOptions = {
    rootDir: string;
    storyGlobs?: ReadonlyArray<string> | undefined;
    tokensManifest?: string | undefined;
    compose?: ReadonlyArray<ComposeScanSource> | undefined;
};
export declare function slugify(input: string): string;
export declare function storyDisplayName(exportName: string): string;
export declare function makeStoryId(title: string, exportName: string): string;
export declare function extractComponentProps(componentFile: string, componentName: string): Array<ComponentPropDoc>;
export declare function extractComponentComposition(componentFile: string, componentName: string): Array<CompositionNode>;
export declare function resolveStoryDiskPath(rootDir: string, storyFile: string, source?: ComponentSource | undefined): string;
export declare function resolveComponentDiskPath(rootDir: string, component: Pick<ComponentEntry, "componentFile" | "source">): string | undefined;
export declare function buildManifest(options: ScanOptions): ComponentManifest;
//# sourceMappingURL=manifest.d.ts.map