import { McpServer } from "@modelcontextprotocol/server";
import type { ComposeScanSource } from "../manifest.ts";
import { ViewerBrowserPool } from "./browser.ts";
export type ComponentViewerMcpOptions = {
    rootDir: string;
    viewerUrl?: string | undefined;
    storyGlobs?: ReadonlyArray<string> | undefined;
    tokensManifest?: string | undefined;
    compose?: ReadonlyArray<ComposeScanSource> | undefined;
    browserPool?: ViewerBrowserPool | undefined;
};
export type ComponentViewerMcpHandle = {
    server: McpServer;
    close: () => Promise<void>;
};
export declare function createComponentViewerMcpServer(options: ComponentViewerMcpOptions): ComponentViewerMcpHandle;
export declare function startStdioMcpServer(options: ComponentViewerMcpOptions): Promise<void>;
//# sourceMappingURL=server.d.ts.map