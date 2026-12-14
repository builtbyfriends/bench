import type { ReactElement } from "react";
import type { ComponentEntry, CompositionNode } from "../manifest.ts";
export declare function CompositionTree({ rootName, currentSlug, nodes, components }: {
    rootName: string;
    currentSlug: string;
    nodes: ReadonlyArray<CompositionNode>;
    components: ReadonlyArray<ComponentEntry>;
}): ReactElement | null;
//# sourceMappingURL=CompositionTree.d.ts.map