import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { basename, dirname, join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import type { StoryLayout } from "./csf.ts"
import { BENCH_LAYERS } from "./doc-sections.ts"
import type { BenchLayer } from "./doc-sections.ts"

export type BenchApiRules = {
  requireProps?: ReadonlyArray<string> | undefined
  forbidProps?: ReadonlyArray<string> | undefined
}

export type BenchComposeEntry =
  | string
  | {
      package: string
      label?: string | undefined
      stories?: ReadonlyArray<string> | undefined
    }

export type ResolvedComposeSource = {
  package: string
  label: string
  rootDir: string
  stories?: ReadonlyArray<string> | undefined
  setupFile: string | null
}

export type BenchGraphRules = {
  maxProps?: Partial<Record<BenchLayer, number>> | undefined
  maxConditionalBranches?: Partial<Record<BenchLayer, number>> | undefined
  ignoreSmells?: ReadonlyArray<string> | undefined
}

export type BenchConfig = {
  title?: string | undefined
  packageName?: string | undefined
  stories?: ReadonlyArray<string> | undefined
  defaultLayout?: StoryLayout | undefined
  tokensManifest?: string | undefined
  setup?: string | undefined
  port?: number | undefined
  auditPaths?: ReadonlyArray<string> | undefined
  auditIgnore?: ReadonlyArray<string> | undefined
  api?: BenchApiRules | undefined
  graph?: BenchGraphRules | undefined
  compose?: ReadonlyArray<BenchComposeEntry> | undefined
  requireDocs?: boolean | ReadonlyArray<BenchLayer> | undefined
}

export type ResolvedBenchConfig = {
  rootDir: string
  configFile: string | null
  setupFile: string | null
  title: string
  packageName?: string | undefined
  stories?: ReadonlyArray<string> | undefined
  defaultLayout?: StoryLayout | undefined
  tokensManifest?: string | undefined
  port: number
  auditPaths?: ReadonlyArray<string> | undefined
  auditIgnore?: ReadonlyArray<string> | undefined
  api?: BenchApiRules | undefined
  graph?: BenchGraphRules | undefined
  composed: ReadonlyArray<ResolvedComposeSource>
  requireDocs?: boolean | ReadonlyArray<BenchLayer> | undefined
}

function isStringArray(value: unknown): value is ReadonlyArray<string> {
  return Array.isArray(value) && value.every((item) => typeof item === "string")
}

function parseBenchConfig(raw: unknown, configFile: string): BenchConfig {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error(`Invalid Bench config in ${configFile}: expected an object`)
  }
  const obj = raw as Record<string, unknown>
  const out: BenchConfig = {}
  if (obj.title !== undefined) {
    if (typeof obj.title !== "string") throw new Error(`Invalid Bench config in ${configFile}: title must be a string`)
    out.title = obj.title
  }
  if (obj.packageName !== undefined) {
    if (typeof obj.packageName !== "string") throw new Error(`Invalid Bench config in ${configFile}: packageName must be a string`)
    out.packageName = obj.packageName
  }
  if (obj.stories !== undefined) {
    if (!isStringArray(obj.stories)) throw new Error(`Invalid Bench config in ${configFile}: stories must be string[]`)
    out.stories = obj.stories
  }
  if (obj.defaultLayout !== undefined) {
    if (obj.defaultLayout !== "padded" && obj.defaultLayout !== "centered" && obj.defaultLayout !== "fullscreen") {
      throw new Error(`Invalid Bench config in ${configFile}: defaultLayout must be padded | centered | fullscreen`)
    }
    out.defaultLayout = obj.defaultLayout
  }
  if (obj.tokensManifest !== undefined) {
    if (typeof obj.tokensManifest !== "string") throw new Error(`Invalid Bench config in ${configFile}: tokensManifest must be a string`)
    out.tokensManifest = obj.tokensManifest
  }
  if (obj.setup !== undefined) {
    if (typeof obj.setup !== "string") throw new Error(`Invalid Bench config in ${configFile}: setup must be a string`)
    out.setup = obj.setup
  }
  if (obj.port !== undefined) {
    if (typeof obj.port !== "number" || !Number.isInteger(obj.port) || obj.port <= 0) {
      throw new Error(`Invalid Bench config in ${configFile}: port must be a positive integer`)
    }
    out.port = obj.port
  }
  if (obj.auditPaths !== undefined) {
    if (!isStringArray(obj.auditPaths)) throw new Error(`Invalid Bench config in ${configFile}: auditPaths must be string[]`)
    out.auditPaths = obj.auditPaths
  }
  if (obj.auditIgnore !== undefined) {
    if (!isStringArray(obj.auditIgnore)) throw new Error(`Invalid Bench config in ${configFile}: auditIgnore must be string[]`)
    out.auditIgnore = obj.auditIgnore
  }
  if (obj.graph !== undefined) {
    if (typeof obj.graph !== "object" || obj.graph === null || Array.isArray(obj.graph)) {
      throw new Error(`Invalid Bench config in ${configFile}: graph must be an object`)
    }
    const g = obj.graph as Record<string, unknown>
    const validLayers = new Set<string>(BENCH_LAYERS)
    const parseLayerMap = (rawMap: unknown, field: string): Partial<Record<BenchLayer, number>> => {
      if (typeof rawMap !== "object" || rawMap === null || Array.isArray(rawMap)) {
        throw new Error(`Invalid Bench config in ${configFile}: graph.${field} must be an object`)
      }
      const res: Partial<Record<BenchLayer, number>> = {}
      for (const [k, v] of Object.entries(rawMap as Record<string, unknown>)) {
        if (!validLayers.has(k)) {
          throw new Error(`Invalid Bench config in ${configFile}: graph.${field} key "${k}" must be one of ${BENCH_LAYERS.join(", ")}`)
        }
        if (typeof v !== "number" || !Number.isInteger(v) || v < 0) {
          throw new Error(`Invalid Bench config in ${configFile}: graph.${field}.${k} must be a non-negative integer`)
        }
        res[k as BenchLayer] = v
      }
      return res
    }
    const graphRules: BenchGraphRules = {}
    if (g.maxProps !== undefined) graphRules.maxProps = parseLayerMap(g.maxProps, "maxProps")
    if (g.maxConditionalBranches !== undefined) {
      graphRules.maxConditionalBranches = parseLayerMap(g.maxConditionalBranches, "maxConditionalBranches")
    }
    if (g.ignoreSmells !== undefined) {
      if (!isStringArray(g.ignoreSmells)) {
        throw new Error(`Invalid Bench config in ${configFile}: graph.ignoreSmells must be string[]`)
      }
      graphRules.ignoreSmells = g.ignoreSmells
    }
    out.graph = graphRules
  }
  if (obj.requireDocs !== undefined) {
    if (typeof obj.requireDocs === "boolean") {
      out.requireDocs = obj.requireDocs
    } else if (isStringArray(obj.requireDocs)) {
      const valid = new Set<string>(BENCH_LAYERS)
      for (const layer of obj.requireDocs) {
        if (!valid.has(layer)) {
          throw new Error(
            `Invalid Bench config in ${configFile}: requireDocs layer "${layer}" must be one of ${BENCH_LAYERS.join(", ")}`
          )
        }
      }
      out.requireDocs = obj.requireDocs as ReadonlyArray<BenchLayer>
    } else {
      throw new Error(`Invalid Bench config in ${configFile}: requireDocs must be boolean or BenchLayer[]`)
    }
  }
  if (obj.api !== undefined) {
    if (typeof obj.api !== "object" || obj.api === null || Array.isArray(obj.api)) {
      throw new Error(`Invalid Bench config in ${configFile}: api must be an object`)
    }
    const rawApi = obj.api as Record<string, unknown>
    const api: BenchApiRules = {}
    if (rawApi.requireProps !== undefined) {
      if (!isStringArray(rawApi.requireProps)) {
        throw new Error(`Invalid Bench config in ${configFile}: api.requireProps must be string[]`)
      }
      api.requireProps = rawApi.requireProps
    }
    if (rawApi.forbidProps !== undefined) {
      if (!isStringArray(rawApi.forbidProps)) {
        throw new Error(`Invalid Bench config in ${configFile}: api.forbidProps must be string[]`)
      }
      api.forbidProps = rawApi.forbidProps
    }
    out.api = api
  }
  if (obj.compose !== undefined) {
    if (!Array.isArray(obj.compose)) {
      throw new Error(`Invalid Bench config in ${configFile}: compose must be an array`)
    }
    const entries: Array<BenchComposeEntry> = []
    for (const item of obj.compose) {
      if (typeof item === "string") {
        entries.push(item)
        continue
      }
      if (typeof item !== "object" || item === null || Array.isArray(item)) {
        throw new Error(`Invalid Bench config in ${configFile}: compose entries must be string or { package, label?, stories? }`)
      }
      const rec = item as Record<string, unknown>
      if (typeof rec.package !== "string" || rec.package.trim().length === 0) {
        throw new Error(`Invalid Bench config in ${configFile}: compose entry requires a non-empty package string`)
      }
      if (rec.label !== undefined && typeof rec.label !== "string") {
        throw new Error(`Invalid Bench config in ${configFile}: compose.label must be a string`)
      }
      if (rec.stories !== undefined && !isStringArray(rec.stories)) {
        throw new Error(`Invalid Bench config in ${configFile}: compose.stories must be string[]`)
      }
      entries.push({
        package: rec.package,
        label: rec.label,
        stories: rec.stories
      })
    }
    out.compose = entries
  }
  return out
}

