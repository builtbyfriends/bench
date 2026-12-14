export type EphemeralViewerHandle = {
    url: string;
    close: () => Promise<void>;
};
export declare function startEphemeralViewerServer(rootDir: string): Promise<EphemeralViewerHandle>;
export declare function startBenchDevServer(rootDir: string, options?: {
    port?: number | undefined;
    host?: string | undefined;
}): Promise<EphemeralViewerHandle>;
export declare function buildStaticBench(rootDir: string, outDir: string): Promise<string>;
//# sourceMappingURL=ephemeral-server.d.ts.map