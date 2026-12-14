import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { McpServer } from "@modelcontextprotocol/server"
import type { CallToolResult } from "@modelcontextprotocol/server"
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio"
import { z } from "zod"
import { renderComponentDoc, renderLlmsIndex, renderSearchMarkdown, searchComponents } from "../agent-docs.ts"
import { buildCompositionGraph, formatCompositionGraphPlain } from "../composition-graph.ts"
import { loadBenchConfig } from "../config.ts"
import { checkProjectDocs } from "../doc-templates.ts"
import { formatBenchCheckPlain, runBenchCheck } from "../rails.ts"
import { buildCompositionPalette, findSimilarComponents, formatPalettePlain, formatSimilarityPlain } from "../similarity.ts"
import { startEphemeralViewerServer } from "../ephemeral-server.ts"
import type { EphemeralViewerHandle } from "../ephemeral-server.ts"
import { buildManifest, resolveStoryDiskPath } from "../manifest.ts"
import type {
  ComponentEntry,
  ComponentManifest,
  ComponentSource,
  ComposeScanSource,
  TokenSummary
} from "../manifest.ts"
import { blockingA11yViolations, ViewerBrowserPool } from "./browser.ts"
import type { AxeViolationSummary, RenderStoryResult, StoryLayoutMetrics } from "./browser.ts"
import { runBenchCodeModeScript } from "./code-mode.ts"

export type ComponentViewerMcpOptions = {
  rootDir: string
  viewerUrl?: string | undefined
  storyGlobs?: ReadonlyArray<string> | undefined
  tokensManifest?: string | undefined
  compose?: ReadonlyArray<ComposeScanSource> | undefined
  browserPool?: ViewerBrowserPool | undefined
}

export type ComponentViewerMcpHandle = {
  server: McpServer
  close: () => Promise<void>
}

type RenderSummary = {
  storyId: string
  theme: "light" | "dark"
  url: string
  ok: boolean
  runtimeError?: string
  consoleErrors: ReadonlyArray<string>
  pageErrors: ReadonlyArray<string>
  metrics: StoryLayoutMetrics
  pinIssues: ReadonlyArray<string>
  clippedContent: ReadonlyArray<string>
  a11yViolations?: ReadonlyArray<AxeViolationSummary>
  ariaSnapshot?: string
}

type ComponentListSummary = {
  name: string
  title: string
  storyFile: string
  componentFile?: string | undefined
  source?: ComponentSource | undefined
  propCount: number
  stories: ReadonlyArray<{
    id: string
    name: string
    exportName: string
    line: number
  }>
}

type ListComponentsPayload = {
  totalComponents: number
  totalStories: number
  components: ReadonlyArray<ComponentListSummary>
  tokens?: TokenSummary
}

type GetComponentPayload = ComponentEntry & {
  storySource?: string
}

function summarizeRender(result: RenderStoryResult): RenderSummary {
  const summary: RenderSummary = {
    storyId: result.storyId,
    theme: result.theme,
    url: result.url,
    ok: result.ok,
    consoleErrors: result.consoleErrors,
    pageErrors: result.pageErrors,
    metrics: result.metrics,
    pinIssues: result.pinIssues,
    clippedContent: result.clippedContent
  }
  if (result.runtimeError) {
    summary.runtimeError = result.runtimeError
  }
  if (result.a11yViolations) {
    summary.a11yViolations = result.a11yViolations
  }
  if (result.ariaSnapshot) {
    summary.ariaSnapshot = result.ariaSnapshot
  }
  return summary
}

