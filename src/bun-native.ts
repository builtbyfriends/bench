import { createHash } from "node:crypto"
import { parseSync } from "oxc-parser"

type BunNativeGlobals = {
  hash?: {
    rapidhash?: (input: string | Uint8Array) => bigint
  }
  Glob?: new (pattern: string) => {
    scanSync: (options?: { cwd?: string; absolute?: boolean; onlyFiles?: boolean }) => Iterable<string>
  }
  Transpiler?: new (options: { loader: "ts" | "tsx" | "js" | "jsx" }) => {
    scanImports: (code: string) => Array<{ path: string; kind: string }>
  }
}

function getBun(): BunNativeGlobals | undefined {
  return (globalThis as { Bun?: BunNativeGlobals }).Bun
}

/**
 * Fast 64-bit non-cryptographic hash powered by Bun.hash.rapidhash (native Zig/Rust)
 * with a clean SHA-1 fallback if invoked outside Bun.
 */
export function fastHash64(input: string): string {
  const rapid = getBun()?.hash?.rapidhash
  if (rapid) {
    return rapid(input).toString(36)
  }
  return createHash("sha1").update(input).digest("hex").slice(0, 16)
}

/**
 * Native Bun.Glob scanner (returns null when not running under Bun so callers can fall back).
 */
export function bunScanGlobSync(pattern: string, cwd: string): Array<string> | null {
  const GlobCtor = getBun()?.Glob
  if (!GlobCtor) {
    return null
  }
  const glob = new GlobCtor(pattern)
  return [...glob.scanSync({ cwd, absolute: true, onlyFiles: true })]
}

const transpilerCache = new Map<string, { scanImports: (code: string) => Array<{ path: string; kind: string }> }>()

/**
 * Ultra-fast import specifier scan via native Bun.Transpiler.scanImports(),
 * falling back to oxc-parser outside Bun.
 */
export function fastScanImportSpecifiers(filePath: string, source: string): Array<string> {
  const TranspilerCtor = getBun()?.Transpiler
  if (TranspilerCtor) {
    const loader: "ts" | "tsx" | "js" | "jsx" = filePath.endsWith(".tsx")
      ? "tsx"
      : filePath.endsWith(".ts")
        ? "ts"
        : filePath.endsWith(".jsx")
          ? "jsx"
          : "js"
    let transpiler = transpilerCache.get(loader)
    if (!transpiler) {
      transpiler = new TranspilerCtor({ loader })
      transpilerCache.set(loader, transpiler)
    }
    try {
      return transpiler.scanImports(source).map((item) => item.path)
    } catch {
      // Fall through to oxc-parser if a file has edge-case syntax.
    }
  }

  const parsed = parseSync(filePath, source)
  const specifiers: Array<string> = []
  for (const stmt of parsed.program.body) {
    if (stmt.type === "ImportDeclaration" || stmt.type === "ExportAllDeclaration") {
      specifiers.push(stmt.source.value)
    } else if (stmt.type === "ExportNamedDeclaration" && stmt.source) {
      specifiers.push(stmt.source.value)
    }
  }
  return specifiers
}
