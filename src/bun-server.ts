import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, watch, writeFileSync } from "node:fs"
import type { FSWatcher } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { basename, join, relative, resolve } from "node:path"
import { compile as compileMdx } from "@mdx-js/mdx"
import { renderComponentDoc, renderLlmsIndex } from "./agent-docs.ts"
import { loadBenchConfig } from "./config.ts"
import type { ResolvedBenchConfig } from "./config.ts"
import { resolveDocForComponent } from "./doc-templates.ts"
import { buildManifest, resolveStoryDiskPath, slugify } from "./manifest.ts"
import type { ComponentManifest, ComponentSource } from "./manifest.ts"
import { pageMdxOptions } from "./mdx-options.ts"

export type EphemeralViewerHandle = {
  url: string
  close: () => Promise<void>
}

type BunPluginBuilder = {
  onResolve: (
    args: { filter: RegExp; namespace?: string },
    callback: (args: { path: string; importer: string }) => { path: string; namespace?: string } | null
  ) => void
  onLoad: (
    args: { filter: RegExp; namespace?: string },
    callback: (args: { path: string }) => Promise<{ contents: string; loader: "js" | "ts" | "tsx" }> | { contents: string; loader: "js" | "ts" | "tsx" }
  ) => void
}

type BunBuildPlugin = {
  name: string
  setup: (build: BunPluginBuilder) => void
}

type BunBuildOutput = {
  path: string
  kind: string
  type: string
}

type BunBuildResult = {
  success: boolean
  outputs: Array<BunBuildOutput>
  logs: Array<{ message?: string }>
}

type BunServerInstance = {
  port: number
  stop: (closeActiveConnections?: boolean) => void
  upgrade: (req: Request) => boolean
  publish: (topic: string, data: string) => number
}

type BunWebSocket = {
  subscribe: (topic: string) => void
  unsubscribe: (topic: string) => void
}

type BunRuntime = {
  build: (options: {
    entrypoints: Array<string>
    outdir: string
    splitting?: boolean
    format?: "esm"
    target?: "browser"
    sourcemap?: "inline" | "none"
    minify?: boolean
    plugins?: Array<BunBuildPlugin>
  }) => Promise<BunBuildResult>
  file: (path: string) => Blob
  serve: (options: {
    hostname: string
    port: number
    fetch: (req: Request, server: BunServerInstance) => Response | Promise<Response> | undefined
    websocket?: {
      open: (ws: BunWebSocket) => void
      close: (ws: BunWebSocket) => void
      message: (ws: BunWebSocket, msg: string | Uint8Array) => void
    }
  }) => BunServerInstance
}

function getBunRuntime(): BunRuntime {
  const bun = (globalThis as { Bun?: BunRuntime }).Bun
  if (!bun) {
    throw new Error("Bench's native dev/verify server requires Bun (run via `bun` or `bunx --bun`).")
  }
  return bun
}

const VIEWER_INDEX_PATH = (
  existsSync(resolve(import.meta.dirname, "viewer/index.js"))
    ? resolve(import.meta.dirname, "viewer/index.js")
    : resolve(import.meta.dirname, "viewer/index.ts")
).replaceAll("\\", "/")

const mdxCache = new Map<string, { mtimeMs: number; size: number; code: string }>()

function createMdxPlugin(): BunBuildPlugin {
  return {
    name: "bench-mdx",
    setup(build) {
      build.onLoad({ filter: /\.mdx$/ }, async (args) => {
        const stat = statSync(args.path)
        const cached = mdxCache.get(args.path)
        if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
          return { contents: cached.code, loader: "js" }
        }
        const source = readFileSync(args.path, "utf8")
        const compiled = await compileMdx(source, { ...pageMdxOptions, development: false })
        const code = String(compiled)
        mdxCache.set(args.path, { mtimeMs: stat.mtimeMs, size: stat.size, code })
        return { contents: code, loader: "js" }
      })
    }
  }
}

