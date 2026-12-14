import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { parseSync } from "oxc-parser"
import { fastScanImportSpecifiers } from "./bun-native.ts"
import { buildManifest, slugify } from "./manifest.ts"
import type { ComponentEntry, ComponentManifest, StoryEntry } from "./manifest.ts"

export type ChangedStoriesResult = {
  base: string
  changedFiles: ReadonlyArray<string>
  affectedStories: ReadonlyArray<StoryEntry>
}

function resolveRelativeImport(fromFile: string, specifier: string): string | undefined {
  if (!specifier.startsWith(".")) {
    return undefined
  }
  const base = resolve(dirname(fromFile), specifier)
  const candidates = [
    base,
    `${base}.tsx`,
    `${base}.ts`,
    `${base}.jsx`,
    `${base}.js`,
    `${base}.css`,
    join(base, "index.tsx"),
    join(base, "index.ts"),
    join(base, "index.jsx"),
    join(base, "index.js")
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return candidate
    }
  }
  return undefined
}

function readDirectImports(filePath: string): Array<string> {
  if (!/\.[cm]?[jt]sx?$/.test(filePath) || !existsSync(filePath)) {
    return []
  }
  const source = readFileSync(filePath, "utf8")
  const specifiers = fastScanImportSpecifiers(filePath, source)
  const resolved: Array<string> = []

  for (const specifier of specifiers) {
    const target = resolveRelativeImport(filePath, specifier)
    if (target) {
      resolved.push(target)
    }
  }

  return resolved
}

function collectTransitiveDependencies(
  entryFile: string,
  cache: Map<string, ReadonlyArray<string>>
): Set<string> {
  const visited = new Set<string>()
  const stack: Array<string> = [entryFile]

  while (stack.length > 0) {
    const current = stack.pop()
    if (!current || visited.has(current)) {
      continue
    }
    visited.add(current)
    let imports = cache.get(current)
    if (!imports) {
      imports = readDirectImports(current)
      cache.set(current, imports)
    }
    for (const dep of imports) {
      if (!visited.has(dep)) {
        stack.push(dep)
      }
    }
  }

  return visited
}

export function findAffectedStories(
  rootDir: string,
  changedFiles: ReadonlyArray<string>
): ReadonlyArray<StoryEntry> {
  const resolvedRoot = resolve(rootDir)
  const changedSet = new Set(changedFiles.map((file) => resolve(resolvedRoot, file)))
  if (changedSet.size === 0) {
    return []
  }

  const manifest = buildManifest({ rootDir: resolvedRoot })
  const importCache = new Map<string, ReadonlyArray<string>>()
  const affected: Array<StoryEntry> = []

  for (const component of manifest.components) {
    const absStoryFile = resolve(resolvedRoot, component.storyFile)
    const deps = collectTransitiveDependencies(absStoryFile, importCache)
    let touched = false
    for (const dep of deps) {
      if (changedSet.has(dep)) {
        touched = true
        break
      }
    }
    if (touched) {
      affected.push(...component.stories)
    }
  }

  return affected
}

export function findChangedStoriesAgainstGit(rootDir: string, baseRef = "HEAD"): ChangedStoriesResult {
  const resolvedRoot = existsSync(rootDir) ? realpathSync(resolve(rootDir)) : resolve(rootDir)
  const gitRoot = execFileSync("git", ["rev-parse", "--show-toplevel"], {
    cwd: resolvedRoot,
    encoding: "utf8"
  }).trim()

  const trackedRaw = execFileSync("git", ["diff", "--name-only", baseRef], {
    cwd: gitRoot,
    encoding: "utf8"
  })
  const untrackedRaw = execFileSync("git", ["ls-files", "--others", "--exclude-standard"], {
    cwd: gitRoot,
    encoding: "utf8"
  })

  const absChanged = [...trackedRaw.split(/\r?\n/), ...untrackedRaw.split(/\r?\n/)].flatMap((line) => {
    const trimmed = line.trim()
    return trimmed.length > 0 ? [resolve(gitRoot, trimmed)] : []
  })

  const uniqueAbs = [...new Set(absChanged)].toSorted()
  const relChanged = uniqueAbs.map((absPath) => relative(resolvedRoot, absPath).replaceAll("\\", "/"))
  const affectedStories = findAffectedStories(resolvedRoot, uniqueAbs)

  return {
    base: baseRef,
    changedFiles: relChanged,
    affectedStories
  }
}

export type ChangedComponentDiff = {
  slug: string
  name: string
  files: ReadonlyArray<string>
  addedProps: ReadonlyArray<string>
  removedProps: ReadonlyArray<string>
  changedProps: ReadonlyArray<string>
  addedStories: ReadonlyArray<string>
  removedStories: ReadonlyArray<string>
  summary: string
}

export type ChangedReviewPayload = {
  available: boolean
  base: string
  changedFiles: ReadonlyArray<string>
  affectedSlugs: ReadonlyArray<string>
  affectedStoryIds: ReadonlyArray<string>
  components: Record<string, ChangedComponentDiff>
}

