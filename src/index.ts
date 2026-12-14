import type { BenchApiRules, BenchConfig, ResolvedBenchConfig } from "./config.ts"

export type { BenchApiRules, BenchConfig, ResolvedBenchConfig }

export function defineConfig(config: BenchConfig): BenchConfig {
  return config
}
export { BENCH_LAYERS } from "./doc-sections.ts"
export type { BenchLayer } from "./doc-sections.ts"
export { META_SYMBOL, PREVIEW_SYMBOL, STORY_SYMBOL, defineMain, definePreview, isCsfStory } from "./csf.ts"
export type {
  AnyCsfStory,
  ComposedStory,
  CsfMeta,
  CsfPreview,
  CsfStory,
  Decorator,
  MainConfig,
  MetaInput,
  PlayContext,
  PlayFn,
  PreviewConfig,
  RenderFn,
  StoryArgs,
  StoryContext,
  StoryFn,
  StoryInput,
  StoryLayout,
  StoryRenderResult,
  StorySortEntry,
  ViewerDocsParameters,
  ViewerParameters
} from "./csf.ts"