function generateRegistryCode(manifest: ComponentManifest, title: string): string {
  const storyFileSources = new Map<string, ComponentSource | undefined>()
  for (const story of manifest.stories) {
    if (!storyFileSources.has(story.filePath)) {
      storyFileSources.set(story.filePath, story.source)
    }
  }
  const loaders = [...storyFileSources.entries()]
    .map(([filePath, source]) => {
      const absPath = resolveStoryDiskPath(manifest.rootDir, filePath, source).replaceAll("\\", "/")
      return `  ${JSON.stringify(filePath)}: () => import(${JSON.stringify(absPath)}),`
    })
    .join("\n")

  const docLoaders = manifest.components
    .flatMap((component) => {
      const docFile = resolveDocForComponent(manifest.rootDir, component)
      return docFile
        ? [
            `  ${JSON.stringify(component.storyFile)}: () => import(${JSON.stringify(docFile.replaceAll("\\", "/"))}),`
          ]
        : []
    })
    .join("\n")

  return [
    `export const viewerTitle = ${JSON.stringify(title)};`,
    `export const manifest = ${JSON.stringify(manifest)};`,
    `export const storyLoaders = {`,
    loaders,
    `};`,
    `export const docLoaders = {`,
    docLoaders,
    `};`
  ].join("\n")
}

function generateSetupModuleCode(setupFiles: ReadonlyArray<string>): string {
  const imports = setupFiles.map(
    (file, index) => `import * as setup${index} from ${JSON.stringify(file.replaceAll("\\", "/"))};`
  )
  const decoratorsList = setupFiles.map((_, index) => `...(setup${index}.decorators ?? []),`).join(" ")
  const lastIndex = setupFiles.length - 1
  return [
    ...imports,
    `export const decorators = [${decoratorsList}];`,
    `export const pages = ${lastIndex >= 0 ? `setup${lastIndex}.pages` : "undefined"};`
  ].join("\n")
}

function resolvePkg(specifier: string, rootDir: string): string {
  try {
    return createRequire(join(rootDir, "package.json")).resolve(specifier).replaceAll("\\", "/")
  } catch {
    return createRequire(import.meta.url).resolve(specifier).replaceAll("\\", "/")
  }
}

function generateEntryCode(options: {
  rootDir: string
  hasSetup: boolean
  packageName?: string | undefined
  defaultLayout?: ResolvedBenchConfig["defaultLayout"]
  hmr: boolean
}): string {
  const setupBlock = options.hasSetup
    ? [
        `const pathname = window.location.pathname;`,
        `const needsSetup = pathname.startsWith("/story/") || pathname.startsWith("/component/") || pathname.startsWith("/page/");`,
        `const benchSetup = needsSetup ? await import("./setup.ts") : {};`
      ].join("\n")
    : `const benchSetup = {};`

  const hmrBlock = options.hmr
    ? [
        `if (typeof WebSocket !== "undefined") {`,
        `  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";`,
        `  const ws = new WebSocket(proto + "//" + window.location.host + "/__bench_hmr");`,
        `  ws.onmessage = (event) => {`,
        `    if (event.data === "css") {`,
        `      for (const link of document.querySelectorAll('link[rel="stylesheet"]')) {`,
        `        const url = new URL(link.href);`,
        `        url.searchParams.set("t", String(Date.now()));`,
        `        link.href = url.toString();`,
        `      }`,
        `    } else if (event.data === "reload") {`,
        `      window.location.reload();`,
        `    }`,
        `  };`,
        `}`
      ].join("\n")
    : ""

  const reactPath = resolvePkg("react", options.rootDir)
  const reactDomClientPath = resolvePkg("react-dom/client", options.rootDir)

  return [
    `import { StrictMode, createElement } from ${JSON.stringify(reactPath)};`,
    `import { createRoot } from ${JSON.stringify(reactDomClientPath)};`,
    `import { ViewerApp } from ${JSON.stringify(VIEWER_INDEX_PATH)};`,
    `import { docLoaders, manifest, storyLoaders, viewerTitle } from "./registry.ts";`,
    setupBlock,
    hmrBlock,
    `const root = document.getElementById("root");`,
    `if (root) {`,
    `  createRoot(root).render(`,
    `    createElement(`,
    `      StrictMode,`,
    `      null,`,
    `      createElement(ViewerApp, {`,
    `        registry: { title: viewerTitle, manifest, storyLoaders, docLoaders },`,
    `        decorators: benchSetup.decorators,`,
    `        pages: benchSetup.pages,`,
    `        packageName: ${JSON.stringify(options.packageName)},`,
    `        defaultLayout: ${JSON.stringify(options.defaultLayout)}`,
    `      })`,
    `    )`,
    `  );`,
    `}`
  ].join("\n")
}

