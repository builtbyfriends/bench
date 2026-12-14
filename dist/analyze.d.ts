import type { CompositionGraph } from "./composition-graph.ts";
import type { BenchApiRules } from "./config.ts";
import type { ComponentManifest } from "./manifest.ts";
import type { CompositionPalette, SimilarityReport } from "./similarity.ts";
export type CompositionValidationIssue = {
    code: "PARSE_ERROR" | "HALLUCINATED_IMPORT" | "MISSING_REQUIRED_PROP" | "FORBIDDEN_PROP" | "RAW_HTML_CONTROL" | "HARDCODED_HEX_COLOR";
    message: string;
};
export type CompositionValidationResult = {
    ok: boolean;
    importedSymbols: ReadonlyArray<string>;
    issues: ReadonlyArray<CompositionValidationIssue>;
};
export type AnalyzeMode = "align" | "compose" | "full";
export type RunBenchAnalysisOptions = {
    rootDir: string;
    manifest: ComponentManifest;
    mode: AnalyzeMode;
    spec?: string | undefined;
    packageName?: string | undefined;
    apiRules?: BenchApiRules | undefined;
    runtime?: boolean | undefined;
    viewerUrl?: string | undefined;
    offline?: boolean | undefined;
    model?: string | undefined;
    gatewayUrl?: string | undefined;
    apiKey?: string | undefined;
};
export type BenchAnalysisReport = {
    rootDir: string;
    mode: AnalyzeMode;
    spec?: string | undefined;
    execution: "offline" | "live";
    model?: string | undefined;
    graph: CompositionGraph;
    similarity: SimilarityReport;
    palette: CompositionPalette;
    aiRecommendation?: string | undefined;
    validation?: CompositionValidationResult | undefined;
};
/**
 * Closed-world AST validator: verifies proposed TSX code against the manifest's real exports,
 * required props, forbidden props, raw interactive HTML, and hardcoded hex colors.
 */
export declare function validateProposedComposition(options: {
    rootDir: string;
    manifest: ComponentManifest;
    code: string;
    packageName?: string | undefined;
    apiRules?: BenchApiRules | undefined;
}): CompositionValidationResult;
export declare function runBenchAnalysis(options: RunBenchAnalysisOptions): Promise<BenchAnalysisReport>;
export declare function formatAnalysisMarkdown(report: BenchAnalysisReport): string;
//# sourceMappingURL=analyze.d.ts.map