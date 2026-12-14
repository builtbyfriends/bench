import { Component, useCallback, useEffect, useRef, useState } from "react"
import type { ErrorInfo, ReactElement, ReactNode, RefObject } from "react"
import { Button } from "@ui-sdk/react/button"
import { Input } from "@ui-sdk/react/input"
import { Listbox, ListboxItem } from "@ui-sdk/react/listbox"
import { Resizable, ResizableHandle, ResizablePanel } from "@ui-sdk/react/resizable"
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem
} from "@ui-sdk/react/segmented-control"
import { z } from "zod"
import type { ChangedComponentDiff, ChangedReviewPayload } from "../changed.ts"
import { resolveStoryExport } from "../csf.ts"
import type { ResolvedStory, StoryLayout, StoryModuleValue, ViewerDecorator } from "../csf.ts"
import type { ComponentEntry, ComponentManifest, StoryEntry } from "../manifest.ts"
import { ComponentDocPage, PageDoc, componentRouteSlug, splitComponentTitle } from "./ComponentDocPage.tsx"
import type { DocModuleLoader } from "./ComponentDocPage.tsx"
import { connectBenchWebMcp } from "./agent.ts"
import type { benchAgent } from "./agent.ts"
import type { ViewerPage } from "./pages.ts"
import { Icon, cx } from "./parts.tsx"
import "./viewer.css"

export type ViewerTheme = "system" | "light" | "dark"

export type StoryModuleExport = StoryModuleValue
export type StoryModuleLoader = () => Promise<Record<string, StoryModuleExport>>

export type ViewerRegistry = {
  title: string
  manifest: ComponentManifest
  storyLoaders: Record<string, StoryModuleLoader>
  docLoaders: Record<string, DocModuleLoader>
}

export type ViewerRuntimeState = {
  status: "loading" | "ready" | "error"
  storyId: string
  error?: string
}

declare global {
  interface Window {
    __BENCH_STATE__?: ViewerRuntimeState
    __BENCH_AGENT__?: typeof benchAgent
  }
}

const themeSchema = z.enum(["system", "light", "dark"])
const viewportSchema = z.enum(["auto", "desktop", "mobile"])
const themeMessageSchema = z.object({
  type: z.literal("bench:set-theme"),
  theme: themeSchema
})
const selectStoryMessageSchema = z.object({
  type: z.literal("bench:select-story"),
  storyId: z.string(),
  theme: themeSchema.optional()
})
const selectComponentMessageSchema = z.object({
  type: z.literal("bench:select-component"),
  componentSlug: z.string(),
  theme: themeSchema.optional()
})
const selectPageMessageSchema = z.object({
  type: z.literal("bench:select-page"),
  pageSlug: z.string(),
  theme: themeSchema.optional()
})
const overflowMessageSchema = z.object({
  type: z.literal("bench:overflow"),
  scrollWidth: z.number()
})

const SIDEBAR_WIDTH = 248
const MIN_FIT_WIDTH = 900

type ViewportPreset = z.infer<typeof viewportSchema>

type DocTarget = { kind: "component" | "page"; slug: string }

type ParsedRoute = {
  mode: "isolated" | "doc" | "shell"
  storyId: string | null
  target: DocTarget | null
  theme: ViewerTheme
}

function publishState(state: ViewerRuntimeState): void {
  window.__BENCH_STATE__ = state
}

function applyDocumentTheme(theme: ViewerTheme): void {
  if (theme === "system") {
    delete document.documentElement.dataset.theme
  } else {
    document.documentElement.dataset.theme = theme
  }
}

function parseRoute(location: Location): ParsedRoute {
  const params = new URLSearchParams(location.search)
  const parsedTheme = themeSchema.safeParse(params.get("theme"))
  const theme: ViewerTheme = parsedTheme.success ? parsedTheme.data : "system"
  const isolatedMatch = /^\/story\/([^/]+)\/?$/.exec(location.pathname)
  if (isolatedMatch?.[1]) {
    return { mode: "isolated", storyId: decodeURIComponent(isolatedMatch[1]), target: null, theme }
  }
  const docMatch = /^\/(component|page)\/([^/]+)\/?$/.exec(location.pathname)
  if (docMatch?.[1] && docMatch[2]) {
    const kind = docMatch[1] === "page" ? "page" : "component"
    return { mode: "doc", storyId: null, target: { kind, slug: decodeURIComponent(docMatch[2]) }, theme }
  }
  const pageSlug = params.get("page")
  const componentSlug = params.get("component")
  const target: DocTarget | null = pageSlug
    ? { kind: "page", slug: pageSlug }
    : componentSlug
      ? { kind: "component", slug: componentSlug }
      : null
  return { mode: "shell", storyId: params.get("story"), target, theme }
}

type BoundaryProps = {
  storyId: string
  onError: (message: string) => void
  children: ReactNode
}

type BoundaryState = {
  error: string | null
}

class StoryErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error: error.message || String(error) }
  }

  override componentDidCatch(error: Error, _info: ErrorInfo): void {
    const message = error.stack ?? error.message
    this.props.onError(message)
  }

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

