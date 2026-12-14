import { createElement } from "react"
import type { ComponentType, ReactElement, ReactNode } from "react"

export const STORY_SYMBOL = Symbol.for("bench.csf4.story")
export const META_SYMBOL = Symbol.for("bench.csf4.meta")
export const PREVIEW_SYMBOL = Symbol.for("bench.csf4.preview")

export type StoryLayout = "centered" | "fullscreen" | "padded"

export type ViewerDocsParameters = {
  description?: string
  subtitle?: string
}

type ViewerStageParameter = string | { width?: string; height?: string; backdrop?: string }

export type ViewerParameters = {
  layout?: StoryLayout
  stage?: ViewerStageParameter
  backgrounds?: { default?: string; values?: Array<{ name: string; value: string }> }
  viewport?: { width?: number; height?: number }
  docs?: ViewerDocsParameters
  /** Bench draws a story with a control in its hover, pressed, focus and disabled states beside its rest state; false draws it at rest only. */
  states?: false
}

export type StoryArgs = Record<string, never>

export type StoryContext<TArgs = StoryArgs> = {
  args: TArgs
  parameters: ViewerParameters
  title?: string | undefined
  name?: string | undefined
  tags: ReadonlyArray<string>
}

export type StoryFn<TArgs = StoryArgs> = (args?: Partial<TArgs>) => ReactElement

export type Decorator<TArgs = StoryArgs> = (
  story: StoryFn<TArgs>,
  context: StoryContext<TArgs>
) => ReactElement

export type PlayContext<TArgs = StoryArgs> = StoryContext<TArgs> & {
  canvasElement: HTMLElement
}

export type PlayFn<TArgs = StoryArgs> = (context: PlayContext<TArgs>) => Promise<void> | void

export type RenderFn<TArgs = StoryArgs> = (args: TArgs, context: StoryContext<TArgs>) => ReactElement

export type StorySortEntry = string | ReadonlyArray<string>

export type MainConfig = {
  stories: ReadonlyArray<string>
  title?: string
  staticDirs?: ReadonlyArray<string | { from: string; to: string }>
  storySorts?: ReadonlyArray<{ order: ReadonlyArray<StorySortEntry> }>
  tokensManifest?: string
}

export function defineMain<TConfig extends MainConfig>(config: TConfig): TConfig {
  return config
}

export type PreviewConfig<TPreviewArgs = StoryArgs> = {
  decorators?: ReadonlyArray<Decorator<TPreviewArgs>>
  parameters?: ViewerParameters
  args?: Partial<TPreviewArgs>
  tags?: ReadonlyArray<string>
}

type AnyComponent = ComponentType<never>

type PropsOf<TComponent> = TComponent extends ComponentType<infer TProps> ? TProps : StoryArgs

export type MetaInput<TComponent, TArgs> = {
  title?: string
  component?: TComponent
  args?: NoInfer<Partial<TArgs>>
  decorators?: ReadonlyArray<Decorator<NoInfer<TArgs>>>
  parameters?: ViewerParameters
  tags?: ReadonlyArray<string>
  render?: RenderFn<NoInfer<TArgs>>
}

export type StoryInput<TArgs> = {
  name?: string
  args?: Partial<TArgs>
  decorators?: ReadonlyArray<Decorator<TArgs>>
  parameters?: ViewerParameters
  tags?: ReadonlyArray<string>
  render?: RenderFn<TArgs>
  play?: PlayFn<TArgs>
}

export type ComposedStory<TComponent, TArgs> = {
  title?: string | undefined
  name?: string | undefined
  component?: TComponent | undefined
  args: Partial<TArgs>
  decorators: ReadonlyArray<Decorator<TArgs>>
  parameters: ViewerParameters
  tags: ReadonlyArray<string>
  render?: RenderFn<TArgs> | undefined
  play?: PlayFn<TArgs> | undefined
}

export type CsfStory<TComponent, TArgs> = {
  readonly [STORY_SYMBOL]: true
  readonly input: StoryInput<TArgs>
  readonly composed: ComposedStory<TComponent, TArgs>
  readonly Component: (overrideProps?: Partial<TArgs>) => ReactElement
  readonly extend: (overrides: StoryInput<TArgs>) => CsfStory<TComponent, TArgs>
  readonly run: (canvasElement?: HTMLElement) => Promise<void>
}

