/** Canonical design-system layers enforced by Bench, in display order (`Examples` is optional). */
export const BENCH_LAYERS = ["Tokens", "Primitives", "Components", "Blocks", "Examples"] as const

export type BenchLayer = (typeof BENCH_LAYERS)[number]

/** Concise layer definitions included in CLI errors, check-docs fixes, llms.txt, and agent skills. */
export const BENCH_LAYER_DESCRIPTIONS: Record<BenchLayer, string> = {
  Tokens: "Semantic design tokens (color, spacing, radius, size, typography).",
  Primitives: "Styled HTML elements (e.g. Spinner, Surface, Text, Input).",
  Components: "Undoubtedly reusable compositions of primitives (e.g. Button, Dialog, Select).",
  Blocks: "Pseudo-reusable, usually domain-specific compositions of components and primitives (e.g. Action Bar, Composer, Comment).",
  Examples:
    "Optional in-situ reference implementations putting previous layers together (does not export reusable components or require a component .mdx doc)."
}

export const BENCH_LAYER_GUIDE = [
  ...BENCH_LAYERS.map((layer) => `${layer}/ — ${BENCH_LAYER_DESCRIPTIONS[layer]}`),
  "Note: Data-fetching features belong in the application, not in Bench."
].join(" ")

/** Core section headings for Bench MDX component docs, following ui-sdk's doc format with <Playground /> at the top. */
export const MDX_DOC_SECTIONS = [
  "Installation",
  "Composition",
  "Usage",
  "Styling",
  "Data Attributes",
  "API Reference",
  "Accessibility"
] as const