type LoadedStoryState =
  | { kind: "loading"; storyId: string }
  | { kind: "missing"; storyId: string; message: string }
  | { kind: "error"; storyId: string; message: string }
  | { kind: "ready"; storyId: string; story: ResolvedStory; entry: StoryEntry }

const loadedStoryModules = new Map<string, Record<string, StoryModuleExport>>()

function resolveFromCache(
  storyId: string,
  registry: ViewerRegistry,
  decorators?: ReadonlyArray<ViewerDecorator>
): Exclude<LoadedStoryState, { kind: "loading" }> | null {
  const entry = registry.manifest.stories.find((item) => item.id === storyId)
  if (!entry) {
    return null
  }
  const cachedMod = loadedStoryModules.get(entry.filePath)
  if (!cachedMod) {
    return null
  }
  const resolved = resolveStoryExport(cachedMod, entry.exportName, decorators)
  if (!resolved) {
    return {
      kind: "error",
      storyId,
      message: `Export "${entry.exportName}" in ${entry.filePath} is not a supported CSF story.`
    }
  }
  return { kind: "ready", storyId, story: resolved, entry }
}

function StoryCanvas({
  storyId,
  registry,
  decorators,
  defaultLayout
}: {
  storyId: string
  registry: ViewerRegistry
  decorators?: ReadonlyArray<ViewerDecorator> | undefined
  defaultLayout?: StoryLayout | undefined
}): ReactElement {
  const [loaded, setLoaded] = useState<LoadedStoryState>(
    () => resolveFromCache(storyId, registry, decorators) ?? { kind: "loading", storyId }
  )

  useEffect(() => {
    let active = true
    const entry = registry.manifest.stories.find((item) => item.id === storyId)
    const loader = entry ? registry.storyLoaders[entry.filePath] : undefined

    if (!entry || !loader) {
      const message = entry ? `No loader registered for ${entry.filePath}` : `Story not found: ${storyId}`
      publishState({ status: "error", storyId, error: message })
      queueMicrotask(() => {
        if (active) {
          setLoaded({ kind: "missing", storyId, message })
        }
      })
      return () => {
        active = false
      }
    }

    const cached = resolveFromCache(storyId, registry, decorators)
    if (cached) {
      publishState(
        cached.kind === "ready"
          ? { status: "ready", storyId }
          : { status: "error", storyId, error: cached.message }
      )
      queueMicrotask(() => {
        if (active) {
          setLoaded(cached)
        }
      })
      return () => {
        active = false
      }
    }

    publishState({ status: "loading", storyId })

    loader()
      .then((mod) => {
        loadedStoryModules.set(entry.filePath, mod)
        if (!active) {
          return
        }
        const resolved = resolveStoryExport(mod, entry.exportName, decorators)
        if (!resolved) {
          const message = `Export "${entry.exportName}" in ${entry.filePath} is not a supported CSF story.`
          publishState({ status: "error", storyId, error: message })
          setLoaded({ kind: "error", storyId, message })
          return
        }
        publishState({ status: "ready", storyId })
        setLoaded({ kind: "ready", storyId, story: resolved, entry })
      })
      .catch((cause: unknown) => {
        if (!active) {
          return
        }
        const message = cause instanceof Error ? cause.message : String(cause)
        publishState({ status: "error", storyId, error: message })
        setLoaded({ kind: "error", storyId, message })
      })

    return () => {
      active = false
    }
  }, [storyId, registry, decorators])

  const activeState =
    loaded.storyId === storyId ? loaded : (resolveFromCache(storyId, registry, decorators) ?? loaded)

  if (activeState.kind === "loading") {
    return (
      <div data-bench-loading="true" className="bench-status">
        <span className="bench-muted">Loading…</span>
      </div>
    )
  }

  if (activeState.kind === "missing" || activeState.kind === "error") {
    return (
      <div className="bench-status">
        <pre role="alert" className="bench-error">
          {activeState.message}
        </pre>
      </div>
    )
  }

  const layout = activeState.story.parameters.layout ?? defaultLayout ?? "padded"
  const StoryComponent = activeState.story.Component

  return (
    <div
      data-bench-story-root={activeState.storyId}
      data-bench-stage=""
      className={cx(
        "bench-story",
        layout === "fullscreen" && "bench-story-fullscreen",
        layout === "centered" && "bench-story-centered"
      )}
    >
      <StoryErrorBoundary
        key={activeState.storyId}
        storyId={activeState.storyId}
        onError={(message) => publishState({ status: "error", storyId: activeState.storyId, error: message })}
      >
        <StoryComponent />
      </StoryErrorBoundary>
    </div>
  )
}

type NavAction = "next-story" | "prev-story" | "next-group" | "prev-group" | "focus-search" | "blur-search"

function isEditableElement(target: EventTarget | null): boolean {
  if (!target || !("tagName" in target)) {
    return false
  }
  const tag = String(target.tagName).toUpperCase()
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true
  }
  return "isContentEditable" in target && Boolean(target.isContentEditable)
}

