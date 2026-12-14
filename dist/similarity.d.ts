import type { ComponentLayer, CompositionGraph } from "./composition-graph.ts";
import type { ComponentManifest } from "./manifest.ts";
export type AlignmentRecommendationKind = "merge-or-unify" | "extract-shared-composition" | "keep-separate-with-shared-primitive" | "already-aligned";
export type SimilarComponentPair = {
    a: {
        id: string;
        name: string;
        title: string;
        layer: ComponentLayer;
        file: string;
    };
    b: {
        id: string;
        name: string;
        title: string;
        layer: ComponentLayer;
        file: string;
    };
    combinedScore: number;
    scores: {
        wlJsx: number;
        props: number;
        styleTokens: number;
        subsumption: number;
        aria?: number | undefined;
        visual?: number | undefined;
    };
    sharedDependencies: ReadonlyArray<string>;
    sharedProps: ReadonlyArray<string>;
    onlyInAProps: ReadonlyArray<string>;
    onlyInBProps: ReadonlyArray<string>;
    sharedTokens: ReadonlyArray<string>;
    sharedShells?: ReadonlyArray<string> | undefined;
    recommendation: AlignmentRecommendationKind;
    rationale: string;
};
export type PropCluster = {
    props: ReadonlyArray<string>;
    components: ReadonlyArray<{
        id: string;
        name: string;
        title: string;
        layer: ComponentLayer;
    }>;
};
export type SimilarityReport = {
    rootDir: string;
    totalComponents: number;
    candidatePairs: ReadonlyArray<SimilarComponentPair>;
    propClusters: ReadonlyArray<PropCluster>;
    runtimeEvaluated: boolean;
};
export type FindSimilarOptions = {
    rootDir: string;
    manifest: ComponentManifest;
    graph?: CompositionGraph | undefined;
    layer?: ComponentLayer | undefined;
    minScore?: number | undefined;
    limit?: number | undefined;
    runtime?: boolean | undefined;
    viewerUrl?: string | undefined;
};
export type PaletteItem = {
    id: string;
    name: string;
    title: string;
    layer: ComponentLayer;
    importSpecifier: string;
    exportedParts: ReadonlyArray<string>;
    requiredProps: ReadonlyArray<{
        name: string;
        type: string;
    }>;
    optionalProps: ReadonlyArray<{
        name: string;
        type: string;
    }>;
    acceptsChildren: boolean;
    slotProps: ReadonlyArray<string>;
    usedByCount: number;
    sourceLabel?: string | undefined;
    summary?: string | undefined;
};
export type CompositionPalette = {
    rootDir: string;
    query?: string | undefined;
    primitives: ReadonlyArray<PaletteItem>;
    components: ReadonlyArray<PaletteItem>;
    precedentBlocks: ReadonlyArray<PaletteItem>;
};
export declare function findSimilarComponents(options: FindSimilarOptions): Promise<SimilarityReport>;
export declare function buildCompositionPalette(options: {
    rootDir: string;
    manifest: ComponentManifest;
    graph?: CompositionGraph | undefined;
    query?: string | undefined;
}): CompositionPalette;
export declare function formatSimilarityPlain(report: SimilarityReport): string;
export declare function formatPalettePlain(palette: CompositionPalette): string;
//# sourceMappingURL=similarity.d.ts.map