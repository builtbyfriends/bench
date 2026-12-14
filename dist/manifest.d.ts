export type ComponentPropDoc = {
    name: string;
    type: string;
    required: boolean;
};
export type StoryEntry = {
    id: string;
    exportName: string;
    name: string;
    title: string;
    filePath: string;
    line: number;
    tags: ReadonlyArray<string>;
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
export type ScanOptions = {
    rootDir: string;
    storyGlobs?: ReadonlyArray<string> | undefined;
    tokensManifest?: string | undefined;
};
export declare function slugify(input: string): string;
export declare function storyDisplayName(exportName: string): string;
export declare function makeStoryId(title: string, exportName: string): string;
export declare function extractComponentProps(componentFile: string, componentName: string): Array<ComponentPropDoc>;
export declare function extractComponentComposition(componentFile: string, componentName: string): Array<CompositionNode>;
export declare function buildManifest(options: ScanOptions): ComponentManifest;
//# sourceMappingURL=manifest.d.ts.map