type BuiltBundleState = {
  manifest: ComponentManifest
  outDir: string
  entryJs: string
  shellCss: ReadonlyArray<string>
  stageCss: ReadonlyArray<string>
}

async function compileBenchBundle(options: {
  config: ResolvedBenchConfig
  outDir: string
  hmr: boolean
  minify: boolean
}): Promise<BuiltBundleState> {
  const bun = getBunRuntime()
  const manifest = buildManifest({
    rootDir: options.config.rootDir,
    storyGlobs: options.config.stories,
    tokensManifest: options.config.tokensManifest,
    compose: options.config.composed
  })

  const setupFiles = [
    ...options.config.composed
      .map((item) => item.setupFile)
      .filter((file): file is string => Boolean(file)),
    ...(options.config.setupFile ? [options.config.setupFile] : [])
  ]
  const hasSetup = setupFiles.length > 0

  const srcDir = join(options.outDir, "_src")
  mkdirSync(srcDir, { recursive: true })
  const entryFile = join(srcDir, "entry.ts")
  const registryFile = join(srcDir, "registry.ts")
  const setupFile = join(srcDir, "setup.ts")

  writeFileSync(
    entryFile,
    generateEntryCode({
      rootDir: options.config.rootDir,
      hasSetup,
      packageName: options.config.packageName,
      defaultLayout: options.config.defaultLayout,
      hmr: options.hmr
    }),
    "utf8"
  )
  writeFileSync(registryFile, generateRegistryCode(manifest, options.config.title), "utf8")
  if (hasSetup) {
    writeFileSync(setupFile, generateSetupModuleCode(setupFiles), "utf8")
  }

  const entrypoints = hasSetup ? [entryFile, setupFile] : [entryFile]
  const result = await bun.build({
    entrypoints,
    outdir: options.outDir,
    splitting: true,
    format: "esm",
    target: "browser",
    sourcemap: options.minify ? "none" : "inline",
    minify: options.minify,
    plugins: [createMdxPlugin()]
  })

  if (!result.success) {
    const details = result.logs.map((log) => log.message ?? String(log)).join("\n")
    throw new Error(`Bench bundle build failed:\n${details}`)
  }

  const relOutputs = result.outputs.map((output) =>
    relative(options.outDir, output.path).replaceAll("\\", "/")
  )
  const entryJs =
    relOutputs.find((file) => basename(file) === "entry.js") ??
    relOutputs.find((file) => file.endsWith(".js")) ??
    "entry.js"
  const cssFiles = relOutputs.filter((file) => file.endsWith(".css"))
  const shellCss = cssFiles.filter((file) => basename(file) === "entry.css")
  const stageCss = cssFiles

  return {
    manifest,
    outDir: options.outDir,
    entryJs,
    shellCss,
    stageCss
  }
}

function renderHtmlPage(options: {
  title: string
  entryJs: string
  cssFiles: ReadonlyArray<string>
  assetPrefix: string
}): string {
  const safeTitle = options.title.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  const links = options.cssFiles
    .map((file) => `    <link rel="stylesheet" href="${options.assetPrefix}${file}" />`)
    .join("\n")
  return [
    `<!doctype html>`,
    `<html lang="en">`,
    `  <head>`,
    `    <meta charset="utf-8" />`,
    `    <meta name="viewport" content="width=device-width, initial-scale=1" />`,
    `    <title>${safeTitle}</title>`,
    `    <link rel="icon" href="data:," />`,
    ...(links ? [links] : []),
    `  </head>`,
    `  <body>`,
    `    <div id="root"></div>`,
    `    <script type="module" src="${options.assetPrefix}${options.entryJs}"></script>`,
    `  </body>`,
    `</html>`
  ].join("\n")
}