const NAV_KEYS = new Map<string, NavAction>([
  ["ArrowDown", "next-story"],
  ["j", "next-story"],
  ["ArrowUp", "prev-story"],
  ["k", "prev-story"],
  ["ArrowRight", "next-group"],
  ["l", "next-group"],
  ["ArrowLeft", "prev-group"],
  ["h", "prev-group"],
  ["/", "focus-search"]
])

const EDITABLE_NAV_KEYS = new Map<string, NavAction>([
  ["Escape", "blur-search"],
  ["ArrowDown", "next-story"],
  ["ArrowUp", "prev-story"]
])

function resolveNavAction(event: KeyboardEvent, inEditable: boolean): NavAction | null {
  if (event.metaKey || event.ctrlKey || event.altKey) {
    return null
  }
  return (inEditable ? EDITABLE_NAV_KEYS : NAV_KEYS).get(event.key) ?? null
}

type NavItem = DocTarget & {
  key: string
  label: string
  icon?: ViewerPage["icon"]
  sourceLabel?: string | undefined
}

type SidebarGroupEntry = {
  category: string
  items: ReadonlyArray<NavItem>
}

function targetKey(target: DocTarget): string {
  return `${target.kind}:${target.slug}`
}

const LAYER_ORDER = new Map<string, number>([
  ["Tokens", 0],
  ["Primitives", 1],
  ["Components", 2],
  ["Blocks", 3],
  ["Examples", 4]
])

function layerRank(category: string): number {
  const top = category.split(" / ")[0]?.trim() ?? category
  return LAYER_ORDER.get(top) ?? 99
}

function groupNavItems(
  pages: ReadonlyArray<ViewerPage>,
  components: ReadonlyArray<ComponentEntry>
): ReadonlyArray<SidebarGroupEntry> {
  const groups = new Map<string, Array<NavItem>>()
  const add = (category: string, item: NavItem) => {
    const list = groups.get(category) ?? []
    list.push(item)
    groups.set(category, list)
  }
  for (const page of pages) {
    add(page.group, {
      kind: "page",
      slug: page.slug,
      key: targetKey({ kind: "page", slug: page.slug }),
      label: page.title,
      icon: page.icon
    })
  }
  for (const component of components) {
    const { category, label } = splitComponentTitle(component.title)
    const slug = componentRouteSlug(component)
    add(category, {
      kind: "component",
      slug,
      key: targetKey({ kind: "component", slug }),
      label,
      sourceLabel: component.source?.label
    })
  }
  return [...groups.entries()]
    .sort(([a], [b]) => layerRank(a) - layerRank(b))
    .map(([category, items]) => ({ category, items }))
}

function stepNavigation(
  groups: ReadonlyArray<SidebarGroupEntry>,
  currentKey: string | null,
  direction: "next-story" | "prev-story" | "next-group" | "prev-group"
): NavItem | null {
  if (groups.length === 0) {
    return null
  }
  if (direction === "next-group" || direction === "prev-group") {
    const groupIndex = groups.findIndex((group) => group.items.some((item) => item.key === currentKey))
    const delta = direction === "next-group" ? 1 : -1
    const nextIndex = groupIndex === -1 ? 0 : (groupIndex + delta + groups.length) % groups.length
    return groups[nextIndex]?.items[0] ?? null
  }
  const flatItems = groups.flatMap((group) => group.items)
  if (flatItems.length === 0) {
    return null
  }
  const currentIndex = flatItems.findIndex((item) => item.key === currentKey)
  const delta = direction === "next-story" ? 1 : -1
  const nextIndex = currentIndex === -1 ? 0 : (currentIndex + delta + flatItems.length) % flatItems.length
  return flatItems[nextIndex] ?? null
}

function formatChangedTooltip(diff: ChangedComponentDiff): string {
  const lines: Array<string> = [`Changed files (${diff.files.length}):`, ...diff.files.map((f) => `  • ${f}`)]
  if (diff.addedProps.length > 0) lines.push(`Added props: ${diff.addedProps.join(", ")}`)
  if (diff.removedProps.length > 0) lines.push(`Removed props: ${diff.removedProps.join(", ")}`)
  if (diff.changedProps.length > 0) lines.push(`Changed props: ${diff.changedProps.join(", ")}`)
  if (diff.addedStories.length > 0) lines.push(`Added stories: ${diff.addedStories.join(", ")}`)
  if (diff.removedStories.length > 0) lines.push(`Removed stories: ${diff.removedStories.join(", ")}`)
  return lines.join("\n")
}