function readGitFileAtRef(gitRoot: string, absPath: string, baseRef: string): string | null {
  const gitRel = relative(gitRoot, absPath).replaceAll("\\", "/")
  if (gitRel.startsWith("..")) return null
  try {
    return execFileSync("git", ["show", `${baseRef}:${gitRel}`], {
      cwd: gitRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    })
  } catch {
    return null
  }
}

function extractPropTypesFromSource(source: string, componentName: string): Map<string, string> {
  const out = new Map<string, string>()
  try {
    const parsed = parseSync("comp.tsx", source, { sourceType: "module" })
    const targetNames = new Set([`${componentName}Props`, "Props"])
    const readMembers = (members: ReadonlyArray<Record<string, unknown>>): void => {
      for (const member of members) {
        if (member.type !== "TSPropertySignature") continue
        const key = member.key as { type?: string; name?: string; value?: string } | undefined
        const name = key?.type === "Identifier" ? key.name : key?.type === "Literal" ? String(key.value) : undefined
        if (!name) continue
        const typeAnn = member.typeAnnotation as { typeAnnotation?: { start?: number; end?: number } } | undefined
        const start = typeAnn?.typeAnnotation?.start
        const end = typeAnn?.typeAnnotation?.end
        const typeText =
          typeof start === "number" && typeof end === "number"
            ? source.slice(start, end).replace(/\s+/g, " ").trim()
            : "unknown"
        const optional = member.optional === true ? "?" : ""
        out.set(name, `${optional}:${typeText}`)
      }
    }
    for (const stmt of parsed.program.body as unknown as ReadonlyArray<Record<string, unknown>>) {
      const decl = (stmt.type === "ExportNamedDeclaration" ? stmt.declaration : stmt) as
        | Record<string, unknown>
        | undefined
      if (!decl) continue
      const id = decl.id as { name?: string } | undefined
      if (!id?.name || !targetNames.has(id.name)) continue
      if (decl.type === "TSInterfaceDeclaration") {
        const body = decl.body as { body?: ReadonlyArray<Record<string, unknown>> } | undefined
        if (body?.body) readMembers(body.body)
      } else if (decl.type === "TSTypeAliasDeclaration") {
        const ann = decl.typeAnnotation as { type?: string; members?: ReadonlyArray<Record<string, unknown>> } | undefined
        if (ann?.type === "TSTypeLiteral" && ann.members) readMembers(ann.members)
      }
    }
  } catch {
    // Ignore parse failures on partial edits
  }
  return out
}

function extractStoryExportsFromSource(source: string): Set<string> {
  const names = new Set<string>()
  try {
    const parsed = parseSync("story.tsx", source, { sourceType: "module" })
    for (const stmt of parsed.program.body as unknown as ReadonlyArray<Record<string, unknown>>) {
      if (stmt.type !== "ExportNamedDeclaration") continue
      const decl = stmt.declaration as Record<string, unknown> | undefined
      if (!decl) continue
      if (decl.type === "VariableDeclaration") {
        for (const item of (decl.declarations as ReadonlyArray<Record<string, unknown>>) ?? []) {
          const id = item.id as { name?: string } | undefined
          if (id?.name) names.add(id.name)
        }
      } else if (decl.type === "FunctionDeclaration") {
        const id = decl.id as { name?: string } | undefined
        if (id?.name) names.add(id.name)
      }
    }
  } catch {
    // Ignore parse failures on partial edits
  }
  return names
}

function formatDiffSummary(diff: {
  files: ReadonlyArray<string>
  addedProps: ReadonlyArray<string>
  removedProps: ReadonlyArray<string>
  changedProps: ReadonlyArray<string>
  addedStories: ReadonlyArray<string>
  removedStories: ReadonlyArray<string>
}): string {
  const parts: Array<string> = []
  if (diff.addedProps.length > 0) parts.push(`+${diff.addedProps.length} prop${diff.addedProps.length === 1 ? "" : "s"}`)
  if (diff.removedProps.length > 0) parts.push(`-${diff.removedProps.length} prop${diff.removedProps.length === 1 ? "" : "s"}`)
  if (diff.changedProps.length > 0) parts.push(`~${diff.changedProps.length} prop${diff.changedProps.length === 1 ? "" : "s"}`)
  if (diff.addedStories.length > 0) parts.push(`+${diff.addedStories.length} stor${diff.addedStories.length === 1 ? "y" : "ies"}`)
  if (diff.removedStories.length > 0) parts.push(`-${diff.removedStories.length} stor${diff.removedStories.length === 1 ? "y" : "ies"}`)
  if (parts.length === 0) {
    parts.push(`${diff.files.length} file${diff.files.length === 1 ? "" : "s"}`)
  }
  return `Changed · ${parts.join(" · ")}`
}

