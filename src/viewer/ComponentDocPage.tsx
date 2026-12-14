import {
  Component,
  createContext,
  createElement,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState
} from "react"
import type { ComponentType, ErrorInfo, ReactElement, ReactNode } from "react"
import { Button } from "@ui-sdk/react/button"
import { resolvePlaygroundTarget, resolveStoryExport } from "../csf.ts"
import type { PlaygroundTarget, ResolvedStory, StoryModuleValue, ViewerDecorator } from "../csf.ts"
import type { ComponentEntry, StoryEntry } from "../manifest.ts"
import type { ViewerPage } from "./pages.ts"
import { cx } from "./parts.tsx"
import { CompositionTree } from "./CompositionTree.tsx"
import { Playground } from "./Playground.tsx"

export function componentRouteSlug(component: ComponentEntry): string {
  return component.title
    .trim()
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replaceAll(/[^a-zA-Z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .toLowerCase()
}

export type SplitComponentTitle = {
  category: string
  label: string
}

export function splitComponentTitle(title: string): SplitComponentTitle {
  const parts = title
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean)
  if (parts.length <= 1) {
    return { category: "Components", label: parts[0] ?? title }
  }
  return {
    category: parts.slice(0, -1).join(" / "),
    label: parts.at(-1) ?? title
  }
}

type StateBoundaryProps = {
  storyId: string
  children: ReactNode
}

type StateBoundaryState = {
  error: string | null
}

class StateErrorBoundary extends Component<StateBoundaryProps, StateBoundaryState> {
  override state: StateBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): StateBoundaryState {
    return { error: error.message || String(error) }
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo): void {}

  override render(): ReactNode {
    if (this.state.error) {
      return (
        <pre role="alert" className="bench-error">
          {this.state.error}
        </pre>
      )
    }
    return this.props.children
  }
}

type ResolvedStateItem = {
  entry: StoryEntry
  resolved: ResolvedStory | null
}

type LoadedComponentPage =
  | { kind: "loading"; slug: string }
  | { kind: "error"; slug: string; message: string }
  | { kind: "ready"; slug: string; component: ComponentEntry; states: ReadonlyArray<ResolvedStateItem> }

const componentModuleCache = new Map<string, Record<string, StoryModuleValue>>()

function resolveStatesFromModule(
  component: ComponentEntry,
  mod: Record<string, StoryModuleValue>,
  decorators?: ReadonlyArray<ViewerDecorator>
): ReadonlyArray<ResolvedStateItem> {
  return component.stories.map((entry) => ({
    entry,
    resolved: resolveStoryExport(mod, entry.exportName, decorators)
  }))
}

function resolveCachedPage(
  component: ComponentEntry,
  decorators?: ReadonlyArray<ViewerDecorator>
): Exclude<LoadedComponentPage, { kind: "loading" }> | null {
  const cached = componentModuleCache.get(component.storyFile)
  if (!cached) {
    return null
  }
  return {
    kind: "ready",
    slug: componentRouteSlug(component),
    component,
    states: resolveStatesFromModule(component, cached, decorators)
  }
}

function DocHeader({
  eyebrow,
  sourceLabel,
  title,
  lead,
  children
}: {
  eyebrow?: string | undefined
  sourceLabel?: string | undefined
  title: string
  lead?: string | undefined
  children?: ReactNode
}) {
  return (
    <header className="bench-doc-header">
      {eyebrow || sourceLabel ? (
        <div className="bench-eyebrow-row">
          {eyebrow ? <p className="bench-eyebrow">{eyebrow}</p> : null}
          {sourceLabel ? (
            <span className="bench-source-badge" data-composed="true">
              {sourceLabel}
            </span>
          ) : null}
        </div>
      ) : null}
      <h1 className="bench-doc-title">{title}</h1>
      {lead ? <p className="bench-lead">{lead}</p> : null}
      {children}
    </header>
  )
}

