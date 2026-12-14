import type { StoryLayout } from "./csf.ts";
import type { BenchLayer } from "./doc-sections.ts";
export type BenchApiRules = {
    requireProps?: ReadonlyArray<string> | undefined;
    forbidProps?: ReadonlyArray<string> | undefined;
};
export type BenchComposeEntry = string | {
    package: string;
    label?: string | undefined;
    stories?: ReadonlyArray<string> | undefined;
};
export type ResolvedComposeSource = {
    package: string;
    label: string;
    rootDir: string;
    stories?: ReadonlyArray<string> | undefined;
    setupFile: string | null;
};
export type BenchGraphRules = {
    maxProps?: Partial<Record<BenchLayer, number>> | undefined;
    maxConditionalBranches?: Partial<Record<BenchLayer, number>> | undefined;
    ignoreSmells?: ReadonlyArray<string> | undefined;
};
export type BenchConfig = {
    title?: string | undefined;
    packageName?: string | undefined;
    stories?: ReadonlyArray<string> | undefined;
    defaultLayout?: StoryLayout | undefined;
    tokensManifest?: string | undefined;
    setup?: string | undefined;
    port?: number | undefined;
    auditPaths?: ReadonlyArray<string> | undefined;
    auditIgnore?: ReadonlyArray<string> | undefined;
    api?: BenchApiRules | undefined;
    graph?: BenchGraphRules | undefined;
    compose?: ReadonlyArray<BenchComposeEntry> | undefined;
    requireDocs?: boolean | ReadonlyArray<BenchLayer> | undefined;
};
export type ResolvedBenchConfig = {
    rootDir: string;
    configFile: string | null;
    setupFile: string | null;
    title: string;
    packageName?: string | undefined;
    stories?: ReadonlyArray<string> | undefined;
    defaultLayout?: StoryLayout | undefined;
    tokensManifest?: string | undefined;
    port: number;
    auditPaths?: ReadonlyArray<string> | undefined;
    auditIgnore?: ReadonlyArray<string> | undefined;
    api?: BenchApiRules | undefined;
    graph?: BenchGraphRules | undefined;
    composed: ReadonlyArray<ResolvedComposeSource>;
    requireDocs?: boolean | ReadonlyArray<BenchLayer> | undefined;
};
export declare function defineConfig(config: BenchConfig): BenchConfig;
export declare function findBenchConfigFile(rootDir: string): string | null;
export declare function findBenchSetupFile(rootDir: string, explicit?: string): string | null;
export declare function loadBenchConfig(rootDir: string, skipCompose?: boolean): Promise<ResolvedBenchConfig>;
//# sourceMappingURL=config.d.ts.map