export type CsfMeta<TComponent, TArgs> = {
  readonly [META_SYMBOL]: true
  readonly input: MetaInput<TComponent, TArgs>
  readonly story: (input?: StoryInput<TArgs>) => CsfStory<TComponent, TArgs>
}

export type CsfPreview<TPreviewArgs = StoryArgs> = {
  readonly [PREVIEW_SYMBOL]: true
  readonly input: PreviewConfig<TPreviewArgs>
  readonly meta: <TComponent extends AnyComponent | undefined = undefined>(
    input: MetaInput<TComponent, PropsOf<TComponent>>
  ) => CsfMeta<TComponent, PropsOf<TComponent>>
  readonly type: <TExtra extends { args?: object }>() => {
    readonly meta: <TComponent extends AnyComponent | undefined = undefined>(
      input: MetaInput<
        TComponent,
        PropsOf<TComponent> & (TExtra["args"] extends object ? TExtra["args"] : StoryArgs)
      >
    ) => CsfMeta<
      TComponent,
      PropsOf<TComponent> & (TExtra["args"] extends object ? TExtra["args"] : StoryArgs)
    >
  }
}

function mergeParameters(base?: ViewerParameters, next?: ViewerParameters): ViewerParameters {
  if (!base && !next) {
    return {}
  }
  const merged: ViewerParameters = { ...base, ...next }
  if (base?.docs || next?.docs) {
    merged.docs = { ...base?.docs, ...next?.docs }
  }
  return merged
}

function mergeTags(...lists: ReadonlyArray<ReadonlyArray<string> | undefined>): ReadonlyArray<string> {
  const seen = new Set<string>()
  for (const list of lists) {
    if (!list) {
      continue
    }
    for (const tag of list) {
      seen.add(tag)
    }
  }
  return [...seen]
}

function createTargetElement<TComponent, TArgs>(component: TComponent, args: TArgs): ReactElement {
  const Target = component as ComponentType<TArgs>
  return createElement(Target as ComponentType<StoryArgs>, args as StoryArgs)
}

function renderComposed<TComponent, TArgs>(
  composed: ComposedStory<TComponent, TArgs>,
  overrideProps?: Partial<TArgs>
): ReactElement {
  const mergedArgs = { ...composed.args, ...overrideProps } as TArgs
  const context: StoryContext<TArgs> = {
    args: mergedArgs,
    parameters: composed.parameters,
    title: composed.title,
    name: composed.name,
    tags: composed.tags
  }

  const baseRender: StoryFn<TArgs> = (argsOverride) => {
    const finalArgs = argsOverride ? { ...mergedArgs, ...argsOverride } : mergedArgs
    if (composed.render) {
      return composed.render(finalArgs, { ...context, args: finalArgs })
    }
    if (composed.component) {
      return createTargetElement(composed.component, finalArgs)
    }
    return createElement("div", null, "Story has neither a component nor a render function.")
  }

  let wrapped: StoryFn<TArgs> = baseRender
  for (const decorator of composed.decorators) {
    const inner = wrapped
    wrapped = (argsOverride) => {
      const nextArgs = argsOverride ? { ...mergedArgs, ...argsOverride } : mergedArgs
      return decorator(() => inner(nextArgs), { ...context, args: nextArgs })
    }
  }

  return wrapped(mergedArgs)
}

function createStoryObject<TComponent, TArgs>(
  composed: ComposedStory<TComponent, TArgs>,
  input: StoryInput<TArgs>
): CsfStory<TComponent, TArgs> {
  const StoryComponent = (overrideProps?: Partial<TArgs>): ReactElement =>
    renderComposed(composed, overrideProps)

  const extend = (overrides: StoryInput<TArgs>): CsfStory<TComponent, TArgs> => {
    const nextComposed: ComposedStory<TComponent, TArgs> = {
      title: composed.title,
      name: overrides.name ?? composed.name,
      component: composed.component,
      args: { ...composed.args, ...overrides.args },
      decorators: [...(overrides.decorators ?? []), ...composed.decorators],
      parameters: mergeParameters(composed.parameters, overrides.parameters),
      tags: mergeTags(composed.tags, overrides.tags),
      render: overrides.render ?? composed.render,
      play: overrides.play ?? composed.play
    }
    return createStoryObject(nextComposed, overrides)
  }

  const run = async (canvasElement?: HTMLElement): Promise<void> => {
    if (!composed.play) {
      return
    }
    const target = canvasElement ?? document.body
    await composed.play({
      args: composed.args as TArgs,
      parameters: composed.parameters,
      title: composed.title,
      name: composed.name,
      tags: composed.tags,
      canvasElement: target
    })
  }

  return {
    [STORY_SYMBOL]: true,
    input,
    composed,
    Component: StoryComponent,
    extend,
    run
  }
}