const CONFIG_CANDIDATES = [
  "bench.config.ts",
  "bench.config.mts",
  "bench.config.js",
  "bench.config.mjs",
  "bench.config.json"
] as const

const SETUP_CANDIDATES = [
  "bench.setup.tsx",
  "bench.setup.ts",
  "bench/setup.tsx",
  "bench/setup.ts",
  ".bench/setup.tsx",
  ".bench/setup.ts"
] as const

export function defineConfig(config: BenchConfig): BenchConfig {
  return config
}

function readPackageName(rootDir: string): string | undefined {
  const pkgPath = resolve(rootDir, "package.json")
  if (!existsSync(pkgPath)) {
    return undefined
  }
  try {
    const parsed: unknown = JSON.parse(readFileSync(pkgPath, "utf8"))
    if (typeof parsed === "object" && parsed !== null && "name" in parsed && typeof parsed.name === "string") {
      return parsed.name
    }
    return undefined
  } catch {
    return undefined
  }
}

export function findBenchConfigFile(rootDir: string): string | null {
  for (const name of CONFIG_CANDIDATES) {
    const full = resolve(rootDir, name)
    if (existsSync(full)) {
      return full
    }
  }
  return null
}

export function findBenchSetupFile(rootDir: string, explicit?: string): string | null {
  if (explicit) {
    const full = resolve(rootDir, explicit)
    return existsSync(full) ? full : null
  }
  for (const name of SETUP_CANDIDATES) {
    const full = resolve(rootDir, name)
    if (existsSync(full)) {
      return full
    }
  }
  return null
}

