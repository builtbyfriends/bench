export type EphemeralViewerHandle = {
    url: string;
    close: () => Promise<void>;
};
/**
 * Compile an `.mdx` file to a cached `.mjs` module on disk keyed by rapidhash(source).
 * Avoids paying Shiki + @mdx-js/mdx startup across CLI runs and works natively in Bun HTML routes.
 */
export declare function rewriteMdxImports(code: string, absMdxPath: string, rootDir: string): string;
/**
 * In-memory Bun.build ephemeral server for ultra-fast `bench verify` / `bench render` / `bench inspect`.
 * Zero output files written to disk; chunks are served straight from a RAM Map.
 */
export declare function startEphemeralViewerServer(rootDir: string): Promise<EphemeralViewerHandle>;
/**
 * Interactive `bench dev` server using Bun's native HTMLBundle routes + `development: { hmr: true }`
 * for true React Fast Refresh, instant CSS HMR, and strict shell CSS isolation.
 */
export declare function startBenchDevServer(rootDir: string, options?: {
    port?: number | undefined;
    host?: string | undefined;
}): Promise<EphemeralViewerHandle>;
export declare function buildStaticBench(rootDir: string, outDir: string): Promise<string>;
//# sourceMappingURL=bun-server.d.ts.map