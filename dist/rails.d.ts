import type { AuditReport } from "./audit.ts";
import type { CompositionGraph } from "./composition-graph.ts";
import type { ResolvedBenchConfig } from "./config.ts";
import type { ProjectDocsCheckResult } from "./doc-templates.ts";
import type { ComponentManifest } from "./manifest.ts";
import type { SimilarityReport } from "./similarity.ts";
export type InitBenchOptions = {
    rootDir: string;
    title?: string | undefined;
    packageName?: string | undefined;
    force?: boolean | undefined;
};
export type InitBenchResult = {
    rootDir: string;
    created: ReadonlyArray<string>;
    skipped: ReadonlyArray<string>;
};
export type BenchCheckOptions = {
    rootDir: string;
    config: ResolvedBenchConfig;
    manifest: ComponentManifest;
    docsDir?: string | undefined;
    allowMissingDocs?: boolean | undefined;
    duplicateThreshold?: number | undefined;
    strictDuplicates?: boolean | undefined;
};
export type BenchCheckReport = {
    ok: boolean;
    rootDir: string;
    summary: {
        docsOk: boolean;
        docIssues: number;
        auditOk: boolean;
        auditIssues: number;
        graphOk: boolean;
        layerInversions: number;
        cycles: number;
        smells: number;
        duplicateBlocks: number;
    };
    docs: ProjectDocsCheckResult;
    audit: AuditReport;
    graph: {
        totalComponents: number;
        layerInversions: CompositionGraph["layerInversions"];
        cycles: CompositionGraph["cycles"];
        smells: CompositionGraph["smells"];
        repeatedMotifs: CompositionGraph["repeatedMotifs"];
    };
    similar: {
        threshold: number;
        duplicateBlocks: SimilarityReport["candidatePairs"];
    };
};
export declare function initBenchProject(options: InitBenchOptions): InitBenchResult;
export declare function runBenchCheck(options: BenchCheckOptions): Promise<BenchCheckReport>;
export declare function formatBenchCheckPlain(report: BenchCheckReport): string;
export declare function formatInitPlain(result: InitBenchResult): string;
//# sourceMappingURL=rails.d.ts.map