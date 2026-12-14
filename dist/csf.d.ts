import type { ComponentType, ReactElement, ReactNode } from "react";
export declare const STORY_SYMBOL: unique symbol;
export declare const META_SYMBOL: unique symbol;
export declare const PREVIEW_SYMBOL: unique symbol;
export type StoryLayout = "centered" | "fullscreen" | "padded";
export type ViewerDocsParameters = {
    description?: string;
    subtitle?: string;
};
type ViewerStageParameter = string | {
    width?: string;
    height?: string;
    backdrop?: string;
};
export type ViewerParameters = {
    layout?: StoryLayout;
    stage?: ViewerStageParameter;
    backgrounds?: {
        default?: string;
        values?: Array<{
            name: string;
            value: string;
        }>;
    };
    viewport?: {
        width?: number;
        height?: number;
    };
    docs?: ViewerDocsParameters;
    /** Bench draws a story with a control in its hover, pressed, focus and disabled states beside its rest state; false draws it at rest only. */
    states?: false;
};
export type StoryArgs = Record<string, never>;
export type StoryContext<TArgs = StoryArgs> = {
    args: TArgs;
    parameters: ViewerParameters;
    title?: string | undefined;
    name?: string | undefined;
    tags: ReadonlyArray<string>;
};
export type StoryFn<TArgs = StoryArgs> = (args?: Partial<TArgs>) => ReactElement;
export type Decorator<TArgs = StoryArgs> = (story: StoryFn<TArgs>, context: StoryContext<TArgs>) => ReactElement;
export type PlayContext<TArgs = StoryArgs> = StoryContext<TArgs> & {
    canvasElement: HTMLElement;
};
export type PlayFn<TArgs = StoryArgs> = (context: PlayContext<TArgs>) => Promise<void> | void;
export type RenderFn<TArgs = StoryArgs> = (args: TArgs, context: StoryContext<TArgs>) => ReactElement;
export type StorySortEntry = string | ReadonlyArray<string>;
export type MainConfig = {
    stories: ReadonlyArray<string>;
    title?: string;
    staticDirs?: ReadonlyArray<string | {
        from: string;
        to: string;
    }>;
    storySorts?: ReadonlyArray<{
        order: ReadonlyArray<StorySortEntry>;
    }>;
    tokensManifest?: string;
};
export declare function defineMain<TConfig extends MainConfig>(config: TConfig): TConfig;
export type PreviewConfig<TPreviewArgs = StoryArgs> = {
    decorators?: ReadonlyArray<Decorator<TPreviewArgs>>;
    parameters?: ViewerParameters;
    args?: Partial<TPreviewArgs>;
    tags?: ReadonlyArray<string>;
};
type AnyComponent = ComponentType<never>;
type PropsOf<TComponent> = TComponent extends ComponentType<infer TProps> ? TProps : StoryArgs;
export type MetaInput<TComponent, TArgs> = {
    title?: string;
    component?: TComponent;
    args?: NoInfer<Partial<TArgs>>;
    decorators?: ReadonlyArray<Decorator<NoInfer<TArgs>>>;
    parameters?: ViewerParameters;
    tags?: ReadonlyArray<string>;
    render?: RenderFn<NoInfer<TArgs>>;
};
export type StoryInput<TArgs> = {
    name?: string;
    args?: Partial<TArgs>;
    decorators?: ReadonlyArray<Decorator<TArgs>>;
    parameters?: ViewerParameters;
    tags?: ReadonlyArray<string>;
    render?: RenderFn<TArgs>;
    play?: PlayFn<TArgs>;
};
export type ComposedStory<TComponent, TArgs> = {
    title?: string | undefined;
    name?: string | undefined;
    component?: TComponent | undefined;
    args: Partial<TArgs>;
    decorators: ReadonlyArray<Decorator<TArgs>>;
    parameters: ViewerParameters;
    tags: ReadonlyArray<string>;
    render?: RenderFn<TArgs> | undefined;
    play?: PlayFn<TArgs> | undefined;
};
export type CsfStory<TComponent, TArgs> = {
    readonly [STORY_SYMBOL]: true;
    readonly input: StoryInput<TArgs>;
    readonly composed: ComposedStory<TComponent, TArgs>;
    readonly Component: (overrideProps?: Partial<TArgs>) => ReactElement;
    readonly extend: (overrides: StoryInput<TArgs>) => CsfStory<TComponent, TArgs>;
    readonly run: (canvasElement?: HTMLElement) => Promise<void>;
};
export type CsfMeta<TComponent, TArgs> = {
    readonly [META_SYMBOL]: true;
    readonly input: MetaInput<TComponent, TArgs>;
    readonly story: (input?: StoryInput<TArgs>) => CsfStory<TComponent, TArgs>;
};
export type CsfPreview<TPreviewArgs = StoryArgs> = {
    readonly [PREVIEW_SYMBOL]: true;
    readonly input: PreviewConfig<TPreviewArgs>;
    readonly meta: <TComponent extends AnyComponent | undefined = undefined>(input: MetaInput<TComponent, PropsOf<TComponent>>) => CsfMeta<TComponent, PropsOf<TComponent>>;
    readonly type: <TExtra extends {
        args?: object;
    }>() => {
        readonly meta: <TComponent extends AnyComponent | undefined = undefined>(input: MetaInput<TComponent, PropsOf<TComponent> & (TExtra["args"] extends object ? TExtra["args"] : StoryArgs)>) => CsfMeta<TComponent, PropsOf<TComponent> & (TExtra["args"] extends object ? TExtra["args"] : StoryArgs)>;
    };
};
export declare function definePreview<TPreviewArgs = StoryArgs>(previewInput?: PreviewConfig<TPreviewArgs>): CsfPreview<TPreviewArgs>;
export type AnyCsfStory = {
    readonly [STORY_SYMBOL]: true;
    readonly composed: {
        readonly title?: string | undefined;
        readonly name?: string | undefined;
        readonly parameters: ViewerParameters;
        readonly tags: ReadonlyArray<string>;
    };
    readonly Component: () => ReactElement;
    readonly run: (canvasElement?: HTMLElement) => Promise<void>;
};
export type StoryModuleValue = AnyCsfStory | Csf3StoryObject | Csf3StoryFn | Csf3MetaObject | {
    readonly [STORY_SYMBOL]?: false;
} | null | undefined;
export type ViewerDecoratorContext = {
    args: StoryArgs;
    parameters: ViewerParameters;
    title?: string | undefined;
    name?: string | undefined;
    tags: ReadonlyArray<string>;
};
export type ViewerDecorator = (story: () => ReactElement, context: ViewerDecoratorContext) => ReactElement;
type Csf3StoryFn = (args: StoryArgs, context: ViewerDecoratorContext) => ReactElement;
type Csf3StoryObject = {
    readonly [STORY_SYMBOL]?: false;
    readonly name?: string;
    readonly args?: StoryArgs;
    readonly parameters?: ViewerParameters;
    readonly decorators?: ReadonlyArray<ViewerDecorator>;
    readonly tags?: ReadonlyArray<string>;
    readonly render?: Csf3StoryFn;
};
type Csf3MetaObject = {
    readonly [STORY_SYMBOL]?: false;
    readonly title?: string;
    readonly component?: ComponentType<StoryArgs>;
    readonly args?: StoryArgs;
    readonly parameters?: ViewerParameters;
    readonly decorators?: ReadonlyArray<ViewerDecorator>;
    readonly tags?: ReadonlyArray<string>;
    readonly render?: Csf3StoryFn;
};
export type ResolvedStory = {
    readonly Component: () => ReactElement;
    readonly parameters: ViewerParameters;
    readonly title?: string | undefined;
    readonly name?: string | undefined;
    readonly tags: ReadonlyArray<string>;
};
export declare function isCsfStory(candidate: StoryModuleValue): candidate is AnyCsfStory;
export declare function resolveStoryExport(mod: Record<string, StoryModuleValue>, exportName: string, globalDecorators?: ReadonlyArray<ViewerDecorator>): ResolvedStory | null;
export type StoryRenderResult = ReactNode;
export type PlaygroundTarget = {
    component: ComponentType<Record<string, unknown>>;
    args: Record<string, unknown>;
    decorators?: ReadonlyArray<ViewerDecorator> | undefined;
};
/** The component a story file's meta names, with the meta/default-story args as its starting props, for bench's live playground. */
export declare function resolvePlaygroundTarget(mod: Record<string, StoryModuleValue>): PlaygroundTarget | null;
export {};
//# sourceMappingURL=csf.d.ts.map