function registerCatalogTools(server: McpServer, rootDir: string, scan: () => ComponentManifest): void {
  server.registerTool(
    "list_components",
    {
      title: "List components and stories",
      description:
        "List all components, CSF 4 story IDs, source paths, prop counts, and optional design tokens directly from the project AST manifest.",
      inputSchema: {
        filter: z.string().optional(),
        includeTokens: z.boolean().optional(),
        format: z.enum(["json", "markdown", "mdx"]).optional()
      }
    },
    async ({ filter, includeTokens, format }): Promise<CallToolResult> => {
      const manifest = scan()
      const needle = filter?.trim().toLowerCase()
      const filteredComponents = manifest.components.filter(
        (component) =>
          !needle ||
          component.name.toLowerCase().includes(needle) ||
          component.title.toLowerCase().includes(needle) ||
          component.stories.some((story) => story.id.toLowerCase().includes(needle))
      )

      if (format === "markdown" || format === "mdx") {
        const filteredManifest: ComponentManifest = {
          ...manifest,
          components: filteredComponents
        }
        return {
          content: [
            {
              type: "text",
              text: renderLlmsIndex(rootDir, filteredManifest, format === "mdx" ? "mdx" : "md")
            }
          ]
        }
      }

      const components: Array<ComponentListSummary> = filteredComponents.map((component) => ({
        name: component.name,
        title: component.title,
        storyFile: component.storyFile,
        componentFile: component.componentFile,
        ...(component.source ? { source: component.source } : {}),
        propCount: component.props.length,
        stories: component.stories.map((story) => ({
          id: story.id,
          name: story.name,
          exportName: story.exportName,
          line: story.line
        }))
      }))

      const payload: ListComponentsPayload = {
        totalComponents: components.length,
        totalStories: components.reduce((sum, item) => sum + item.stories.length, 0),
        components
      }
      if (includeTokens && manifest.tokens) {
        payload.tokens = manifest.tokens
      }

      return {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }]
      }
    }
  )

  server.registerTool(
    "get_component",
    {
      title: "Get component details",
      description:
        "Get extracted TypeScript props, composition, styling attributes, story definitions, and CSF 4 source for a component by name, title, or storyId. Pass format='markdown' for a compact ui-sdk-style agent doc.",
      inputSchema: {
        query: z.string(),
        includeSource: z.boolean().optional(),
        format: z.enum(["json", "markdown", "mdx"]).optional()
      }
    },
    async ({ query, includeSource, format }): Promise<CallToolResult> => {
      const manifest = scan()
      const needle = query.trim().toLowerCase()
      const match = manifest.components.find(
        (component) =>
          component.name.toLowerCase() === needle ||
          component.title.toLowerCase() === needle ||
          component.stories.some((story) => story.id.toLowerCase() === needle)
      )

      if (!match) {
        return {
          isError: true,
          content: [{ type: "text", text: `Component not found for query: ${query}` }]
        }
      }

      if (format === "markdown" || format === "mdx") {
        return {
          content: [
            {
              type: "text",
              text: renderComponentDoc(rootDir, match, {
                includeSource: includeSource !== false,
                format: format === "mdx" ? "mdx" : "md"
              })
            }
          ]
        }
      }

      const payload: GetComponentPayload = { ...match }
      if (includeSource !== false) {
        const storyPath = resolveStoryDiskPath(rootDir, match.storyFile, match.source)
        if (existsSync(storyPath)) {
          payload.storySource = readFileSync(storyPath, "utf8")
        }
      }

      return {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }]
      }
    }
  )

  server.registerTool(
    "check_docs",
    {
      title: "Validate component documentation",
      description:
        "Validate required component docs (.mdx/.md) for required sections (Purpose, When Not to Use, Do / Don't, Accessibility), unfilled placeholders, AI slop phrases, and valid CSF 4 story IDs.",
      inputSchema: {
        docsDir: z.string().optional(),
        allowMissing: z.boolean().optional()
      }
    },
    async ({ docsDir, allowMissing }): Promise<CallToolResult> => {
      const report = checkProjectDocs(rootDir, scan(), { docsDir, allowMissing })
      return {
        isError: !report.ok,
        content: [{ type: "text", text: JSON.stringify(report, null, 2) }]
      }
    }
  )

  server.registerTool(
    "search_components",
    {
      title: "Search components by keyword",
      description:
        "Search components by keyword across names, categories, exported parts, props, and descriptions.",
      inputSchema: {
        query: z.string(),
        limit: z.number().int().min(1).max(30).optional(),
        format: z.enum(["json", "markdown"]).optional()
      }
    },
    async ({ query, limit, format }): Promise<CallToolResult> => {
      const matches = searchComponents(rootDir, scan(), query, limit ?? 10)
      if (format === "markdown") {
        return {
          content: [{ type: "text", text: renderSearchMarkdown(query, matches) }]
        }
      }
      return {
        content: [{ type: "text", text: JSON.stringify({ query, total: matches.length, matches }, null, 2) }]
      }
    }
  )

  server.registerTool(
    "get_composition_graph",
    {
      title: "Inspect component composition graph",
      description:
        "Return resolved uses/usedBy edges, fan-in/fan-out, layer inversions, circular dependencies, orphan primitives, composition smells (boolean-prop soup, prop bloat, raw HTML reimplementation), and repeated JSX motifs.",
      inputSchema: {
        format: z.enum(["json", "plain"]).optional()
      }
    },
    async ({ format }): Promise<CallToolResult> => {
      const config = await loadBenchConfig(rootDir)
      const graph = buildCompositionGraph(rootDir, scan(), {
        rules: config.graph,
        isConsumerApp: config.composed.length > 0
      })
      return {
        content: [
          {
            type: "text",
            text: format === "plain" ? formatCompositionGraphPlain(graph) : JSON.stringify(graph, null, 2)
          }
        ]
      }
    }
  )

  server.registerTool(
    "find_similar_components",
    {
      title: "Find near-duplicate components and blocks",
      description:
        "Score pairwise similarity across components/blocks using Weisfeiler-Lehman JSX structure, prop shapes, and token/slot signatures to surface alignment, unification, and extraction opportunities.",
      inputSchema: {
        layer: z.enum(["Primitives", "Components", "Blocks"]).optional(),
        minScore: z.number().min(0).max(1).optional(),
        limit: z.number().int().min(1).max(50).optional(),
        format: z.enum(["json", "plain"]).optional()
      }
    },
    async ({ layer, minScore, limit, format }): Promise<CallToolResult> => {
      const report = await findSimilarComponents({
        rootDir,
        manifest: scan(),
        layer,
        minScore,
        limit
      })
      return {
        content: [
          {
            type: "text",
            text: format === "plain" ? formatSimilarityPlain(report) : JSON.stringify(report, null, 2)
          }
        ]
      }
    }
  )

  server.registerTool(
    "get_composition_palette",
    {
      title: "Get building-block palette for composition",
      description:
        "Return ranked Primitives, Components, and precedent Blocks with exact import specifiers, exported parts, required props, slot acceptance, and usage frequency so you can design optimal compositions.",
      inputSchema: {
        query: z.string().optional(),
        format: z.enum(["json", "plain"]).optional()
      }
    },
    async ({ query, format }): Promise<CallToolResult> => {
      const palette = buildCompositionPalette({ rootDir, manifest: scan(), query })
      return {
        content: [
          {
            type: "text",
            text: format === "plain" ? formatPalettePlain(palette) : JSON.stringify(palette, null, 2)
          }
        ]
      }
    }
  )

  server.registerTool(
    "check_design_system",
    {
      title: "Run unified Bench Rails check",
      description:
        "Run the full Bench Rails gate in one call: check-docs (5-layer taxonomy, MDX docs, meta.args), audit (tokens, raw controls, required/forbidden props), composition graph (layer inversions, cycles, smells), and duplicate block scan.",
      inputSchema: {
        allowMissingDocs: z.boolean().optional(),
        strictDuplicates: z.boolean().optional(),
        format: z.enum(["json", "plain"]).optional()
      }
    },
    async ({ allowMissingDocs, strictDuplicates, format }): Promise<CallToolResult> => {
      const config = await loadBenchConfig(rootDir)
      const report = await runBenchCheck({
        rootDir,
        config,
        manifest: scan(),
        allowMissingDocs,
        strictDuplicates
      })
      return {
        isError: !report.ok,
        content: [
          {
            type: "text",
            text: format === "plain" ? formatBenchCheckPlain(report) : JSON.stringify(report, null, 2)
          }
        ]
      }
    }
  )
}