async function startBunViewerServer(options: {
  rootDir: string
  host: string
  port: number
  hmr: boolean
  silent: boolean
}): Promise<EphemeralViewerHandle> {
  const bun = getBunRuntime()
  const config = await loadBenchConfig(options.rootDir)
  let buildCounter = 0
  const baseTempDir = mkdtempSync(join(tmpdir(), "bench-bun-"))

  const runBuild = async (): Promise<BuiltBundleState> => {
    buildCounter += 1
    const nextDir = join(baseTempDir, `b${buildCounter}`)
    return compileBenchBundle({
      config,
      outDir: nextDir,
      hmr: options.hmr,
      minify: false
    })
  }

  let current = await runBuild()

  const server = bun.serve({
    hostname: options.host,
    port: options.port,
    websocket: {
      open(ws) {
        ws.subscribe("hmr")
      },
      close(ws) {
        ws.unsubscribe("hmr")
      },
      message() {}
    },
    fetch(req, srv) {
      const url = new URL(req.url)
      const pathname = url.pathname

      if (options.hmr && pathname === "/__bench_hmr") {
        if (srv.upgrade(req)) {
          return undefined
        }
        return new Response("WebSocket upgrade failed", { status: 400 })
      }

      if (pathname === "/manifest.json") {
        return new Response(JSON.stringify(current.manifest, null, 2), {
          headers: {
            "content-type": "application/json; charset=utf-8",
            "access-control-allow-origin": "*",
            "cache-control": "no-store"
          }
        })
      }

      if (pathname === "/llms.txt") {
        return new Response(renderLlmsIndex(config.rootDir, current.manifest), {
          headers: {
            "content-type": "text/plain; charset=utf-8",
            "access-control-allow-origin": "*",
            "cache-control": "no-store"
          }
        })
      }

      const docMdMatch = /^\/component\/([^/]+)\.md$/.exec(pathname)
      if (docMdMatch?.[1]) {
        const slug = decodeURIComponent(docMdMatch[1])
        const component = current.manifest.components.find((item) => slugify(item.title) === slug)
        if (component) {
          return new Response(renderComponentDoc(config.rootDir, component), {
            headers: {
              "content-type": "text/markdown; charset=utf-8",
              "access-control-allow-origin": "*",
              "cache-control": "no-store"
            }
          })
        }
        return new Response(`Component not found: ${slug}\n`, { status: 404 })
      }

      if (pathname.startsWith("/_bench/")) {
        const rel = pathname.slice("/_bench/".length)
        const abs = resolve(current.outDir, rel)
        if (abs.startsWith(current.outDir) && existsSync(abs)) {
          return new Response(bun.file(abs), {
            headers: { "cache-control": "no-store" }
          })
        }
        return new Response("Not found", { status: 404 })
      }

      const isStageRoute =
        pathname.startsWith("/story/") || pathname.startsWith("/component/") || pathname.startsWith("/page/")
      if (pathname === "/" || pathname === "/index.html" || isStageRoute) {
        const html = renderHtmlPage({
          title: config.title,
          entryJs: current.entryJs,
          cssFiles: isStageRoute ? current.stageCss : current.shellCss,
          assetPrefix: "/_bench/"
        })
        return new Response(html, {
          headers: {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "no-store"
          }
        })
      }

      // Serve static files from project root if present.
      const staticCandidate = resolve(config.rootDir, pathname.replace(/^\/+/, ""))
      if (staticCandidate.startsWith(config.rootDir) && existsSync(staticCandidate) && statSync(staticCandidate).isFile()) {
        return new Response(bun.file(staticCandidate))
      }

      return new Response("Not found", { status: 404 })
    }
  })

  const watchers: Array<FSWatcher> = []
  let rebuildTimer: ReturnType<typeof setTimeout> | null = null
  let pendingCssOnly = true

  if (options.hmr) {
    const watchRoots = [config.rootDir, ...config.composed.map((c) => c.rootDir)]
    for (const dir of watchRoots) {
      if (!existsSync(dir)) continue
      try {
        const watcher = watch(dir, { recursive: true }, (_event, filename) => {
          if (!filename) return
          const normalized = filename.replaceAll("\\", "/")
          if (
            normalized.includes("node_modules/") ||
            normalized.includes(".git/") ||
            normalized.startsWith("dist/")
          ) {
            return
          }
          if (!/\.(?:tsx?|jsx?|mdx?|css|json)$/.test(normalized)) {
            return
          }
          if (!normalized.endsWith(".css")) {
            pendingCssOnly = false
          }
          if (rebuildTimer) clearTimeout(rebuildTimer)
          rebuildTimer = setTimeout(() => {
            const cssOnly = pendingCssOnly
            pendingCssOnly = true
            void runBuild()
              .then((next) => {
                const prevDir = current.outDir
                current = next
                server.publish("hmr", cssOnly ? "css" : "reload")
                setTimeout(() => rmSync(prevDir, { recursive: true, force: true }), 1_000)
              })
              .catch((cause: unknown) => {
                if (!options.silent) {
                  console.error("[bench] rebuild failed:", cause instanceof Error ? cause.message : cause)
                }
              })
          }, 40)
        })
        watchers.push(watcher)
      } catch {
        // Recursive watch unsupported on some filesystems; dev server still serves initial build.
      }
    }
  }

  const url = `http://${options.host}:${server.port}`
  if (!options.silent) {
    console.log(`\n  Bench (Bun native) ready at ${url}\n`)
  }

  return {
    url,
    close: async () => {
      if (rebuildTimer) clearTimeout(rebuildTimer)
      for (const watcher of watchers) watcher.close()
      server.stop(true)
      rmSync(baseTempDir, { recursive: true, force: true })
    }
  }
}

