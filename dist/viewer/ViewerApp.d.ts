import type { ReactElement } from "react";
import type { ChangedReviewPayload } from "../changed.ts";
import type { StoryLayout, StoryModuleValue, ViewerDecorator } from "../csf.ts";
import type { ComponentManifest } from "../manifest.ts";
import type { DocModuleLoader } from "./ComponentDocPage.tsx";
import type { benchAgent } from "./agent.ts";
import type { ViewerPage } from "./pages.ts";
import "./viewer.css";
export type ViewerTheme = "system" | "light" | "dark";
export type StoryModuleExport = StoryModuleValue;
export type StoryModuleLoader = () => Promise<Record<string, StoryModuleExport>>;
export type ViewerRegistry = {
    title: string;
    manifest: ComponentManifest;
    storyLoaders: Record<string, StoryModuleLoader>;
    docLoaders: Record<string, DocModuleLoader>;
};
export type ViewerRuntimeState = {
    status: "loading" | "ready" | "error";
    storyId: string;
    error?: string;
};
declare global {
    interface Window {
        __BENCH_STATE__?: ViewerRuntimeState;
        __BENCH_AGENT__?: typeof benchAgent;
    }
}
export declare function ViewerApp({ registry, pages, decorators, defaultLayout, packageName, initialChanged }: {
    registry: ViewerRegistry;
    pages?: ReadonlyArray<ViewerPage> | undefined;
    decorators?: ReadonlyArray<ViewerDecorator> | undefined;
    defaultLayout?: StoryLayout | undefined;
    packageName?: string | undefined;
    initialChanged?: ChangedReviewPayload | undefined;
}): ReactElement | null;
//# sourceMappingURL=ViewerApp.d.ts.map