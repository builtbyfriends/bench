import type { ReactElement } from "react";
import type { PlaygroundTarget, ViewerDecorator } from "../csf.ts";
import type { ComponentPropDoc } from "../manifest.ts";
type Control = {
    kind: "choice";
    name: string;
    options: ReadonlyArray<string | number>;
    optional: boolean;
} | {
    kind: "boolean";
    name: string;
} | {
    kind: "number";
    name: string;
} | {
    kind: "text";
    name: string;
};
/** The props a person can change by hand: unions of literals, booleans, numbers, and text. */
export declare function controlsFor(props: ReadonlyArray<ComponentPropDoc>, args: Record<string, unknown>): Array<Control>;
export type PlaygroundProps = {
    target: PlaygroundTarget | null;
    props: ReadonlyArray<ComponentPropDoc>;
    decorators: ReadonlyArray<ViewerDecorator>;
    controls?: ReadonlyArray<string> | undefined;
    exclude?: ReadonlyArray<string> | undefined;
    showState?: boolean | undefined;
};
export declare function Playground({ target, props, decorators, controls: includeControls, exclude, showState }: PlaygroundProps): ReactElement | null;
export {};
//# sourceMappingURL=Playground.d.ts.map