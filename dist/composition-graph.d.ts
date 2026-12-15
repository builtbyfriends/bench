import type { BenchGraphRules } from "./config.ts";
import type { ComponentManifest, ComponentSource } from "./manifest.ts";
export type ComponentLayer = "Tokens" | "Primitives" | "Components" | "Blocks" | "Examples" | "Unknown";
export declare function layerForTitle(title: string): ComponentLayer;
export type SkeletonNodeKind = "ds" | "ui-sdk" | "html" | "external" | "control";
export type SkeletonNode = {
    tag: string;
    canonical: string;
    kind: SkeletonNodeKind;
    slot?: string | undefined;
    role?: string | undefined;
    propNames: ReadonlyArray<string>;
    children: ReadonlyArray<SkeletonNode>;
    size: number;
    hash: string;
};
export type CompositionSmellCode = "boolean-prop-soup" | "prop-bloat" | "slot-escape-hatch-sprawl" | "conditional-jsx-branching" | "raw-html-reimplementation" | "example-private-markup" | "example-bypasses-blocks";
export type CompositionSmell = {
    code: CompositionSmellCode;
    component: string;
    layer: ComponentLayer;
    file: string;
    message: string;
    suggestion: string;
};
export type LayerInversion = {
    from: string;
    fromLayer: ComponentLayer;
    to: string;
    toLayer: ComponentLayer;
    message: string;
};
export type RepeatedMotif = {
    hash: string;
    signature: string;
    nodeCount: number;
    occurrences: ReadonlyArray<{
        component: string;
        title: string;
        layer: ComponentLayer;
    }>;
};
export type StyleSignature = {
    cssVariables: ReadonlyArray<string>;
    dataSlots: ReadonlyArray<string>;
    dataAttributes: ReadonlyArray<string>;
    classTokens: ReadonlyArray<string>;
    uiSdkPrimitives: ReadonlyArray<string>;
};
export type ComponentGraphNode = {
    id: string;
    name: string;
    title: string;
    layer: ComponentLayer;
    storyFile: string;
    componentFile?: string | undefined;
    source?: ComponentSource | undefined;
    uses: ReadonlyArray<string>;
    usedBy: ReadonlyArray<string>;
    fanIn: number;
    fanOut: number;
    instability: number;
    dsCoverageRatio: number | null;
    conditionalBranches: number;
    skeleton: ReadonlyArray<SkeletonNode>;
    style: StyleSignature;
    smells: ReadonlyArray<CompositionSmell>;
};
export type CompositionGraph = {
    rootDir: string;
    totalComponents: number;
    nodes: ReadonlyArray<ComponentGraphNode>;
    layerInversions: ReadonlyArray<LayerInversion>;
    cycles: ReadonlyArray<ReadonlyArray<string>>;
    orphans: ReadonlyArray<{
        id: string;
        name: string;
        title: string;
        layer: ComponentLayer;
    }>;
    repeatedMotifs: ReadonlyArray<RepeatedMotif>;
    smells: ReadonlyArray<CompositionSmell>;
};
export type BuildCompositionGraphOptions = {
    rules?: BenchGraphRules | undefined;
    isConsumerApp?: boolean | undefined;
};
export declare function buildCompositionGraph(rootDir: string, manifest: ComponentManifest, options?: BuildCompositionGraphOptions): CompositionGraph;
export declare function formatCompositionGraphPlain(graph: CompositionGraph): string;
//# sourceMappingURL=composition-graph.d.ts.map