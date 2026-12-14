/** Keeps one stylesheet of forced-state copies in step with the page's stylesheets. */
export declare function ensureForcedStates(): void;
export type ForcedState = "hover" | "active" | "focus" | "disabled";
export declare const forcedStates: ReadonlyArray<{
    name: string;
    state: ForcedState;
}>;
/** The control a story's states apply to: the first focusable, clickable element in it. */
export declare const stateTarget: (stage: Element) => HTMLElement | null;
/** Puts an element (and, for hover, press and focus-within, its ancestors up to the stage) into a state. */
export declare function force(target: HTMLElement, stage: HTMLElement, state: ForcedState): void;
//# sourceMappingURL=forced-states.d.ts.map