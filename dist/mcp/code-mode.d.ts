import { Runtime } from "psychoscript";
import type { ComponentManifest } from "../manifest.ts";
import type { ViewerBrowserPool } from "./browser.ts";
export type BenchCodeModeContext = {
    rootDir: string;
    scan: () => ComponentManifest;
    pool: ViewerBrowserPool;
    getViewerUrl: () => Promise<string>;
};
export type BenchCodeModeResult = {
    ok: boolean;
    value?: unknown;
    error?: {
        kind: string;
        message: string;
        location?: {
            line: number;
            column: number;
        } | undefined;
    };
    logs: ReadonlyArray<string>;
    durationMs: number;
};
/**
 * Confined Psychoscript VM ("Code Mode") exposing Bench's design-system catalog,
 * Rails checks, composition graph, similarity engine, and headless browser tools.
 * Programs have zero ambient filesystem, network, process, or timer access.
 */
export declare function createBenchCodeModeRuntime(ctx: BenchCodeModeContext): Runtime;
export declare function runBenchCodeModeScript(ctx: BenchCodeModeContext, code: string, timeoutMs?: number): Promise<BenchCodeModeResult>;
//# sourceMappingURL=code-mode.d.ts.map