export async function startEphemeralViewerServer(rootDir: string): Promise<EphemeralViewerHandle> {
  return startBunViewerServer({
    rootDir,
    host: "127.0.0.1",
    port: 0,
    hmr: false,
    silent: true
  })
}

export async function startBenchDevServer(
  rootDir: string,
  options: { port?: number | undefined; host?: string | undefined } = {}
): Promise<EphemeralViewerHandle> {
  const config = await loadBenchConfig(rootDir)
  return startBunViewerServer({
    rootDir,
    host: options.host ?? "localhost",
    port: options.port ?? config.port,
    hmr: true,
    silent: false
  })
}

export async function buildStaticBench(rootDir: string, outDir: string): Promise<string> {
  const config = await loadBenchConfig(rootDir)
  const resolvedOut = resolve(config.rootDir, outDir)
  rmSync(resolvedOut, { recursive: true, force: true })
  mkdirSync(resolvedOut, { recursive: true })

  const built = await compileBenchBundle({
    config,
    outDir: join(resolvedOut, "_bench"),
    hmr: false,
    minify: true
  })

  writeFileSync(
    join(resolvedOut, "index.html"),
    renderHtmlPage({
      title: config.title,
      entryJs: built.entryJs,
      cssFiles: built.stageCss,
      assetPrefix: "/_bench/"
    }),
    "utf8"
  )
  writeFileSync(join(resolvedOut, "manifest.json"), JSON.stringify(built.manifest, null, 2), "utf8")
  writeFileSync(join(resolvedOut, "llms.txt"), renderLlmsIndex(config.rootDir, built.manifest), "utf8")
  mkdirSync(join(resolvedOut, "component"), { recursive: true })
  for (const component of built.manifest.components) {
    const slug = slugify(component.title)
    writeFileSync(
      join(resolvedOut, "component", `${slug}.md`),
      renderComponentDoc(config.rootDir, component),
      "utf8"
    )
  }
  writeFileSync(
    join(resolvedOut, "_headers"),
    "/manifest.json\n  Access-Control-Allow-Origin: *\n/llms.txt\n  Access-Control-Allow-Origin: *\n",
    "utf8"
  )

  return resolvedOut
}