function ViewerSidebar({
  title,
  query,
  onQueryChange,
  groups,
  selectedKey,
  onSelect,
  searchInputRef,
  navRef,
  changedComponents,
  changedOnly,
  onToggleChangedOnly,
  overlay = false
}: {
  title: string
  query: string
  onQueryChange: (next: string) => void
  groups: ReadonlyArray<SidebarGroupEntry>
  selectedKey: string | null
  onSelect: (target: DocTarget) => void
  searchInputRef: RefObject<HTMLInputElement | null>
  navRef: RefObject<HTMLElement | null>
  changedComponents: Readonly<Record<string, ChangedComponentDiff>>
  changedOnly: boolean
  onToggleChangedOnly: () => void
  overlay?: boolean
}): ReactElement {
  const items = new Map(groups.flatMap((group) => group.items.map((item) => [item.key, item] as const)))
  const changedCount = Object.keys(changedComponents).length
  return (
    <nav className="bench-sidebar" data-mode={overlay ? "overlay" : "docked"} aria-label={title}>
      <div className="bench-sidebar-header">
        <span className="bench-title">{title}</span>
      </div>
      <div className="bench-sidebar-body">
        <div className="bench-sidebar-search">
          <Input
            ref={searchInputRef}
            type="search"
            aria-label="Search"
            placeholder="Search"
            value={query}
            onValueChange={onQueryChange}
          />
          {changedCount > 0 ? (
            <button
              type="button"
              className="bench-changed-toggle"
              aria-pressed={changedOnly}
              data-active={changedOnly ? "true" : undefined}
              onClick={onToggleChangedOnly}
            >
              <span className="bench-nav-changed-dot" aria-hidden="true" />
              <span>Changed ({changedCount})</span>
            </button>
          ) : null}
        </div>
        <div ref={navRef as RefObject<HTMLDivElement | null>} className="bench-nav">
          {groups.map((group) => {
            const selected = group.items.some((item) => item.key === selectedKey) ? selectedKey : null
            return (
              <section key={group.category} className="bench-group" aria-label={group.category}>
                <p className="bench-group-title">{group.category}</p>
                <Listbox
                  aria-label={group.category}
                  value={selected}
                  onValueChange={(value) => {
                    if (typeof value !== "string") {
                      return
                    }
                    const next = items.get(value)
                    if (next) {
                      onSelect(next)
                    }
                  }}
                >
                  {group.items.map((item) => {
                    const diff = item.kind === "component" ? changedComponents[item.slug] : undefined
                    return (
                      <ListboxItem
                        key={item.key}
                        value={item.key}
                        aria-current={item.key === selectedKey ? "page" : undefined}
                        data-composed={item.sourceLabel ? "true" : undefined}
                        data-changed={diff ? "true" : undefined}
                      >
                        {item.icon ? <Icon name={item.icon} /> : null}
                        <span className="bench-nav-label">{item.label}</span>
                        {diff ? (
                          <span
                            className="bench-nav-changed-dot"
                            aria-label={diff.summary}
                            title={formatChangedTooltip(diff)}
                          />
                        ) : null}
                        {item.sourceLabel ? (
                          <span className="bench-nav-source" title={`Composed from ${item.sourceLabel}`}>
                            {item.sourceLabel}
                          </span>
                        ) : null}
                      </ListboxItem>
                    )
                  })}
                </Listbox>
              </section>
            )
          })}
        </div>
        <p className="bench-hint">
          <kbd className="bench-kbd">↑</kbd>
          <kbd className="bench-kbd">↓</kbd>
          <span>page</span>
          <kbd className="bench-kbd">/</kbd>
          <span>search</span>
        </p>
      </div>
    </nav>
  )
}

function ViewerToolbar({
  title,
  theme,
  onThemeChange,
  viewport,
  onViewportChange,
  openHref,
  sidebarVisible,
  onToggleSidebar,
  activeDiff
}: {
  title: string
  theme: ViewerTheme
  onThemeChange: (next: ViewerTheme) => void
  viewport: ViewportPreset
  onViewportChange: (next: ViewportPreset) => void
  openHref: string | null
  sidebarVisible: boolean
  onToggleSidebar: () => void
  activeDiff?: ChangedComponentDiff | undefined
}): ReactElement {
  return (
    <header className="bench-toolbar">
      <Button
        data-variant="ghost"
        data-icon-only=""
        aria-label={sidebarVisible ? "Hide sidebar" : "Show sidebar"}
        aria-expanded={sidebarVisible}
        title={sidebarVisible ? "Hide sidebar" : "Show sidebar"}
        onClick={onToggleSidebar}
      >
        <Icon name="sidebar" />
      </Button>
      <span className="bench-title">{title}</span>
      {activeDiff ? (
        <span
          className="bench-changed-pill"
          data-bench-changed-pill="true"
          title={formatChangedTooltip(activeDiff)}
        >
          <span className="bench-nav-changed-dot" aria-hidden="true" />
          <span>{activeDiff.summary}</span>
        </span>
      ) : null}
      <span className="bench-toolbar-spacer" />
      <SegmentedControl
        aria-label="Viewport"
        value={viewport}
        onValueChange={(value) => {
          const parsed = viewportSchema.safeParse(value)
          if (parsed.success) {
            onViewportChange(parsed.data)
          }
        }}
      >
        <SegmentedControlIndicator />
        <SegmentedControlItem value="auto">Fit</SegmentedControlItem>
        <SegmentedControlItem value="desktop">Desktop</SegmentedControlItem>
        <SegmentedControlItem value="mobile">Mobile</SegmentedControlItem>
      </SegmentedControl>
      <SegmentedControl
        aria-label="Theme"
        value={theme}
        onValueChange={(value) => {
          const parsed = themeSchema.safeParse(value)
          if (parsed.success) {
            onThemeChange(parsed.data)
          }
        }}
      >
        <SegmentedControlIndicator />
        <SegmentedControlItem value="system" aria-label="System">
          <Icon name="computer" />
          <span className="bench-sr-only">System</span>
        </SegmentedControlItem>
        <SegmentedControlItem value="light" aria-label="Light">
          <Icon name="sun" />
          <span className="bench-sr-only">Light</span>
        </SegmentedControlItem>
        <SegmentedControlItem value="dark" aria-label="Dark">
          <Icon name="moon" />
          <span className="bench-sr-only">Dark</span>
        </SegmentedControlItem>
      </SegmentedControl>
      {openHref ? (
        <Button
          render={<a href={openHref} target="_blank" rel="noreferrer" />}
          data-variant="ghost"
          data-icon-only=""
          aria-label="Open in a new tab"
          title="Open in a new tab"
        >
          <Icon name="link" />
        </Button>
      ) : null}
    </header>
  )
}

