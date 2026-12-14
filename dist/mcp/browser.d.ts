export type ScreenshotFormat = "png" | "webp" | "jpeg";
export type ScreenshotCrop = "viewport" | "component";
export type RenderStoryOptions = {
    viewerUrl: string;
    storyId: string;
    theme: "light" | "dark";
    width?: number | undefined;
    height?: number | undefined;
    scale?: number | undefined;
    format?: ScreenshotFormat | undefined;
    quality?: number | undefined;
    crop?: ScreenshotCrop | undefined;
    includeScreenshot?: boolean | undefined;
    includeA11y?: boolean | undefined;
    includeAria?: boolean | undefined;
};
export type AxeViolationSummary = {
    id: string;
    impact: string | null;
    help: string;
    helpUrl: string;
    nodes: number;
    examples: ReadonlyArray<{
        target: string;
        html: string;
        summary: string;
    }>;
};
export type StoryLayoutMetrics = {
    viewportWidth: number;
    viewportHeight: number;
    scrollWidth: number;
    scrollHeight: number;
    overflowX: boolean;
    overflowY: boolean;
};
export type RenderStoryResult = {
    storyId: string;
    theme: "light" | "dark";
    url: string;
    ok: boolean;
    runtimeError?: string;
    consoleErrors: ReadonlyArray<string>;
    pageErrors: ReadonlyArray<string>;
    metrics: StoryLayoutMetrics;
    screenshotBase64?: string;
    screenshotFormat?: ScreenshotFormat;
    screenshotMimeType?: string;
    scale?: number;
    ariaSnapshot?: string;
    a11yViolations?: ReadonlyArray<AxeViolationSummary>;
    pinIssues: ReadonlyArray<string>;
    clippedContent: ReadonlyArray<string>;
    emptyRender?: string;
};
export declare function blockingA11yViolations(result: RenderStoryResult): ReadonlyArray<AxeViolationSummary>;
export declare function screenshotExtensionFor(format: ScreenshotFormat): string;
export declare function encodeScreenshotBuffer(pngBuffer: Buffer, format?: ScreenshotFormat, quality?: number): Promise<Buffer>;
declare global {
    interface Window {
        axe?: {
            run: () => Promise<{
                violations: Array<{
                    id: string;
                    impact: string | null;
                    help: string;
                    helpUrl: string;
                    nodes: Array<{
                        target: Array<unknown>;
                        html: string;
                        failureSummary?: string;
                    }>;
                }>;
            }>;
        };
    }
}
export declare class ViewerBrowserPool {
    private browserPromise;
    private readonly warmPages;
    private readonly primedOrigins;
    private getBrowser;
    private acquireWarmPage;
    private releaseWarmPage;
    renderStory(options: RenderStoryOptions): Promise<RenderStoryResult>;
    close(): Promise<void>;
}
//# sourceMappingURL=browser.d.ts.map