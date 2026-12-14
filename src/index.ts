import type {
  BenchApiRules,
  BenchComposeEntry,
  BenchConfig,
  ResolvedBenchConfig,
  ResolvedComposeSource
} from "./config.ts"
import type { ComponentSource } from "./manifest.ts"

export type {
  BenchApiRules,
  BenchComposeEntry,
  BenchConfig,
  ComponentSource,
  ResolvedBenchConfig,
  ResolvedComposeSource
}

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
