import type { StoryLayout } from "./csf.ts";
export type BenchApiRules = {
    requireProps?: ReadonlyArray<string> | undefined;
    forbidProps?: ReadonlyArray<string> | undefined;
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
    api?: BenchApiRules | undefined;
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
    api?: BenchApiRules | undefined;
};
export declare function defineConfig(config: BenchConfig): BenchConfig;
export declare function findBenchConfigFile(rootDir: string): string | null;
export declare function findBenchSetupFile(rootDir: string, explicit?: string): string | null;
export declare function loadBenchConfig(rootDir: string): Promise<ResolvedBenchConfig>;
//# sourceMappingURL=config.d.ts.map