export function definePreview<TPreviewArgs = StoryArgs>(
  previewInput: PreviewConfig<TPreviewArgs> = {}
): CsfPreview<TPreviewArgs> {
  const buildMeta = <TComponent, TArgs>(
    metaInput: MetaInput<TComponent, TArgs>
  ): CsfMeta<TComponent, TArgs> => {
    const story = (storyInput: StoryInput<TArgs> = {}): CsfStory<TComponent, TArgs> => {
      const previewDecorators: ReadonlyArray<Decorator<TArgs>> = (previewInput.decorators ?? []).map(
        (decorator) => (storyFn, context) =>
          decorator(() => storyFn(), {
            ...context,
            args: (previewInput.args ?? {}) as TPreviewArgs
          })
      )
      const metaDecorators = metaInput.decorators ?? []
      const storyDecorators = storyInput.decorators ?? []
      const previewArgs = (previewInput.args ?? {}) as Partial<TArgs>

      const composed: ComposedStory<TComponent, TArgs> = {
        title: metaInput.title,
        name: storyInput.name,
        component: metaInput.component,
        args: {
          ...previewArgs,
          ...metaInput.args,
          ...storyInput.args
        },
        decorators: [...storyDecorators, ...metaDecorators, ...previewDecorators],
        parameters: mergeParameters(
          mergeParameters(previewInput.parameters, metaInput.parameters),
          storyInput.parameters
        ),
        tags: mergeTags(previewInput.tags, metaInput.tags, storyInput.tags),
        render: storyInput.render ?? metaInput.render,
        play: storyInput.play
      }
      return createStoryObject(composed, storyInput)
    }

    return {
      [META_SYMBOL]: true,
      input: metaInput,
      story
    }
  }

  return {
    [PREVIEW_SYMBOL]: true,
    input: previewInput,
    meta: buildMeta,
    type: () => ({
      meta: buildMeta
    })
  }
}

export type AnyCsfStory = {
  readonly [STORY_SYMBOL]: true
  readonly composed: {
    readonly title?: string | undefined
    readonly name?: string | undefined
    readonly parameters: ViewerParameters
    readonly tags: ReadonlyArray<string>
  }
  readonly Component: () => ReactElement
  readonly run: (canvasElement?: HTMLElement) => Promise<void>
}

export type StoryModuleValue =
  | AnyCsfStory
  | Csf3StoryObject
  | Csf3StoryFn
  | Csf3MetaObject
  | { readonly [STORY_SYMBOL]?: false }
  | null
  | undefined

export type ViewerDecoratorContext = {
  args: StoryArgs
  parameters: ViewerParameters
  title?: string | undefined
  name?: string | undefined
  tags: ReadonlyArray<string>
}

export type ViewerDecorator = (story: () => ReactElement, context: ViewerDecoratorContext) => ReactElement

type Csf3StoryFn = (args: StoryArgs, context: ViewerDecoratorContext) => ReactElement

type Csf3StoryObject = {
  readonly [STORY_SYMBOL]?: false
  readonly name?: string
  readonly args?: StoryArgs
  readonly parameters?: ViewerParameters
  readonly decorators?: ReadonlyArray<ViewerDecorator>
  readonly tags?: ReadonlyArray<string>
  readonly render?: Csf3StoryFn
}

type Csf3MetaObject = {
  readonly [STORY_SYMBOL]?: false
  readonly title?: string
  readonly component?: ComponentType<StoryArgs>
  readonly args?: StoryArgs
  readonly parameters?: ViewerParameters
  readonly decorators?: ReadonlyArray<ViewerDecorator>
  readonly tags?: ReadonlyArray<string>
  readonly render?: Csf3StoryFn
}

