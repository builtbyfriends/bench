import { createHash } from "node:crypto";
import { parseSync } from "oxc-parser";
function getBun() {
    return globalThis.Bun;
}
/**
 * Fast 64-bit non-cryptographic hash powered by Bun.hash.rapidhash (native Zig/Rust)
 * with a clean SHA-1 fallback if invoked outside Bun.
 */
export function fastHash64(input) {
    const rapid = getBun()?.hash?.rapidhash;
    if (rapid) {
        return rapid(input).toString(36);
    }
    return createHash("sha1").update(input).digest("hex").slice(0, 16);
}
/**
 * Native Bun.Glob scanner (returns null when not running under Bun so callers can fall back).
 */
export function bunScanGlobSync(pattern, cwd) {
    const GlobCtor = getBun()?.Glob;
    if (!GlobCtor) {
        return null;
    }
    const glob = new GlobCtor(pattern);
    return [...glob.scanSync({ cwd, absolute: true, onlyFiles: true })];
}
const transpilerCache = new Map();
/**
 * Ultra-fast import specifier scan via native Bun.Transpiler.scanImports(),
 * falling back to oxc-parser outside Bun.
 */
export function fastScanImportSpecifiers(filePath, source) {
    const TranspilerCtor = getBun()?.Transpiler;
    if (TranspilerCtor) {
        const loader = filePath.endsWith(".tsx")
            ? "tsx"
            : filePath.endsWith(".ts")
                ? "ts"
                : filePath.endsWith(".jsx")
                    ? "jsx"
                    : "js";
        let transpiler = transpilerCache.get(loader);
        if (!transpiler) {
            transpiler = new TranspilerCtor({ loader });
            transpilerCache.set(loader, transpiler);
        }
        try {
            return transpiler.scanImports(source).map((item) => item.path);
        }
        catch {
            // Fall through to oxc-parser if a file has edge-case syntax.
        }
    }
    const parsed = parseSync(filePath, source);
    const specifiers = [];
    for (const stmt of parsed.program.body) {
        if (stmt.type === "ImportDeclaration" || stmt.type === "ExportAllDeclaration") {
            specifiers.push(stmt.source.value);
        }
        else if (stmt.type === "ExportNamedDeclaration" && stmt.source) {
            specifiers.push(stmt.source.value);
        }
    }
    return specifiers;
}
//# sourceMappingURL=bun-native.js.map