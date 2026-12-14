/** Canonical design-system layers enforced by Bench, in display order (`Examples` is optional). */
export const BENCH_LAYERS = ["Tokens", "Components", "Blocks", "Examples"] as const

export type BenchLayer = (typeof BENCH_LAYERS)[number]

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