export type ResolvedStory = {
  readonly Component: () => ReactElement
  readonly parameters: ViewerParameters
  readonly title?: string | undefined
  readonly name?: string | undefined
  readonly tags: ReadonlyArray<string>
}

function isCallableStory(value: StoryModuleValue): value is Csf3StoryFn {
  return Boolean(value && "call" in value && "apply" in value)
}

export function isCsfStory(candidate: StoryModuleValue): candidate is AnyCsfStory {
  return Boolean(
    candidate && !isCallableStory(candidate) && STORY_SYMBOL in candidate && candidate[STORY_SYMBOL]
  )
}

function wrapWithDecorators(
  baseRender: () => ReactElement,
  decorators: ReadonlyArray<ViewerDecorator>,
  context: ViewerDecoratorContext
): () => ReactElement {
  return decorators.reduce<() => ReactElement>(
    (inner, decorator) => () => decorator(inner, context),
    baseRender
  )
}

function isObjectRecord(value: StoryModuleValue): value is Csf3StoryObject | Csf3MetaObject {
  return Boolean(value && !isCallableStory(value) && !isCsfStory(value))
}

function resolveCsf3Object(
  storyObj: Csf3StoryObject,
  meta: Csf3MetaObject,
  exportName: string,
  globalDecorators: ReadonlyArray<ViewerDecorator>
): ResolvedStory {
  const args = { ...meta.args, ...storyObj.args }
  const parameters = mergeParameters(meta.parameters, storyObj.parameters)
  const tags = mergeTags(meta.tags, storyObj.tags)
  const name = storyObj.name ?? exportName
  const context: ViewerDecoratorContext = { args, parameters, title: meta.title, name, tags }
  const renderFn = storyObj.render ?? meta.render
  const baseRender = (): ReactElement => {
    if (renderFn) {
      return renderFn(args, context)
    }
    if (meta.component) {
      return createElement(meta.component, args)
    }
    return createElement("div", { "data-bench-empty": "true" }, "No component or render function provided.")
  }
  const decorators: Array<ViewerDecorator> = [
    ...(storyObj.decorators ?? []),
    ...(meta.decorators ?? []),
    ...globalDecorators
  ]
  return {
    Component: wrapWithDecorators(baseRender, decorators, context),
    parameters,
    title: meta.title,
    name,
    tags
  }
}

export function resolveStoryExport(
  mod: Record<string, StoryModuleValue>,
  exportName: string,
  globalDecorators: ReadonlyArray<ViewerDecorator> = []
): ResolvedStory | null {
  const exported = mod[exportName]
  if (!exported) {
    return null
  }

  if (isCsfStory(exported)) {
    const name = exported.composed.name ?? exportName
    const context: ViewerDecoratorContext = {
      args: {},
      parameters: exported.composed.parameters,
      title: exported.composed.title,
      name,
      tags: exported.composed.tags
    }
    const Component =
      globalDecorators.length > 0
        ? wrapWithDecorators(() => createElement(exported.Component), globalDecorators, context)
        : exported.Component
    return {
      Component,
      parameters: exported.composed.parameters,
      title: exported.composed.title,
      name,
      tags: exported.composed.tags
    }
  }

  const defaultExport = mod.default
  const meta: Csf3MetaObject = isObjectRecord(defaultExport) ? defaultExport : {}

  if (isCallableStory(exported)) {
    const parameters = meta.parameters ?? {}
    const tags = meta.tags ?? []
    const args = { ...meta.args }
    const context: ViewerDecoratorContext = { args, parameters, title: meta.title, name: exportName, tags }
    const decorators: Array<ViewerDecorator> = [...(meta.decorators ?? []), ...globalDecorators]
    return {
      Component: wrapWithDecorators(() => exported(args, context), decorators, context),
      parameters,
      title: meta.title,
      name: exportName,
      tags
    }
  }

  if (!isObjectRecord(exported)) {
    return null
  }

  return resolveCsf3Object(exported, meta, exportName, globalDecorators)
}

export type StoryRenderResult = ReactNode