function findInitialTarget(
  manifest: ComponentManifest,
  pages: ReadonlyArray<ViewerPage>,
  initial: ParsedRoute
): DocTarget | null {
  if (initial.target?.kind === "page" && pages.some((page) => page.slug === initial.target?.slug)) {
    return initial.target
  }
  if (initial.target?.kind === "component") {
    const exact = manifest.components.find(
      (component) => componentRouteSlug(component) === initial.target?.slug
    )
    if (exact) {
      return { kind: "component", slug: componentRouteSlug(exact) }
    }
  }
  if (initial.storyId) {
    const owner = manifest.components.find((component) =>
      component.stories.some((story) => story.id === initial.storyId)
    )
    if (owner) {
      return { kind: "component", slug: componentRouteSlug(owner) }
    }
  }
  const firstPage = pages[0]
  if (firstPage) {
    return { kind: "page", slug: firstPage.slug }
  }
  const first = manifest.components[0]
  return first ? { kind: "component", slug: componentRouteSlug(first) } : null
}

function useViewerMessages({
  onTheme,
  onStory,
  onTarget,
  onOverflow
}: {
  onTheme: (next: ViewerTheme) => void
  onStory: (storyId: string, theme?: ViewerTheme) => void
  onTarget: (target: DocTarget, theme?: ViewerTheme) => void
  onOverflow: (scrollWidth: number) => void
}): void {
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) {
        return
      }
      const themeMsg = themeMessageSchema.safeParse(event.data)
      if (themeMsg.success) {
        onTheme(themeMsg.data.theme)
        return
      }
      const selectStoryMsg = selectStoryMessageSchema.safeParse(event.data)
      if (selectStoryMsg.success) {
        onStory(selectStoryMsg.data.storyId, selectStoryMsg.data.theme)
        return
      }
      const selectComponentMsg = selectComponentMessageSchema.safeParse(event.data)
      if (selectComponentMsg.success) {
        onTarget(
          { kind: "component", slug: selectComponentMsg.data.componentSlug },
          selectComponentMsg.data.theme
        )
        return
      }
      const selectPageMsg = selectPageMessageSchema.safeParse(event.data)
      if (selectPageMsg.success) {
        onTarget({ kind: "page", slug: selectPageMsg.data.pageSlug }, selectPageMsg.data.theme)
        return
      }
      const overflowMsg = overflowMessageSchema.safeParse(event.data)
      if (overflowMsg.success) {
        onOverflow(overflowMsg.data.scrollWidth)
      }
    }
    window.addEventListener("message", onMessage)
    return () => window.removeEventListener("message", onMessage)
  }, [onTarget, onStory, onTheme, onOverflow])
}

function useReportDocOverflow(enabled: boolean, targetKeyValue: string | null): void {
  useEffect(() => {
    if (!enabled || window.parent === window) {
      return
    }
    let frame = 0
    const check = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const doc = document.documentElement
        if (doc.scrollWidth > doc.clientWidth + 2) {
          window.parent.postMessage(
            { type: "bench:overflow", scrollWidth: doc.scrollWidth },
            window.location.origin
          )
        }
      })
    }
    check()
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(check) : null
    observer?.observe(document.documentElement)
    observer?.observe(document.body)
    window.addEventListener("resize", check)
    return () => {
      cancelAnimationFrame(frame)
      observer?.disconnect()
      window.removeEventListener("resize", check)
    }
  }, [enabled, targetKeyValue])
}

