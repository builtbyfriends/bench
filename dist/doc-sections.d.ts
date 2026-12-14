/** Canonical design-system layers enforced by Bench, in display order (`Examples` is optional). */
export declare const BENCH_LAYERS: readonly ["Tokens", "Primitives", "Components", "Blocks", "Examples"];
export type BenchLayer = (typeof BENCH_LAYERS)[number];
/** Concise layer definitions included in CLI errors, check-docs fixes, llms.txt, and agent skills. */
export declare const BENCH_LAYER_DESCRIPTIONS: Record<BenchLayer, string>;
export declare const BENCH_LAYER_GUIDE: string;
/** Core section headings for Bench MDX component docs, following ui-sdk's doc format with <Playground /> at the top. */
export declare const MDX_DOC_SECTIONS: readonly ["Installation", "Composition", "Usage", "Styling", "Data Attributes", "API Reference", "Accessibility"];
//# sourceMappingURL=doc-sections.d.ts.map