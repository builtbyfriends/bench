import type { ComponentEntry, ComponentManifest, ComponentPropDoc } from "./manifest.ts";
export type SubPartPropsDoc = {
    part: string;
    props: ReadonlyArray<ComponentPropDoc>;
};
export type ComponentDocSurface = {
    packageName?: string | undefined;
    importSpecifier: string;
    exportedParts: ReadonlyArray<string>;
    exportedHelpers: ReadonlyArray<string>;
    subPartProps: ReadonlyArray<SubPartPropsDoc>;
    dataSlots: ReadonlyArray<string>;
    dataAttributes: ReadonlyArray<string>;
    cssVariables: ReadonlyArray<string>;
    uiSdkPrimitive?: string | undefined;
    summary?: string | undefined;
    inheritedProps: ReadonlyArray<string>;
};
export type GeneratedAgentDocs = {
    outDir: string;
    indexFile: string;
    readmeFile: string;
    componentFiles: ReadonlyArray<string>;
};
export type DocFormat = "md" | "mdx";
export type RenderComponentDocOptions = {
    includeSource?: boolean | undefined;
    format?: DocFormat | undefined;
    maxSourceLines?: number | undefined;
};
export declare function extractComponentSurface(rootDir: string, component: ComponentEntry): ComponentDocSurface;
export declare function renderComponentDoc(rootDir: string, component: ComponentEntry, options?: RenderComponentDocOptions): string;
export declare function renderLlmsIndex(rootDir: string, manifest: ComponentManifest, format?: DocFormat): string;
export declare function generateAgentDocs(rootDir: string, manifest: ComponentManifest, outDir: string, format?: DocFormat): GeneratedAgentDocs;
export type ComponentSearchMatch = {
    name: string;
    title: string;
    importSpecifier: string;
    exportedParts: ReadonlyArray<string>;
    summary?: string | undefined;
    score: number;
};
export declare function searchComponents(rootDir: string, manifest: ComponentManifest, query: string, limit?: number): ReadonlyArray<ComponentSearchMatch>;
export declare function renderSearchMarkdown(query: string, matches: ReadonlyArray<ComponentSearchMatch>): string;
//# sourceMappingURL=agent-docs.d.ts.map