export type PlaygroundTarget = {
  component: ComponentType<Record<string, unknown>>
  args: Record<string, unknown>
  decorators?: ReadonlyArray<ViewerDecorator> | undefined
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

type RawRenderFn = (args: Record<string, unknown>, context: StoryContext<Record<string, unknown>>) => ReactElement

type PreferredStoryInfo = {
  args: Record<string, unknown>
  render?: RawRenderFn | undefined
  decorators?: ReadonlyArray<ViewerDecorator> | undefined
  title?: string | undefined
  name?: string | undefined
  parameters?: Record<string, unknown> | undefined
  tags?: ReadonlyArray<string> | undefined
}

function asDecorators(value: unknown): ReadonlyArray<ViewerDecorator> {
  if (typeof value === "function") {
    return [value as ViewerDecorator]
  }
  if (Array.isArray(value)) {
    return value.filter((item): item is ViewerDecorator => typeof item === "function")
  }
  return []
}

function firstStoryInfo(mod: Record<string, StoryModuleValue>): PreferredStoryInfo {
  const entries = Object.entries(mod).filter(([key]) => key !== "default")
  const preferred =
    entries.find(([key]) => /^(?:default|overview)$/i.test(key)) ?? entries[0]
  if (!preferred) {
    return { args: {} }
  }
  const [exportName, rawValue] = preferred
  const value: unknown = rawValue
  if (isPlainRecord(value)) {
    const composed = value.composed
    if (isPlainRecord(composed)) {
      return {
        args: isPlainRecord(composed.args) ? { ...composed.args } : {},
        render: typeof composed.render === "function" ? (composed.render as RawRenderFn) : undefined,
        decorators: asDecorators(composed.decorators),
        title: typeof composed.title === "string" ? composed.title : undefined,
        name: typeof composed.name === "string" ? composed.name : exportName,
        parameters: isPlainRecord(composed.parameters) ? composed.parameters : undefined,
        tags: Array.isArray(composed.tags) ? (composed.tags as ReadonlyArray<string>) : undefined
      }
    }
    return {
      args: isPlainRecord(value.args) ? { ...value.args } : {},
      render: typeof value.render === "function" ? (value.render as RawRenderFn) : undefined,
      decorators: asDecorators(value.decorators),
      name: typeof value.name === "string" ? value.name : exportName
    }
  }
  return { args: {} }
}

/** The component a story file's meta names, with the meta/default-story args as its starting props, for bench's live playground. */
export function resolvePlaygroundTarget(mod: Record<string, StoryModuleValue>): PlaygroundTarget | null {
  const rawMeta: unknown = mod.default
  if (!isPlainRecord(rawMeta)) {
    return null
  }
  const meta: Record<string, unknown> =
    META_SYMBOL in rawMeta && isPlainRecord(rawMeta.input) ? rawMeta.input : rawMeta
  const component: unknown = meta.component
  if (typeof component !== "function") {
    return null
  }
  const metaArgs = isPlainRecord(meta.args) ? meta.args : {}
  const story = firstStoryInfo(mod)
  const mergedArgs = { ...metaArgs, ...story.args }
  const metaDecorators = asDecorators(meta.decorators)
  const storyDecorators = story.decorators ?? []
  const combinedDecorators = [...new Set([...storyDecorators, ...metaDecorators])]
  const renderFn =
    story.render ??
    (typeof meta.render === "function" ? (meta.render as RawRenderFn) : undefined)

  // When a story supplies a custom `render(args)` (e.g. wrapping children/icons/slots for compound blocks),
  // use it so Playground renders a real preview and live prop controls still flow through `args`.
  if (renderFn && (renderFn.length >= 1 || mergedArgs.children === undefined)) {
    const title = story.title ?? (typeof meta.title === "string" ? meta.title : "")
    const name = story.name ?? "Default"
    const parameters = story.parameters ?? {}
    const tags = story.tags ?? []
    const RenderWrapper: ComponentType<Record<string, unknown>> = (liveArgs) =>
      renderFn(liveArgs, { args: liveArgs, parameters, title, name, tags })
    return {
      component: RenderWrapper,
      args: mergedArgs,
      ...(combinedDecorators.length > 0 ? { decorators: combinedDecorators } : {})
    }
  }

  return {
    component: component as ComponentType<Record<string, unknown>>,
    args: mergedArgs,
    ...(combinedDecorators.length > 0 ? { decorators: combinedDecorators } : {})
  }
}