function StateRow({
  item,
  theme
}: {
  item: ResolvedStateItem
  theme: "system" | "light" | "dark"
}): ReactElement {
  const isolatedHref = `/story/${encodeURIComponent(item.entry.id)}${theme === "system" ? "" : `?theme=${theme}`}`
  const layout = item.resolved?.parameters.layout ?? "padded"
  return (
    <div id={item.entry.id} className="bench-story-card">
      <div className="bench-story-card-header">
        <span className="bench-label">{item.entry.name}</span>
        <Button render={<a href={isolatedHref} target="_blank" rel="noreferrer" />} data-variant="link">
          Open alone
        </Button>
      </div>
      <div
        className={cx(
          "bench-row-stage",
          layout === "centered" && "bench-row-stage-centered",
          layout === "fullscreen" && "bench-row-stage-fullscreen"
        )}
        data-bench-stage=""
      >
        {item.resolved ? (
          <StateErrorBoundary key={item.entry.id} storyId={item.entry.id}>
            <item.resolved.Component />
          </StateErrorBoundary>
        ) : (
          <span className="bench-muted">
            This export isn&apos;t a story bench can draw: {item.entry.exportName}
          </span>
        )}
      </div>
    </div>
  )
}

function StateRows({
  states,
  theme
}: {
  states: ReadonlyArray<ResolvedStateItem>
  theme: "system" | "light" | "dark"
}) {
  return (
    <section aria-label="Stories" className="bench-story-list">
      {states.map((item) => (
        <StateRow key={item.entry.id} item={item} theme={theme} />
      ))}
    </section>
  )
}

export type MdxPlaygroundProps = {
  args?: Record<string, unknown> | undefined
  controls?: ReadonlyArray<string> | undefined
  exclude?: ReadonlyArray<string> | undefined
  showState?: boolean | undefined
  children?: ReactNode
}

export type MdxComponents = {
  Playground: (props: MdxPlaygroundProps) => ReactElement | null
  Story: (props: { id: string }) => ReactElement
  h1: (props: { children?: ReactNode }) => ReactElement
  h2: (props: { children?: ReactNode }) => ReactElement
  Do: (props: ExampleProps) => ReactElement
  Dont: (props: ExampleProps) => ReactElement
  Example: (props: { children?: ReactNode }) => ReactElement
}

type ExampleProps = { caption: string; children?: ReactNode }

// A good or bad example: the live JSX drawn on the page, a green or red rule, the caption, then its code.
function Verdict({ kind, caption, children }: ExampleProps & { kind: "do" | "dont" }): ReactElement {
  return (
    <figure className="bench-verdict" data-bench-verdict={kind}>
      <figcaption className="bench-verdict-caption">
        <strong>{kind === "do" ? "Do" : "Don’t"}</strong> {caption}
      </figcaption>
      {children}
    </figure>
  )
}

function Example({
  children,
  decorators
}: {
  children?: ReactNode
  decorators: ReadonlyArray<ViewerDecorator>
}): ReactElement {
  const drawn = decorators.reduce<() => ReactElement>(
    (inner, decorator) => () => decorator(inner, { args: {}, parameters: {}, tags: [] }),
    () => <>{children}</>
  )
  return (
    <div className="bench-verdict-stage" data-bench-stage="">
      <StateErrorBoundary storyId="example">{drawn()}</StateErrorBoundary>
    </div>
  )
}
type MdxContent = ComponentType<{ components?: MdxComponents }>
export type DocModuleLoader = () => Promise<{ default: MdxContent }>

const docModuleCache = new Map<string, MdxContent>()

function StoryEmbed({ id, states }: { id: string; states: ReadonlyArray<ResolvedStateItem> }): ReactElement {
  const item = states.find((state) => state.entry.id === id)
  const story = item?.resolved
  if (!item) {
    return (
      <pre role="alert" className="bench-error">
        No story with id {id}
      </pre>
    )
  }
  const wide = story?.parameters.layout === "fullscreen"
  return (
    <figure className={cx("bench-embed", wide && "bench-embed-wide")} data-bench-story-embed={id}>
      {story ? (
        <StateErrorBoundary storyId={id}>
          <div className="bench-embed-stage" data-bench-stage="">
            <story.Component />
          </div>
        </StateErrorBoundary>
      ) : (
        <span className="bench-muted">
          This export isn&apos;t a story bench can draw: {item.entry.exportName}
        </span>
      )}
    </figure>
  )
}

// Bench renders the linked component file tree inside ## Composition and the extracted props table inside ## API Reference.
function MdxH2({ children }: { children?: ReactNode }): ReactElement {
  const ctx = useContext(DocPageContext)
  if (ctx && children === "Composition") {
    return (
      <>
        <h2>{children}</h2>
        <CompositionTree
          rootName={ctx.component.name}
          currentSlug={ctx.slug}
          nodes={ctx.component.composition ?? []}
          components={ctx.components}
        />
      </>
    )
  }
  if (ctx && children === "API Reference") {
    return (
      <>
        <h2>{children}</h2>
        <ComponentPropsTable entries={ctx.props} />
      </>
    )
  }
  return <h2>{children}</h2>
}