function resolveComposedPackageDir(absRoot: string, spec: string): string | null {
  if (spec.startsWith(".") || spec.startsWith("/")) {
    const candidate = resolve(absRoot, spec)
    return existsSync(candidate) ? candidate : null
  }
  try {
    const req = createRequire(join(absRoot, "package.json"))
    const pkgJson = req.resolve(`${spec}/package.json`)
    return dirname(pkgJson)
  } catch {
    return null
  }
}

async function resolveComposedSources(
  absRoot: string,
  entries: ReadonlyArray<BenchComposeEntry> | undefined
): Promise<Array<ResolvedComposeSource>> {
  if (!entries || entries.length === 0) {
    return []
  }
  const out: Array<ResolvedComposeSource> = []
  for (const entry of entries) {
    const spec = typeof entry === "string" ? entry : entry.package
    const dir = resolveComposedPackageDir(absRoot, spec)
    if (!dir) {
      throw new Error(`Could not resolve composed Bench package "${spec}" from ${absRoot}.`)
    }
    const nested = await loadBenchConfig(dir, true)
    const pkgName = nested.packageName ?? readPackageName(dir) ?? (spec.startsWith(".") ? basename(dir) : spec)
    const label = (typeof entry === "object" && entry.label) || pkgName
    out.push({
      package: pkgName,
      label,
      rootDir: dir,
      stories: (typeof entry === "object" && entry.stories) || nested.stories,
      setupFile: nested.setupFile
    })
  }
  return out
}

export async function loadBenchConfig(
  rootDir: string,
  skipCompose = false
): Promise<ResolvedBenchConfig> {
  const absRoot = resolve(rootDir)
  const configFile = findBenchConfigFile(absRoot)
  let rawConfig: BenchConfig = {}

  if (configFile) {
    const rawValue: unknown = configFile.endsWith(".json")
      ? JSON.parse(readFileSync(configFile, "utf8"))
      : await import(/* @vite-ignore */ pathToFileURL(configFile).href).then(
          (mod: { default?: unknown }) => mod.default ?? mod
        )
    rawConfig = parseBenchConfig(rawValue, configFile)
  }

  const pkgName = readPackageName(absRoot)
  const setupFile = findBenchSetupFile(absRoot, rawConfig.setup)
  const composed = skipCompose ? [] : await resolveComposedSources(absRoot, rawConfig.compose)

  return {
    rootDir: absRoot,
    configFile,
    setupFile,
    title: rawConfig.title ?? pkgName ?? "Bench",
    packageName: rawConfig.packageName ?? pkgName,
    stories: rawConfig.stories,
    defaultLayout: rawConfig.defaultLayout,
    tokensManifest: rawConfig.tokensManifest,
    port: rawConfig.port ?? 6062,
    auditPaths: rawConfig.auditPaths,
    auditIgnore: rawConfig.auditIgnore,
    api: rawConfig.api,
    graph: rawConfig.graph,
    composed,
    requireDocs: rawConfig.requireDocs
  }
}