export function computeChangedReviewPayload(
  rootDir: string,
  manifest?: ComponentManifest,
  baseRef = "HEAD"
): ChangedReviewPayload {
  const resolvedRoot = existsSync(rootDir) ? realpathSync(resolve(rootDir)) : resolve(rootDir)
  let gitRoot: string
  try {
    gitRoot = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd: resolvedRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    }).trim()
  } catch {
    return {
      available: false,
      base: baseRef,
      changedFiles: [],
      affectedSlugs: [],
      affectedStoryIds: [],
      components: {}
    }
  }

  let trackedRaw = ""
  let untrackedRaw = ""
  try {
    trackedRaw = execFileSync("git", ["diff", "--name-only", baseRef], {
      cwd: gitRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    })
    untrackedRaw = execFileSync("git", ["ls-files", "--others", "--exclude-standard"], {
      cwd: gitRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    })
  } catch {
    return {
      available: false,
      base: baseRef,
      changedFiles: [],
      affectedSlugs: [],
      affectedStoryIds: [],
      components: {}
    }
  }

  const absChanged = [...trackedRaw.split(/\r?\n/), ...untrackedRaw.split(/\r?\n/)].flatMap((line) => {
    const trimmed = line.trim()
    return trimmed.length > 0 ? [resolve(gitRoot, trimmed)] : []
  })
  const uniqueAbs = [...new Set(absChanged)].toSorted()
  const changedSet = new Set(uniqueAbs)
  const relChanged = uniqueAbs.map((absPath) => relative(resolvedRoot, absPath).replaceAll("\\", "/"))

  const activeManifest = manifest ?? buildManifest({ rootDir: resolvedRoot })
  const importCache = new Map<string, ReadonlyArray<string>>()
  const affectedSlugs: Array<string> = []
  const affectedStoryIds: Array<string> = []
  const components: Record<string, ChangedComponentDiff> = {}

  for (const component of activeManifest.components as ReadonlyArray<ComponentEntry>) {
    if (component.source) continue
    const absStoryFile = resolve(resolvedRoot, component.storyFile)
    const deps = collectTransitiveDependencies(absStoryFile, importCache)
    const mdxCandidate = absStoryFile.replace(/\.stories\.[jt]sx?$/, ".mdx")
    if (existsSync(mdxCandidate)) {
      deps.add(mdxCandidate)
    }

    const touchedAbs: Array<string> = []
    for (const dep of deps) {
      if (changedSet.has(dep)) {
        touchedAbs.push(dep)
      }
    }
    if (touchedAbs.length === 0) continue

    const slug = slugify(component.title)
    affectedSlugs.push(slug)
    for (const story of component.stories) {
      affectedStoryIds.push(story.id)
    }

    const addedProps: Array<string> = []
    const removedProps: Array<string> = []
    const changedProps: Array<string> = []
    if (component.componentFile) {
      const absCompFile = resolve(resolvedRoot, component.componentFile)
      if (changedSet.has(absCompFile) && existsSync(absCompFile)) {
        const prevSrc = readGitFileAtRef(gitRoot, absCompFile, baseRef)
        if (prevSrc !== null) {
          const prevProps = extractPropTypesFromSource(prevSrc, component.name)
          const currProps = extractPropTypesFromSource(readFileSync(absCompFile, "utf8"), component.name)
          for (const [name, sig] of currProps) {
            if (!prevProps.has(name)) addedProps.push(name)
            else if (prevProps.get(name) !== sig) changedProps.push(name)
          }
          for (const name of prevProps.keys()) {
            if (!currProps.has(name)) removedProps.push(name)
          }
        }
      }
    }

    const addedStories: Array<string> = []
    const removedStories: Array<string> = []
    if (changedSet.has(absStoryFile) && existsSync(absStoryFile)) {
      const prevStorySrc = readGitFileAtRef(gitRoot, absStoryFile, baseRef)
      if (prevStorySrc !== null) {
        const prevStories = extractStoryExportsFromSource(prevStorySrc)
        const currStories = extractStoryExportsFromSource(readFileSync(absStoryFile, "utf8"))
        for (const name of currStories) {
          if (!prevStories.has(name)) addedStories.push(name)
        }
        for (const name of prevStories) {
          if (!currStories.has(name)) removedStories.push(name)
        }
      }
    }

    const touchedRel = touchedAbs.map((p) => relative(resolvedRoot, p).replaceAll("\\", "/")).toSorted()
    components[slug] = {
      slug,
      name: component.name,
      files: touchedRel,
      addedProps: addedProps.toSorted(),
      removedProps: removedProps.toSorted(),
      changedProps: changedProps.toSorted(),
      addedStories: addedStories.toSorted(),
      removedStories: removedStories.toSorted(),
      summary: formatDiffSummary({
        files: touchedRel,
        addedProps,
        removedProps,
        changedProps,
        addedStories,
        removedStories
      })
    }
  }

  return {
    available: true,
    base: baseRef,
    changedFiles: relChanged,
    affectedSlugs: affectedSlugs.toSorted(),
    affectedStoryIds: affectedStoryIds.toSorted(),
    components
  }
}
