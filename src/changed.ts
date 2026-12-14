import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { parseSync } from "oxc-parser"
import { buildManifest } from "./manifest.ts"
import type { StoryEntry } from "./manifest.ts"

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
  const parsed = parseSync(filePath, source)
  const resolved: Array<string> = []

  for (const stmt of parsed.program.body) {
    let specifier: string | undefined
    if (stmt.type === "ImportDeclaration") {
      specifier = stmt.source.value
    } else if (stmt.type === "ExportAllDeclaration") {
      specifier = stmt.source.value
    } else if (stmt.type === "ExportNamedDeclaration" && stmt.source) {
      specifier = stmt.source.value
    }
    if (!specifier) {
      continue
    }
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
  const resolvedRoot = resolve(rootDir)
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
