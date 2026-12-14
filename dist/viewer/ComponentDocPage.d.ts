import type { ComponentType, ReactElement, ReactNode } from "react";
import type { StoryModuleValue, ViewerDecorator } from "../csf.ts";
import type { ComponentEntry } from "../manifest.ts";
import type { ViewerPage } from "./pages.ts";
export declare function componentRouteSlug(component: ComponentEntry): string;
export type SplitComponentTitle = {
    category: string;
    label: string;
};
export declare function splitComponentTitle(title: string): SplitComponentTitle;
export type MdxPlaygroundProps = {
    args?: Record<string, unknown> | undefined;
    controls?: ReadonlyArray<string> | undefined;
    exclude?: ReadonlyArray<string> | undefined;
    showState?: boolean | undefined;
    children?: ReactNode;
};
export type MdxComponents = {
    Playground: (props: MdxPlaygroundProps) => ReactElement | null;
    Story: (props: {
        id: string;
    }) => ReactElement;
    h1: (props: {
        children?: ReactNode;
    }) => ReactElement;
    h2: (props: {
        children?: ReactNode;
    }) => ReactElement;
    Do: (props: ExampleProps) => ReactElement;
    Dont: (props: ExampleProps) => ReactElement;
    Example: (props: {
        children?: ReactNode;
    }) => ReactElement;
};
type ExampleProps = {
    caption: string;
    children?: ReactNode;
};
type MdxContent = ComponentType<{
    components?: MdxComponents;
}>;
export type DocModuleLoader = () => Promise<{
    default: MdxContent;
}>;
export declare function PageDoc({ page }: {
    page: ViewerPage;
}): ReactElement;
export declare function ComponentDocPage({ component, components, storyLoader, decorators, theme, packageName, docLoader }: {
    component: ComponentEntry;
    components?: ReadonlyArray<ComponentEntry> | undefined;
    storyLoader: (() => Promise<Record<string, StoryModuleValue>>) | undefined;
    decorators?: ReadonlyArray<ViewerDecorator> | undefined;
    theme: "system" | "light" | "dark";
    packageName?: string | undefined;
    docLoader?: DocModuleLoader | undefined;
}): ReactElement;
export {};
//# sourceMappingURL=ComponentDocPage.d.ts.map