function registerBrowserTools(
  server: McpServer,
  pool: ViewerBrowserPool,
  getViewerUrl: () => Promise<string>
): void {
  server.registerTool(
    "render_story",
    {
      title: "Render and screenshot a story",
      description:
        "Render a CSF 4 story in headless Chromium (default 2x Retina) in light, dark, or both themes with configurable format (png/webp/jpeg), quality (1-100), scale (1-3), and crop (viewport/component).",
      inputSchema: {
        storyId: z.string(),
        theme: z.enum(["light", "dark", "both"]).optional(),
        width: z.number().int().positive().optional(),
        height: z.number().int().positive().optional(),
        scale: z.number().min(1).max(3).optional(),
        format: z.enum(["png", "webp", "jpeg"]).optional(),
        quality: z.number().int().min(1).max(100).optional(),
        crop: z.enum(["viewport", "component"]).optional()
      }
    },
    async ({ storyId, theme, width, height, scale, format, quality, crop }): Promise<CallToolResult> => {
      const viewerUrl = await getViewerUrl()
      const themes: ReadonlyArray<"light" | "dark"> =
        theme === "both" ? ["light", "dark"] : [theme ?? "light"]

      const results: Array<RenderStoryResult> = []
      for (const activeTheme of themes) {
        results.push(
          await pool.renderStory({
            viewerUrl,
            storyId,
            theme: activeTheme,
            width,
            height,
            scale,
            format,
            quality,
            crop,
            includeScreenshot: true
          })
        )
      }

      const content: CallToolResult["content"] = [
        { type: "text", text: JSON.stringify(results.map(summarizeRender), null, 2) }
      ]
      for (const result of results) {
        if (result.screenshotBase64) {
          content.push({
            type: "image",
            data: result.screenshotBase64,
            mimeType: result.screenshotMimeType ?? "image/png"
          })
        }
      }

      return {
        isError: results.some((item) => !item.ok),
        content
      }
    }
  )

  server.registerTool(
    "inspect_story",
    {
      title: "Inspect story DOM, ARIA, and accessibility",
      description:
        "Render a story in headless Chromium and run an axe-core accessibility audit plus a Playwright ARIA snapshot.",
      inputSchema: {
        storyId: z.string(),
        theme: z.enum(["light", "dark"]).optional(),
        width: z.number().int().positive().optional(),
        height: z.number().int().positive().optional()
      }
    },
    async ({ storyId, theme, width, height }): Promise<CallToolResult> => {
      const viewerUrl = await getViewerUrl()
      const result = await pool.renderStory({
        viewerUrl,
        storyId,
        theme: theme ?? "light",
        width,
        height,
        includeA11y: true,
        includeAria: true
      })

      return {
        isError: !result.ok,
        content: [{ type: "text", text: JSON.stringify(summarizeRender(result), null, 2) }]
      }
    }
  )

  server.registerTool(
    "verify_story",
    {
      title: "Verify a story in light and dark mode",
      description:
        "One-shot verification after creating or editing a story: renders in light and dark mode, checks for runtime/console errors and serious/critical axe-core accessibility violations, and returns a pass/fail verdict with screenshots.",
      inputSchema: {
        storyId: z.string(),
        width: z.number().int().positive().optional(),
        height: z.number().int().positive().optional()
      }
    },
    async ({ storyId, width, height }): Promise<CallToolResult> => {
      const viewerUrl = await getViewerUrl()
      const light = await pool.renderStory({
        viewerUrl,
        storyId,
        theme: "light",
        width,
        height,
        includeScreenshot: true,
        includeA11y: true
      })
      const dark = await pool.renderStory({
        viewerUrl,
        storyId,
        theme: "dark",
        width,
        height,
        includeScreenshot: true,
        includeA11y: true
      })

      const passed =
        light.ok &&
        dark.ok &&
        blockingA11yViolations(light).length === 0 &&
        blockingA11yViolations(dark).length === 0

      const content: CallToolResult["content"] = [
        {
          type: "text",
          text: JSON.stringify(
            { storyId, passed, light: summarizeRender(light), dark: summarizeRender(dark) },
            null,
            2
          )
        }
      ]
      if (light.screenshotBase64) {
        content.push({
          type: "image",
          data: light.screenshotBase64,
          mimeType: light.screenshotMimeType ?? "image/png"
        })
      }
      if (dark.screenshotBase64) {
        content.push({
          type: "image",
          data: dark.screenshotBase64,
          mimeType: dark.screenshotMimeType ?? "image/png"
        })
      }

      return { isError: !passed, content }
    }
  )

  server.registerTool(
    "render_component_page",
    {
      title: "Render and verify a component doc page (/component/<slug>)",
      description:
        "Render the exact user-facing component doc page (including top <Playground />, MDX content, and embedded stories) in headless Chromium. Catches blank Playgrounds, MDX errors, console/page errors, and horizontal overflow, and optionally returns a screenshot.",
      inputSchema: {
        slug: z.string(),
        theme: z.enum(["light", "dark"]).optional(),
        width: z.number().int().positive().optional(),
        height: z.number().int().positive().optional(),
        fullPage: z.boolean().optional(),
        includeScreenshot: z.boolean().optional()
      }
    },
    async ({ slug, theme, width, height, fullPage, includeScreenshot }): Promise<CallToolResult> => {
      const viewerUrl = await getViewerUrl()
      const res = await pool.renderComponentPage({
        viewerUrl,
        slug,
        theme: theme ?? "light",
        width,
        height,
        fullPage,
        includeScreenshot: includeScreenshot !== false
      })
      const { screenshotBase64, screenshotMimeType, ...summary } = res
      const content: CallToolResult["content"] = [
        { type: "text", text: JSON.stringify(summary, null, 2) }
      ]
      if (screenshotBase64) {
        content.push({
          type: "image",
          data: screenshotBase64,
          mimeType: screenshotMimeType ?? "image/png"
        })
      }
      return { isError: !res.ok, content }
    }
  )
}