function useShellKeyboardNav({
  enabled,
  groups,
  selectedKey,
  select,
  searchInputRef,
  onFocusSearch,
  onEscape
}: {
  enabled: boolean
  groups: ReadonlyArray<SidebarGroupEntry>
  selectedKey: string | null
  select: (target: DocTarget) => void
  searchInputRef: RefObject<HTMLInputElement | null>
  onFocusSearch: () => void
  onEscape: () => void
}): void {
  useEffect(() => {
    if (!enabled) {
      return
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isEditableElement(event.target)) {
        onEscape()
        return
      }
      const action = resolveNavAction(event, isEditableElement(event.target))
      if (!action) {
        return
      }
      if (action === "focus-search") {
        event.preventDefault()
        onFocusSearch()
        requestAnimationFrame(() => {
          searchInputRef.current?.focus()
          searchInputRef.current?.select()
        })
        return
      }
      if (action === "blur-search") {
        searchInputRef.current?.blur()
        return
      }
      const next = stepNavigation(groups, selectedKey, action)
      if (next) {
        event.preventDefault()
        select(next)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [enabled, searchInputRef, select, selectedKey, groups, onFocusSearch, onEscape])
}

function filterNavGroups(
  pages: ReadonlyArray<ViewerPage>,
  components: ReadonlyArray<ComponentEntry>,
  query: string,
  changedSlugs?: ReadonlySet<string>
): ReadonlyArray<SidebarGroupEntry> {
  const lowered = query.trim().toLowerCase()
  const filteredPages = changedSlugs
    ? []
    : !lowered
      ? pages
      : pages.filter(
          (page) => page.title.toLowerCase().includes(lowered) || page.group.toLowerCase().includes(lowered)
        )
  const scopedComponents = changedSlugs
    ? components.filter((component) => changedSlugs.has(componentRouteSlug(component)))
    : components
  const filteredComponents = !lowered
    ? scopedComponents
    : scopedComponents.filter(
        (component) =>
          component.name.toLowerCase().includes(lowered) ||
          component.title.toLowerCase().includes(lowered) ||
          (component.source?.label.toLowerCase().includes(lowered) ?? false) ||
          (component.source?.package.toLowerCase().includes(lowered) ?? false) ||
          component.stories.some((story) => story.name.toLowerCase().includes(lowered))
      )
  return groupNavItems(filteredPages, filteredComponents)
}

function buildDocHref(target: DocTarget | null, theme: ViewerTheme): string | null {
  if (!target) {
    return null
  }
  return `/${target.kind}/${encodeURIComponent(target.slug)}${theme === "system" ? "" : `?theme=${theme}`}`
}

function postTarget(frame: HTMLIFrameElement | null, target: DocTarget | null, theme: ViewerTheme): void {
  if (!target) {
    return
  }
  const message =
    target.kind === "page"
      ? { type: "bench:select-page", pageSlug: target.slug, theme }
      : { type: "bench:select-component", componentSlug: target.slug, theme }
  frame?.contentWindow?.postMessage(message, window.location.origin)
}

function DocView({
  target,
  registry,
  pages,
  decorators,
  theme,
  packageName
}: {
  target: DocTarget | null
  registry: ViewerRegistry
  pages: ReadonlyArray<ViewerPage>
  decorators?: ReadonlyArray<ViewerDecorator> | undefined
  theme: ViewerTheme
  packageName?: string | undefined
}): ReactElement | null {
  if (target?.kind === "page") {
    const page = pages.find((item) => item.slug === target.slug)
    return page ? <PageDoc page={page} /> : null
  }
  const component =
    registry.manifest.components.find((item) => componentRouteSlug(item) === target?.slug) ??
    registry.manifest.components[0]
  if (!component) {
    return null
  }
  return (
    <ComponentDocPage
      component={component}
      components={registry.manifest.components}
      storyLoader={registry.storyLoaders[component.storyFile]}
      decorators={decorators}
      theme={theme}
      packageName={packageName}
      docLoader={registry.docLoaders[component.storyFile]}
    />
  )
}

function frameTitle(
  target: DocTarget | null,
  pages: ReadonlyArray<ViewerPage>,
  manifest: ComponentManifest
): string {
  if (target?.kind === "page") {
    return pages.find((page) => page.slug === target.slug)?.title ?? "Documentation"
  }
  const component = manifest.components.find((item) => componentRouteSlug(item) === target?.slug)
  return component ? splitComponentTitle(component.title).label : "Documentation"
}

function ViewerFrame({
  frameRef,
  src,
  title,
  viewport,
  onLoad
}: {
  frameRef: RefObject<HTMLIFrameElement | null>
  src: string | null
  title: string
  viewport: ViewportPreset
  onLoad: () => void
}): ReactElement {
  return (
    <div className="bench-stage">
      <div
        className={cx(
          "bench-page",
          viewport === "desktop" && "bench-page-desktop",
          viewport === "mobile" && "bench-page-mobile"
        )}
      >
        {src ? (
          <iframe ref={frameRef} title={title} src={src} onLoad={onLoad} className="bench-frame" />
        ) : (
          <div className="bench-empty">
            <span className="bench-muted">Add a *.stories.tsx file to get started.</span>
          </div>
        )}
      </div>
    </div>
  )
}

const EMPTY_PAGES: ReadonlyArray<ViewerPage> = []

export function ViewerApp({
  registry,
  pages = EMPTY_PAGES,
  decorators,
  defaultLayout,
  packageName,
  initialChanged
}: {
  registry: ViewerRegistry
  pages?: ReadonlyArray<ViewerPage> | undefined
  decorators?: ReadonlyArray<ViewerDecorator> | undefined
  defaultLayout?: StoryLayout | undefined
  packageName?: string | undefined
  initialChanged?: ChangedReviewPayload | undefined
}): ReactElement | null {
  const [initial] = useState(() => parseRoute(window.location))
  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(
    initial.storyId ?? registry.manifest.stories[0]?.id ?? null
  )
  const [target, setTarget] = useState<DocTarget | null>(() =>
    findInitialTarget(registry.manifest, pages, initial)
  )
  const [theme, setTheme] = useState<ViewerTheme>(initial.theme)
  const [query, setQuery] = useState("")
  const [changedReview, setChangedReview] = useState<ChangedReviewPayload | null>(initialChanged ?? null)
  const [changedOnly, setChangedOnly] = useState(false)
  const [viewport, setViewport] = useState<ViewportPreset>("auto")
  const [shellWidth, setShellWidth] = useState(() => window.innerWidth)
  const [overflowRequiredWidth, setOverflowRequiredWidth] = useState(0)
  const [manualSidebar, setManualSidebar] = useState<"open" | "closed" | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const navRef = useRef<HTMLElement | null>(null)
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const selectRef = useRef<(next: DocTarget) => void>(() => {})
  const [initialFrameSrc] = useState<string | null>(() =>
    buildDocHref(findInitialTarget(registry.manifest, pages, initial), initial.theme)
  )

  useEffect(() => {
    applyDocumentTheme(theme)
  }, [theme])

  useEffect(() => connectBenchWebMcp(), [])

  useEffect(() => {
    if (initial.mode !== "shell") {
      return
    }
    const onResize = () => setShellWidth(window.innerWidth)
    window.addEventListener("resize", onResize)
    return () => window.removeEventListener("resize", onResize)
  }, [initial.mode])

  useEffect(() => {
    if (initial.mode !== "shell" || initialChanged !== undefined) {
      return
    }
    let active = true
    const loadChanged = () => {
      if (typeof fetch !== "function") return
      fetch("/_bench/changed.json", { cache: "no-store" })
        .then((res) => (res.ok ? (res.json() as Promise<ChangedReviewPayload>) : null))
        .then((payload) => {
          if (active && payload && payload.available) {
            setChangedReview(payload)
          }
        })
        .catch(() => {})
    }
    loadChanged()
    const onVisibility = () => {
      if (document.visibilityState === "visible") loadChanged()
    }
    window.addEventListener("focus", loadChanged)
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      active = false
      window.removeEventListener("focus", loadChanged)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [initial.mode, initialChanged])

  useEffect(() => {
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView?.({ block: "center" })
  }, [])

  const handleStoryMessage = useCallback((storyId: string, nextTheme?: ViewerTheme) => {
    setSelectedStoryId((current) => {
      if (current === storyId) {
        const cached = resolveFromCache(storyId, registry, decorators)
        if (cached) {
          publishState(
            cached.kind === "ready"
              ? { status: "ready", storyId }
              : { status: "error", storyId, error: cached.message }
          )
        }
      }
      return storyId
    })
    if (nextTheme) {
      setTheme(nextTheme)
    }
  }, [registry, decorators])

  const handleTargetMessage = useCallback(
    (next: DocTarget, nextTheme?: ViewerTheme) => {
      if (initial.mode === "shell") {
        selectRef.current(next)
      } else {
        setTarget(next)
      }
      if (nextTheme) {
        setTheme(nextTheme)
      }
    },
    [initial.mode]
  )

  const handleOverflowMessage = useCallback((scrollWidth: number) => {
    setOverflowRequiredWidth((current) =>
      Math.max(current, scrollWidth + SIDEBAR_WIDTH, window.innerWidth + 40)
    )
  }, [])

  useViewerMessages({
    onTheme: setTheme,
    onStory: handleStoryMessage,
    onTarget: handleTargetMessage,
    onOverflow: handleOverflowMessage
  })

  const changedComponents = changedReview?.components ?? {}
  const changedSlugSet = changedOnly && Object.keys(changedComponents).length > 0
    ? new Set(Object.keys(changedComponents))
    : undefined
  const navGroups = filterNavGroups(pages, registry.manifest.components, query, changedSlugSet)
  const selectedKey = target ? targetKey(target) : null
  const activeDiff = target?.kind === "component" ? changedComponents[target.slug] : undefined
  const toggleChangedOnly = useCallback(() => setChangedOnly((prev) => !prev), [])

  useReportDocOverflow(initial.mode === "doc", selectedKey)

  const requiredWidth =
    viewport === "desktop"
      ? 1440 + SIDEBAR_WIDTH
      : viewport === "mobile"
        ? 390 + SIDEBAR_WIDTH
        : Math.max(MIN_FIT_WIDTH, overflowRequiredWidth)
  const autoHidden = shellWidth < requiredWidth
  const dockedVisible = !autoHidden && manualSidebar !== "closed"
  const overlayVisible = autoHidden && manualSidebar === "open"
  const sidebarVisible = dockedVisible || overlayVisible

  const select = useCallback(
    (next: DocTarget) => {
      setTarget({ kind: next.kind, slug: next.slug })
      setOverflowRequiredWidth(0)
      if (autoHidden) {
        setManualSidebar(null)
      }
      const nextUrl = new URL(window.location.href)
      nextUrl.searchParams.delete("story")
      nextUrl.searchParams.delete(next.kind === "page" ? "component" : "page")
      nextUrl.searchParams.set(next.kind, next.slug)
      window.history.replaceState(null, "", nextUrl.toString())
      postTarget(iframeRef.current, next, theme)
      requestAnimationFrame(() => {
        navRef.current
          ?.querySelector<HTMLElement>('[aria-current="page"]')
          ?.scrollIntoView?.({ block: "nearest" })
      })
    },
    [theme, autoHidden]
  )

  useEffect(() => {
    selectRef.current = select
  }, [select])

  const changeTheme = useCallback(
    (nextTheme: ViewerTheme) => {
      setTheme(nextTheme)
      postTarget(iframeRef.current, target, nextTheme)
    },
    [target]
  )

  const toggleSidebar = useCallback(() => {
    setManualSidebar((current) => {
      if (autoHidden) {
        return current === "open" ? null : "open"
      }
      return current === "closed" ? null : "closed"
    })
  }, [autoHidden])

  const openForSearch = useCallback(() => {
    if (!sidebarVisible) {
      setManualSidebar("open")
    }
  }, [sidebarVisible])

  const closeOverlay = useCallback(() => {
    if (overlayVisible) {
      setManualSidebar(null)
    }
  }, [overlayVisible])

  useShellKeyboardNav({
    enabled: initial.mode === "shell",
    groups: navGroups,
    selectedKey,
    select,
    searchInputRef,
    onFocusSearch: openForSearch,
    onEscape: closeOverlay
  })

  if (initial.mode === "isolated" && selectedStoryId) {
    return (
      <StoryCanvas
        storyId={selectedStoryId}
        registry={registry}
        decorators={decorators}
        defaultLayout={defaultLayout}
      />
    )
  }

  if (initial.mode === "doc") {
    return (
      <DocView
        target={target}
        registry={registry}
        pages={pages}
        decorators={decorators}
        theme={theme}
        packageName={packageName}
      />
    )
  }

  const mainContent = (
    <main className="bench-main" aria-label="Preview">
      <ViewerToolbar
        title={frameTitle(target, pages, registry.manifest)}
        theme={theme}
        onThemeChange={changeTheme}
        viewport={viewport}
        onViewportChange={setViewport}
        openHref={buildDocHref(target, theme)}
        sidebarVisible={sidebarVisible}
        onToggleSidebar={toggleSidebar}
        activeDiff={activeDiff}
      />
      <ViewerFrame
        frameRef={iframeRef}
        src={initialFrameSrc}
        title={frameTitle(target, pages, registry.manifest)}
        viewport={viewport}
        onLoad={() => postTarget(iframeRef.current, target, theme)}
      />
    </main>
  )

  return (
    <div className="bench-shell" data-bench-chrome="" data-sidebar={dockedVisible ? "docked" : "hidden"}>
      {dockedVisible ? (
        <Resizable className="bench-resizable" autoSaveId="bench-sidebar">
          <ResizablePanel
            id="sidebar"
            defaultSize="240px"
            minSize="180px"
            maxSize="420px"
            className="bench-sidebar-panel"
          >
            <ViewerSidebar
              title={registry.title}
              query={query}
              onQueryChange={setQuery}
              groups={navGroups}
              selectedKey={selectedKey}
              onSelect={select}
              searchInputRef={searchInputRef}
              navRef={navRef}
              changedComponents={changedComponents}
              changedOnly={changedOnly}
              onToggleChangedOnly={toggleChangedOnly}
            />
          </ResizablePanel>
          <ResizableHandle aria-label="Resize sidebar" className="bench-resize-handle" />
          <ResizablePanel id="main" minSize="320px" className="bench-main-panel">
            {mainContent}
          </ResizablePanel>
        </Resizable>
      ) : (
        mainContent
      )}
      {overlayVisible ? (
        <>
          <div className="bench-scrim" onClick={() => setManualSidebar(null)} aria-hidden="true" />
          <ViewerSidebar
            title={registry.title}
            query={query}
            onQueryChange={setQuery}
            groups={navGroups}
            selectedKey={selectedKey}
            onSelect={select}
            searchInputRef={searchInputRef}
            navRef={navRef}
            changedComponents={changedComponents}
            changedOnly={changedOnly}
            onToggleChangedOnly={toggleChangedOnly}
            overlay
          />
        </>
      ) : null}
    </div>
  )
}