function ComponentPropsTable({ entries }: { entries: ComponentEntry["props"] }): ReactElement | null {
  if (entries.length === 0) {
    return null
  }
  return (
    <section className="bench-section" aria-label="Props">
      <div className="bench-table-wrap">
        <table className="bench-table">
          <thead>
            <tr>
              <th scope="col">Prop</th>
              <th scope="col">Type</th>
              <th scope="col">Required</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((prop) => (
              <tr key={prop.name}>
                <td>
                  <code>{prop.name}</code>
                </td>
                <td>
                  <code className="bench-muted">{prop.type}</code>
                </td>
                <td className="bench-muted">{prop.required ? "Yes" : "No"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export function PageDoc({ page }: { page: ViewerPage }): ReactElement {
  return (
    <article data-bench-page={page.slug} data-bench-chrome="" className="bench-doc">
      <DocHeader eyebrow={page.group} title={page.title} lead={page.lead} />
      <div className="bench-doc-body">
        <page.Body />
      </div>
    </article>
  )
}

type DocPageContextValue = {
  readonly component: ComponentEntry
  readonly slug: string
  readonly components: ReadonlyArray<ComponentEntry>
  readonly states: ReadonlyArray<ResolvedStateItem>
  readonly props: ComponentEntry["props"]
  readonly decorators: ReadonlyArray<ViewerDecorator>
  readonly playgroundTarget: PlaygroundTarget | null
  readonly hasExplicitPlayground: boolean
  readonly registerExplicitPlayground: () => void
}

const EMPTY_DECORATORS: ReadonlyArray<ViewerDecorator> = []
const EMPTY_COMPONENTS: ReadonlyArray<ComponentEntry> = []
const DocPageContext = createContext<DocPageContextValue | null>(null)

function MdxStory({ id }: { id: string }): ReactElement {
  const ctx = useContext(DocPageContext)
  if (!ctx) return <></>
  return <StoryEmbed id={id} states={ctx.states} />
}

function MdxDo(props: ExampleProps): ReactElement {
  return <Verdict kind="do" {...props} />
}

function MdxDont(props: ExampleProps): ReactElement {
  return <Verdict kind="dont" {...props} />
}

function MdxExample({ children }: { children?: ReactNode }): ReactElement {
  const ctx = useContext(DocPageContext)
  return <Example decorators={ctx?.decorators ?? EMPTY_DECORATORS}>{children}</Example>
}

function resolveMdxPlaygroundTarget(
  fallback: PlaygroundTarget | null,
  args: Record<string, unknown> | undefined,
  children: ReactNode
): PlaygroundTarget | null {
  if (isValidElement(children) && typeof children.type !== "string") {
    const childProps =
      children.props && typeof children.props === "object"
        ? (children.props as Record<string, unknown>)
        : {}
    return {
      component: children.type as ComponentType<Record<string, unknown>>,
      args: args ? { ...childProps, ...args } : { ...childProps }
    }
  }
  if (!fallback) {
    return null
  }
  return args ? { component: fallback.component, args: { ...fallback.args, ...args } } : fallback
}

function MdxPlayground({
  args,
  controls,
  exclude,
  showState,
  children
}: MdxPlaygroundProps): ReactElement | null {
  const ctx = useContext(DocPageContext)
  useLayoutEffect(() => {
    ctx?.registerExplicitPlayground()
  }, [ctx])
  if (!ctx) {
    return null
  }
  const target = resolveMdxPlaygroundTarget(ctx.playgroundTarget, args, children)
  return (
    <Playground
      target={target}
      props={ctx.props}
      decorators={ctx.decorators}
      controls={controls}
      exclude={exclude}
      showState={showState}
    />
  )
}

function MdxH1({ children }: { children?: ReactNode }): ReactElement {
  const ctx = useContext(DocPageContext)
  return (
    <>
      <h1>{children}</h1>
      {ctx && !ctx.hasExplicitPlayground ? (
        <Playground target={ctx.playgroundTarget} props={ctx.props} decorators={ctx.decorators} />
      ) : null}
    </>
  )
}

const MDX_COMPONENTS = {
  Playground: MdxPlayground,
  Story: MdxStory,
  Do: MdxDo,
  Dont: MdxDont,
  Example: MdxExample,
  h1: MdxH1,
  h2: MdxH2
}

function isExampleCategory(title: string): boolean {
  const { category } = splitComponentTitle(title)
  return category === "Examples" || category.startsWith("Examples / ")
}

function ExampleStandalonePage({
  slug,
  states
}: {
  slug: string
  states: ReadonlyArray<ResolvedStateItem>
}): ReactElement {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const active =
    states.find((item) => item.entry.id === selectedId) ?? states[0] ?? null

  return (
    <div data-bench-example-page={slug} className="bench-example-standalone">
      {states.length > 1 ? (
        <div
          data-bench-chrome=""
          role="tablist"
          aria-label="Example views"
          className="bench-example-switcher"
        >
          {states.map((item) => {
            const isSelected = active?.entry.id === item.entry.id
            return (
              <button
                key={item.entry.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                data-selected={isSelected ? "true" : undefined}
                className="bench-example-tab"
                onClick={() => setSelectedId(item.entry.id)}
              >
                {item.entry.name}
              </button>
            )
          })}
        </div>
      ) : null}
      <div data-bench-stage="true" className="bench-example-stage">
        {active?.resolved ? (
          <StateErrorBoundary key={active.entry.id} storyId={active.entry.id}>
            {createElement(active.resolved.Component)}
          </StateErrorBoundary>
        ) : (
          <div className="bench-status">
            <span className="bench-muted">No story exported for this example.</span>
          </div>
        )}
      </div>
    </div>
  )
}

export function ComponentDocPage({
  component,
  components = EMPTY_COMPONENTS,
  storyLoader,
  decorators,
  theme,
  packageName,
  docLoader
}: {
  component: ComponentEntry
  components?: ReadonlyArray<ComponentEntry> | undefined
  storyLoader: (() => Promise<Record<string, StoryModuleValue>>) | undefined
  decorators?: ReadonlyArray<ViewerDecorator> | undefined
  theme: "system" | "light" | "dark"
  packageName?: string | undefined
  docLoader?: DocModuleLoader | undefined
}): ReactElement {
  const slug = componentRouteSlug(component)
  const isExample = isExampleCategory(component.title)
  const effectiveDocLoader = isExample ? undefined : docLoader
  const [explicitPlaygroundSlug, setExplicitPlaygroundSlug] = useState<string | null>(null)
  const registerExplicitPlayground = useCallback(() => {
    setExplicitPlaygroundSlug(slug)
  }, [slug])
  const [docState, setDocState] = useState<
    { file: string; Content: MdxContent } | { file: string; error: string } | null
  >(null)

  useEffect(() => {
    let active = true
    if (!effectiveDocLoader || docModuleCache.has(component.storyFile)) {
      return () => {
        active = false
      }
    }
    effectiveDocLoader()
      .then((mod) => {
        docModuleCache.set(component.storyFile, mod.default)
        if (active) {
          setDocState({ file: component.storyFile, Content: mod.default })
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setDocState({
            file: component.storyFile,
            error: cause instanceof Error ? cause.message : String(cause)
          })
        }
      })
    return () => {
      active = false
    }
  }, [component.storyFile, effectiveDocLoader])

  const cachedDoc = docModuleCache.get(component.storyFile)
  const docError = docState?.file === component.storyFile && "error" in docState ? docState.error : undefined
  const DocContent =
    cachedDoc ??
    (docState?.file === component.storyFile && "Content" in docState ? docState.Content : undefined)
  const [loaded, setLoaded] = useState<LoadedComponentPage>(
    () => resolveCachedPage(component, decorators) ?? { kind: "loading", slug }
  )

  useEffect(() => {
    let active = true
    if (!storyLoader) {
      queueMicrotask(() => {
        if (active) {
          setLoaded({ kind: "error", slug, message: `No loader registered for ${component.storyFile}` })
        }
      })
      return () => {
        active = false
      }
    }

    const cached = resolveCachedPage(component, decorators)
    if (cached) {
      queueMicrotask(() => {
        if (active) {
          setLoaded(cached)
        }
      })
      return () => {
        active = false
      }
    }

    storyLoader()
      .then((mod) => {
        componentModuleCache.set(component.storyFile, mod)
        if (!active) {
          return
        }
        setLoaded({
          kind: "ready",
          slug,
          component,
          states: resolveStatesFromModule(component, mod, decorators)
        })
      })
      .catch((cause: unknown) => {
        if (!active) {
          return
        }
        const message = cause instanceof Error ? cause.message : String(cause)
        setLoaded({ kind: "error", slug, message })
      })

    return () => {
      active = false
    }
  }, [component, decorators, slug, storyLoader])

  const activePage = loaded.slug === slug ? loaded : (resolveCachedPage(component, decorators) ?? loaded)
  const { category, label } = splitComponentTitle(
    activePage.kind === "ready" ? activePage.component.title : component.title
  )
  const activeComponent = activePage.kind === "ready" ? activePage.component : component
  const specifier =
    activeComponent.source?.package ??
    packageName ??
    (activeComponent.componentFile
      ? `./${activeComponent.componentFile.replace(/\.[jt]sx?$/, "")}`
      : undefined)
  const importLine = specifier
    ? activeComponent.componentFile
      ? `import { ${activeComponent.name} } from "${specifier}";`
      : `import "${specifier}";`
    : null

  const loadedModule = componentModuleCache.get(component.storyFile)
  const playgroundTarget = loadedModule ? resolvePlaygroundTarget(loadedModule) : null
  const activeStates = activePage.kind === "ready" ? activePage.states : undefined
  const activeProps = activePage.kind === "ready" ? activePage.component.props : undefined
  const docCtx = useMemo<DocPageContextValue | null>(() => {
    if (!activeStates || !activeProps) return null
    return {
      component: activeComponent,
      slug,
      components,
      states: activeStates,
      props: activeProps,
      decorators: decorators ?? EMPTY_DECORATORS,
      playgroundTarget,
      hasExplicitPlayground: explicitPlaygroundSlug === slug,
      registerExplicitPlayground
    }
  }, [
    activeComponent,
    slug,
    components,
    activeStates,
    activeProps,
    decorators,
    playgroundTarget,
    explicitPlaygroundSlug,
    registerExplicitPlayground
  ])

  if (activePage.kind === "loading" || (effectiveDocLoader && !DocContent && !docError)) {
    return (
      <div data-bench-loading="true" data-bench-chrome="" className="bench-doc bench-status">
        <span className="bench-muted">Loading…</span>
      </div>
    )
  }

  if (activePage.kind === "error") {
    return (
      <div data-bench-chrome="" className="bench-doc bench-status">
        <pre role="alert" className="bench-error">
          {activePage.message}
        </pre>
      </div>
    )
  }

  if (isExample) {
    return <ExampleStandalonePage slug={slug} states={activePage.states} />
  }

  if (docError) {
    return (
      <div data-bench-chrome="" className="bench-doc bench-status">
        <pre role="alert" className="bench-error">
          {docError}
        </pre>
      </div>
    )
  }

  if (DocContent && docCtx) {
    return (
      <article data-bench-component-page={slug} data-bench-chrome="" className="bench-doc bench-mdx">
        <div className="bench-eyebrow-row">
          <p className="bench-eyebrow">{category}</p>
          {activeComponent.source ? (
            <span className="bench-source-badge" data-composed="true">
              {activeComponent.source.label}
            </span>
          ) : null}
        </div>
        <DocPageContext.Provider value={docCtx}>
          {createElement(DocContent, { components: MDX_COMPONENTS })}
        </DocPageContext.Provider>
      </article>
    )
  }

  return (
    <article data-bench-component-page={slug} data-bench-chrome="" className="bench-doc">
      <DocHeader eyebrow={category} sourceLabel={activeComponent.source?.label} title={label}>
        {importLine ? (
          <pre className="bench-import">
            <code>{importLine}</code>
          </pre>
        ) : null}
      </DocHeader>
      <div className="bench-doc-body">
        {playgroundTarget && activeComponent.props.length > 0 ? (
          <Playground
            target={playgroundTarget}
            props={activeComponent.props}
            decorators={decorators ?? EMPTY_DECORATORS}
          />
        ) : null}
        <StateRows states={activePage.states} theme={theme} />
        {activeComponent.composition && activeComponent.composition.length > 0 ? (
          <CompositionTree
            rootName={activeComponent.name}
            currentSlug={slug}
            nodes={activeComponent.composition}
            components={components}
          />
        ) : null}
        <ComponentPropsTable entries={activeComponent.props} />
      </div>
    </article>
  )
}
