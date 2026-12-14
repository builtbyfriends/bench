export type PixelDiffOptions = {
    threshold?: number;
    includeAA?: boolean;
};
export type PngDiffResult = {
    identical: boolean;
    width: number;
    height: number;
    beforeWidth: number;
    beforeHeight: number;
    afterWidth: number;
    afterHeight: number;
    diffPixels: number;
    totalPixels: number;
    diffRatio: number;
    diffPng?: Buffer;
};
export type VisualDiffStatus = "changed" | "unchanged" | "added" | "removed";
export type VisualDiffEntry = {
    key: string;
    storyId: string;
    theme: string;
    status: VisualDiffStatus;
    diffPixels: number;
    totalPixels: number;
    diffRatio: number;
    width?: number;
    height?: number;
    beforePath?: string;
    afterPath?: string;
    diffPath?: string;
};
export type PixelDiffReport = {
    generatedAt: string;
    durationMs: number;
    totalChecked: number;
    changedCount: number;
    addedCount: number;
    removedCount: number;
    unchangedCount: number;
    entries: ReadonlyArray<VisualDiffEntry>;
};
export declare function diffPngBuffers(beforePng: Buffer, afterPng: Buffer, options?: PixelDiffOptions): PngDiffResult;
export declare function compareShotDirectories(beforeDir: string, afterDir: string, outDir: string, options?: PixelDiffOptions): PixelDiffReport;
/** Native SIMD (sharp) + parallel directory diff for `bench pixel-diff`. */
export declare function compareShotDirectoriesAsync(beforeDir: string, afterDir: string, outDir: string, options?: PixelDiffOptions): Promise<PixelDiffReport>;
//# sourceMappingURL=pixel-diff.d.ts.map