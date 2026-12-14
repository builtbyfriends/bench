import type { PluginOption } from "vite";
import type { StoryLayout } from "./csf.ts";
export declare const VIRTUAL_REGISTRY_ID = "virtual:bench/registry";
export declare const VIRTUAL_ENTRY_ID = "virtual:bench/entry";
export type ComponentViewerPluginOptions = {
    rootDir?: string | undefined;
    stories?: ReadonlyArray<string> | undefined;
    title?: string | undefined;
    packageName?: string | undefined;
    defaultLayout?: StoryLayout | undefined;
    tokensManifest?: string | undefined;
    setupFile?: string | null | undefined;
    virtualEntry?: boolean | undefined;
};
export declare function componentViewer(options?: ComponentViewerPluginOptions): Array<PluginOption>;
//# sourceMappingURL=vite.d.ts.map