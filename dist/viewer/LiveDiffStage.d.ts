import type { ReactElement } from "react";
import type { ViewerTheme } from "./ViewerApp.tsx";
export type LiveDiffMode = "scrubber" | "side" | "diff" | "onion";
export type LiveDiffStageProps = {
    storyId: string;
    beforeBaseUrl: string;
    afterBaseUrl: string;
    theme?: ViewerTheme;
    mode?: LiveDiffMode;
    interact?: boolean;
};
export declare function LiveDiffStage({ storyId, beforeBaseUrl, afterBaseUrl, theme, mode, interact }: LiveDiffStageProps): ReactElement;
//# sourceMappingURL=LiveDiffStage.d.ts.map