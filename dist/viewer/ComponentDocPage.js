import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Component, createContext, createElement, isValidElement, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { Button } from "@ui-sdk/react/button";
import { resolvePlaygroundTarget, resolveStoryExport } from "../csf.js";
import { cx } from "./parts.js";
import { CompositionTree } from "./CompositionTree.js";
import { Playground } from "./Playground.js";
export function componentRouteSlug(component) {
    return component.title
        .trim()
        .replaceAll(/([a-z0-9])([A-Z])/g, "$1-$2")
        .replaceAll(/[^a-zA-Z0-9]+/g, "-")
        .replaceAll(/^-+|-+$/g, "")
        .toLowerCase();
}
export function splitComponentTitle(title) {
    const parts = title
        .split("/")
        .map((part) => part.trim())
        .filter(Boolean);
    if (parts.length <= 1) {
        return { category: "Components", label: parts[0] ?? title };
    }
    return {
        category: parts.slice(0, -1).join(" / "),
        label: parts.at(-1) ?? title
    };
}
class StateErrorBoundary extends Component {
    state = { error: null };
    static getDerivedStateFromError(error) {
        return { error: error.message || String(error) };
    }
    componentDidCatch(_error, _info) { }
    render() {
        if (this.state.error) {
            return (_jsx("pre", { role: "alert", className: "bench-error", children: this.state.error }));
        }
        return this.props.children;
    }
}
const componentModuleCache = new Map();
function resolveStatesFromModule(component, mod, decorators) {
    return component.stories.map((entry) => ({
        entry,
        resolved: resolveStoryExport(mod, entry.exportName, decorators)
    }));
}
function resolveCachedPage(component, decorators) {
    const cached = componentModuleCache.get(component.storyFile);
    if (!cached) {
        return null;
    }
    return {
        kind: "ready",
        slug: componentRouteSlug(component),
        component,
        states: resolveStatesFromModule(component, cached, decorators)
    };
}
function DocHeader({ eyebrow, sourceLabel, title, lead, children }) {
    return (_jsxs("header", { className: "bench-doc-header", children: [eyebrow || sourceLabel ? (_jsxs("div", { className: "bench-eyebrow-row", children: [eyebrow ? _jsx("p", { className: "bench-eyebrow", children: eyebrow }) : null, sourceLabel ? (_jsx("span", { className: "bench-source-badge", "data-composed": "true", children: sourceLabel })) : null] })) : null, _jsx("h1", { className: "bench-doc-title", children: title }), lead ? _jsx("p", { className: "bench-lead", children: lead }) : null, children] }));
}
function StateRow({ item, theme }) {
    const isolatedHref = `/story/${encodeURIComponent(item.entry.id)}${theme === "system" ? "" : `?theme=${theme}`}`;
    const layout = item.resolved?.parameters.layout ?? "padded";
    return (_jsxs("div", { id: item.entry.id, className: "bench-story-card", children: [_jsxs("div", { className: "bench-story-card-header", children: [_jsx("span", { className: "bench-label", children: item.entry.name }), _jsx(Button, { render: _jsx("a", { href: isolatedHref, target: "_blank", rel: "noreferrer" }), "data-variant": "link", children: "Open alone" })] }), _jsx("div", { className: cx("bench-row-stage", layout === "centered" && "bench-row-stage-centered", layout === "fullscreen" && "bench-row-stage-fullscreen"), "data-bench-stage": "", children: item.resolved ? (_jsx(StateErrorBoundary, { storyId: item.entry.id, children: _jsx(item.resolved.Component, {}) }, item.entry.id)) : (_jsxs("span", { className: "bench-muted", children: ["This export isn't a story bench can draw: ", item.entry.exportName] })) })] }));
}
function StateRows({ states, theme }) {
    return (_jsx("section", { "aria-label": "Stories", className: "bench-story-list", children: states.map((item) => (_jsx(StateRow, { item: item, theme: theme }, item.entry.id))) }));
}
// A good or bad example: the live JSX drawn on the page, a green or red rule, the caption, then its code.
function Verdict({ kind, caption, children }) {
    return (_jsxs("figure", { className: "bench-verdict", "data-bench-verdict": kind, children: [_jsxs("figcaption", { className: "bench-verdict-caption", children: [_jsx("strong", { children: kind === "do" ? "Do" : "Don’t" }), " ", caption] }), children] }));
}
function Example({ children, decorators }) {
    const drawn = decorators.reduce((inner, decorator) => () => decorator(inner, { args: {}, parameters: {}, tags: [] }), () => _jsx(_Fragment, { children: children }));
    return (_jsx("div", { className: "bench-verdict-stage", "data-bench-stage": "", children: _jsx(StateErrorBoundary, { storyId: "example", children: drawn() }) }));
}
const docModuleCache = new Map();
function StoryEmbed({ id, states }) {
    const item = states.find((state) => state.entry.id === id);
    const story = item?.resolved;
    if (!item) {
        return (_jsxs("pre", { role: "alert", className: "bench-error", children: ["No story with id ", id] }));
    }
    const wide = story?.parameters.layout === "fullscreen";
    return (_jsx("figure", { className: cx("bench-embed", wide && "bench-embed-wide"), "data-bench-story-embed": id, children: story ? (_jsx(StateErrorBoundary, { storyId: id, children: _jsx("div", { className: "bench-embed-stage", "data-bench-stage": "", children: _jsx(story.Component, {}) }) })) : (_jsxs("span", { className: "bench-muted", children: ["This export isn't a story bench can draw: ", item.entry.exportName] })) }));
}
// Bench renders the linked component file tree inside ## Composition and the extracted props table inside ## API Reference.
function MdxH2({ children }) {
    const ctx = useContext(DocPageContext);
    if (ctx && children === "Composition") {
        return (_jsxs(_Fragment, { children: [_jsx("h2", { children: children }), _jsx(CompositionTree, { rootName: ctx.component.name, currentSlug: ctx.slug, nodes: ctx.component.composition ?? [], components: ctx.components })] }));
    }
    if (ctx && children === "API Reference") {
        return (_jsxs(_Fragment, { children: [_jsx("h2", { children: children }), _jsx(ComponentPropsTable, { entries: ctx.props })] }));
    }
    return _jsx("h2", { children: children });
}
function ComponentPropsTable({ entries }) {
    if (entries.length === 0) {
        return null;
    }
    return (_jsx("section", { className: "bench-section", "aria-label": "Props", children: _jsx("div", { className: "bench-table-wrap", children: _jsxs("table", { className: "bench-table", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { scope: "col", children: "Prop" }), _jsx("th", { scope: "col", children: "Type" }), _jsx("th", { scope: "col", children: "Required" })] }) }), _jsx("tbody", { children: entries.map((prop) => (_jsxs("tr", { children: [_jsx("td", { children: _jsx("code", { children: prop.name }) }), _jsx("td", { children: _jsx("code", { className: "bench-muted", children: prop.type }) }), _jsx("td", { className: "bench-muted", children: prop.required ? "Yes" : "No" })] }, prop.name))) })] }) }) }));
}
export function PageDoc({ page }) {
    return (_jsxs("article", { "data-bench-page": page.slug, "data-bench-chrome": "", className: "bench-doc", children: [_jsx(DocHeader, { eyebrow: page.group, title: page.title, lead: page.lead }), _jsx("div", { className: "bench-doc-body", children: _jsx(page.Body, {}) })] }));
}
const EMPTY_DECORATORS = [];
const EMPTY_COMPONENTS = [];
const DocPageContext = createContext(null);
function MdxStory({ id }) {
    const ctx = useContext(DocPageContext);
    if (!ctx)
        return _jsx(_Fragment, {});
    return _jsx(StoryEmbed, { id: id, states: ctx.states });
}
function MdxDo(props) {
    return _jsx(Verdict, { kind: "do", ...props });
}
function MdxDont(props) {
    return _jsx(Verdict, { kind: "dont", ...props });
}
function MdxExample({ children }) {
    const ctx = useContext(DocPageContext);
    return _jsx(Example, { decorators: ctx?.decorators ?? EMPTY_DECORATORS, children: children });
}
function resolveMdxPlaygroundTarget(fallback, args, children) {
    if (isValidElement(children) && typeof children.type !== "string") {
        const childProps = children.props && typeof children.props === "object"
            ? children.props
            : {};
        return {
            component: children.type,
            args: args ? { ...childProps, ...args } : { ...childProps }
        };
    }
    if (!fallback) {
        return null;
    }
    return args ? { component: fallback.component, args: { ...fallback.args, ...args } } : fallback;
}
function MdxPlayground({ args, controls, exclude, showState, children }) {
    const ctx = useContext(DocPageContext);
    useLayoutEffect(() => {
        ctx?.registerExplicitPlayground();
    }, [ctx]);
    if (!ctx) {
        return null;
    }
    const target = resolveMdxPlaygroundTarget(ctx.playgroundTarget, args, children);
    return (_jsx(Playground, { target: target, props: ctx.props, decorators: ctx.decorators, controls: controls, exclude: exclude, showState: showState }));
}
function MdxH1({ children }) {
    const ctx = useContext(DocPageContext);
    return (_jsxs(_Fragment, { children: [_jsx("h1", { children: children }), ctx && !ctx.hasExplicitPlayground ? (_jsx(Playground, { target: ctx.playgroundTarget, props: ctx.props, decorators: ctx.decorators })) : null] }));
}
const MDX_COMPONENTS = {
    Playground: MdxPlayground,
    Story: MdxStory,
    Do: MdxDo,
    Dont: MdxDont,
    Example: MdxExample,
    h1: MdxH1,
    h2: MdxH2
};
function isExampleCategory(title) {
    const { category } = splitComponentTitle(title);
    return category === "Examples" || category.startsWith("Examples / ");
}
function ExampleStandalonePage({ slug, states }) {
    const [selectedId, setSelectedId] = useState(null);
    const active = states.find((item) => item.entry.id === selectedId) ?? states[0] ?? null;
    return (_jsxs("div", { "data-bench-example-page": slug, className: "bench-example-standalone", children: [states.length > 1 ? (_jsx("div", { "data-bench-chrome": "", role: "tablist", "aria-label": "Example views", className: "bench-example-switcher", children: states.map((item) => {
                    const isSelected = active?.entry.id === item.entry.id;
                    return (_jsx("button", { type: "button", role: "tab", "aria-selected": isSelected, "data-selected": isSelected ? "true" : undefined, className: "bench-example-tab", onClick: () => setSelectedId(item.entry.id), children: item.entry.name }, item.entry.id));
                }) })) : null, _jsx("div", { "data-bench-stage": "true", className: "bench-example-stage", children: active?.resolved ? (_jsx(StateErrorBoundary, { storyId: active.entry.id, children: createElement(active.resolved.Component) }, active.entry.id)) : (_jsx("div", { className: "bench-status", children: _jsx("span", { className: "bench-muted", children: "No story exported for this example." }) })) })] }));
}
export function ComponentDocPage({ component, components = EMPTY_COMPONENTS, storyLoader, decorators, theme, packageName, docLoader }) {
    const slug = componentRouteSlug(component);
    const isExample = isExampleCategory(component.title);
    const effectiveDocLoader = isExample ? undefined : docLoader;
    const [explicitPlaygroundSlug, setExplicitPlaygroundSlug] = useState(null);
    const registerExplicitPlayground = useCallback(() => {
        setExplicitPlaygroundSlug(slug);
    }, [slug]);
    const [docState, setDocState] = useState(null);
    useEffect(() => {
        let active = true;
        if (!effectiveDocLoader || docModuleCache.has(component.storyFile)) {
            return () => {
                active = false;
            };
        }
        effectiveDocLoader()
            .then((mod) => {
            docModuleCache.set(component.storyFile, mod.default);
            if (active) {
                setDocState({ file: component.storyFile, Content: mod.default });
            }
        })
            .catch((cause) => {
            if (active) {
                setDocState({
                    file: component.storyFile,
                    error: cause instanceof Error ? cause.message : String(cause)
                });
            }
        });
        return () => {
            active = false;
        };
    }, [component.storyFile, effectiveDocLoader]);
    const cachedDoc = docModuleCache.get(component.storyFile);
    const docError = docState?.file === component.storyFile && "error" in docState ? docState.error : undefined;
    const DocContent = cachedDoc ??
        (docState?.file === component.storyFile && "Content" in docState ? docState.Content : undefined);
    const [loaded, setLoaded] = useState(() => resolveCachedPage(component, decorators) ?? { kind: "loading", slug });
    useEffect(() => {
        let active = true;
        if (!storyLoader) {
            queueMicrotask(() => {
                if (active) {
                    setLoaded({ kind: "error", slug, message: `No loader registered for ${component.storyFile}` });
                }
            });
            return () => {
                active = false;
            };
        }
        const cached = resolveCachedPage(component, decorators);
        if (cached) {
            queueMicrotask(() => {
                if (active) {
                    setLoaded(cached);
                }
            });
            return () => {
                active = false;
            };
        }
        storyLoader()
            .then((mod) => {
            componentModuleCache.set(component.storyFile, mod);
            if (!active) {
                return;
            }
            setLoaded({
                kind: "ready",
                slug,
                component,
                states: resolveStatesFromModule(component, mod, decorators)
            });
        })
            .catch((cause) => {
            if (!active) {
                return;
            }
            const message = cause instanceof Error ? cause.message : String(cause);
            setLoaded({ kind: "error", slug, message });
        });
        return () => {
            active = false;
        };
    }, [component, decorators, slug, storyLoader]);
    const activePage = loaded.slug === slug ? loaded : (resolveCachedPage(component, decorators) ?? loaded);
    const { category, label } = splitComponentTitle(activePage.kind === "ready" ? activePage.component.title : component.title);
    const activeComponent = activePage.kind === "ready" ? activePage.component : component;
    const specifier = activeComponent.source?.package ??
        packageName ??
        (activeComponent.componentFile
            ? `./${activeComponent.componentFile.replace(/\.[jt]sx?$/, "")}`
            : undefined);
    const importLine = specifier
        ? activeComponent.componentFile
            ? `import { ${activeComponent.name} } from "${specifier}";`
            : `import "${specifier}";`
        : null;
    const loadedModule = componentModuleCache.get(component.storyFile);
    const playgroundTarget = loadedModule ? resolvePlaygroundTarget(loadedModule) : null;
    const activeStates = activePage.kind === "ready" ? activePage.states : undefined;
    const activeProps = activePage.kind === "ready" ? activePage.component.props : undefined;
    const docCtx = useMemo(() => {
        if (!activeStates || !activeProps)
            return null;
        return {
            component: activeComponent,
            slug,
            components,
            states: activeStates,
            props: activeProps,
            decorators: decorators ?? EMPTY_DECORATORS,
            playgroundTarget,
            hasExplicitPlayground: explicitPlaygroundSlug === slug,
            registerExplicitPlayground
        };
    }, [
        activeComponent,
        slug,
        components,
        activeStates,
        activeProps,
        decorators,
        playgroundTarget,
        explicitPlaygroundSlug,
        registerExplicitPlayground
    ]);
    if (activePage.kind === "loading" || (effectiveDocLoader && !DocContent && !docError)) {
        return (_jsx("div", { "data-bench-loading": "true", "data-bench-chrome": "", className: "bench-doc bench-status", children: _jsx("span", { className: "bench-muted", children: "Loading\u2026" }) }));
    }
    if (activePage.kind === "error") {
        return (_jsx("div", { "data-bench-chrome": "", className: "bench-doc bench-status", children: _jsx("pre", { role: "alert", className: "bench-error", children: activePage.message }) }));
    }
    if (isExample) {
        return _jsx(ExampleStandalonePage, { slug: slug, states: activePage.states });
    }
    if (docError) {
        return (_jsx("div", { "data-bench-chrome": "", className: "bench-doc bench-status", children: _jsx("pre", { role: "alert", className: "bench-error", children: docError }) }));
    }
    if (DocContent && docCtx) {
        return (_jsxs("article", { "data-bench-component-page": slug, "data-bench-chrome": "", className: "bench-doc bench-mdx", children: [_jsxs("div", { className: "bench-eyebrow-row", children: [_jsx("p", { className: "bench-eyebrow", children: category }), activeComponent.source ? (_jsx("span", { className: "bench-source-badge", "data-composed": "true", children: activeComponent.source.label })) : null] }), _jsx(DocPageContext.Provider, { value: docCtx, children: createElement(DocContent, { components: MDX_COMPONENTS }) })] }));
    }
    return (_jsxs("article", { "data-bench-component-page": slug, "data-bench-chrome": "", className: "bench-doc", children: [_jsx(DocHeader, { eyebrow: category, sourceLabel: activeComponent.source?.label, title: label, children: importLine ? (_jsx("pre", { className: "bench-import", children: _jsx("code", { children: importLine }) })) : null }), _jsxs("div", { className: "bench-doc-body", children: [playgroundTarget && activeComponent.props.length > 0 ? (_jsx(Playground, { target: playgroundTarget, props: activeComponent.props, decorators: decorators ?? EMPTY_DECORATORS })) : null, _jsx(StateRows, { states: activePage.states, theme: theme }), activeComponent.composition && activeComponent.composition.length > 0 ? (_jsx(CompositionTree, { rootName: activeComponent.name, currentSlug: slug, nodes: activeComponent.composition, components: components })) : null, _jsx(ComponentPropsTable, { entries: activeComponent.props })] })] }));
}
//# sourceMappingURL=ComponentDocPage.js.map