export function createComponentViewerMcpServer(options: ComponentViewerMcpOptions): ComponentViewerMcpHandle {
  const rootDir = resolve(options.rootDir)
  const ownsPool = !options.browserPool
  const pool = options.browserPool ?? new ViewerBrowserPool()
  let ephemeralPromise: Promise<EphemeralViewerHandle> | null = null

  const getViewerUrl = async (): Promise<string> => {
    if (options.viewerUrl) {
      return options.viewerUrl
    }
    if (!ephemeralPromise) {
      const pending = startEphemeralViewerServer(rootDir).catch((cause: unknown) => {
        if (ephemeralPromise === pending) {
          ephemeralPromise = null
        }
        throw cause
      })
      ephemeralPromise = pending
    }
    const handle = await ephemeralPromise
    return handle.url
  }

  const scan = (): ComponentManifest =>
    buildManifest({
      rootDir,
      storyGlobs: options.storyGlobs,
      tokensManifest: options.tokensManifest,
      compose: options.compose
    })

  const server = new McpServer({
    name: "bench",
    version: "0.1.0"
  })

  registerCatalogTools(server, rootDir, scan)
  registerBrowserTools(server, pool, getViewerUrl)

  server.registerTool(
    "run_script",
    {
      title: "Run confined Code Mode script against Bench tools",
      description:
        "Execute a confined JavaScript program (Psychoscript VM, zero filesystem/network/process access) that chains Bench host functions in one turn and returns only the filtered result. Available on global `bench`: listComponents(filter?), getComponent(query, includeSource?), searchComponents(query, limit?), checkDocs(opts?), checkDesignSystem(opts?), getCompositionGraph(), findSimilarComponents(opts?), getCompositionPalette(query?), inspectStory(storyId, opts?), verifyStory(storyId, opts?). Use `return ...` to return JSON.",
      inputSchema: {
        code: z.string(),
        timeoutMs: z.number().int().min(100).max(120000).optional()
      }
    },
    async ({ code, timeoutMs }): Promise<CallToolResult> => {
      const result = await runBenchCodeModeScript(
        { rootDir, scan, pool, getViewerUrl },
        code,
        timeoutMs ?? 30_000
      )
      return {
        isError: !result.ok,
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }]
      }
    }
  )

  return {
    server,
    close: async () => {
      const pending = ephemeralPromise
      if (pending) {
        ephemeralPromise = null
        try {
          const handle = await pending
          await handle.close()
        } catch {
          // Ephemeral server startup already failed; nothing to close.
        }
      }
      if (ownsPool) {
        await pool.close()
      }
    }
  }
}

export async function startStdioMcpServer(options: ComponentViewerMcpOptions): Promise<void> {
  const { server, close } = createComponentViewerMcpServer(options)
  const transport = new StdioServerTransport()
  await server.connect(transport)
  process.on("SIGINT", () => {
    void close().finally(() => process.exit(0))
  })
  process.on("SIGTERM", () => {
    void close().finally(() => process.exit(0))
  })
}
