/**
 * Fast 64-bit non-cryptographic hash powered by Bun.hash.rapidhash (native Zig/Rust)
 * with a clean SHA-1 fallback if invoked outside Bun.
 */
export declare function fastHash64(input: string): string;
/**
 * Native Bun.Glob scanner (returns null when not running under Bun so callers can fall back).
 */
export declare function bunScanGlobSync(pattern: string, cwd: string): Array<string> | null;
/**
 * Ultra-fast import specifier scan via native Bun.Transpiler.scanImports(),
 * falling back to oxc-parser outside Bun.
 */
export declare function fastScanImportSpecifiers(filePath: string, source: string): Array<string>;
//# sourceMappingURL=bun-native.d.ts.map