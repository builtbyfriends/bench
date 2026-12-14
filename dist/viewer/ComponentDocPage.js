import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Component, createContext, createElement, isValidElement, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@ui-sdk/react/button";
import { resolvePlaygroundTarget, resolveStoryExport } from "../csf.js";
import { cx } from "./parts.js";
import { MDX_DOC_SECTIONS } from "../doc-sections.js";
import { CompositionTree } from "./CompositionTree.js";
import { Playground } from "./Playground.js";
import { ensureForcedStates, force, forcedStates, stateTarget } from "./forced-states.js";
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
function DocHeader({ eyebrow, title, lead, children }) {
    return (_jsxs("header", { className: "bench-doc-header", children: [eyebrow ? _jsx("p", { className: "bench-eyebrow", children: eyebrow }) : null, _jsx("h1", { className: "bench-doc-title", children: title }), lead ? _jsx("p", { className: "bench-lead", children: lead }) : null, children] }));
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
// One copy of a story forced into a state, so hover, focus and the rest show side by side.
function StateCopy({ story, state }) {
    const stage = useRef(null);
    useLayoutEffect(() => {
        const target = stage.current ? stateTarget(stage.current) : null;
        if (stage.current && target) {
            force(target, stage.current, state);
        }
    });
    return (_jsx("div", { ref: stage, className: "bench-embed-stage", "data-bench-stage": "", inert: true, children: _jsx(story.Component, {}) }));
}
function StoryEmbed({ id, states }) {
    const item = states.find((state) => state.entry.id === id);
    const rest = useRef(null);
    const [control, setControl] = useState(null);
    const story = item?.resolved;
    const drawStates = story?.parameters.states !== false;
    useLayoutEffect(() => {
        if (drawStates && rest.current) {
            ensureForcedStates();
            setControl(stateTarget(rest.current));
        }
    }, [drawStates]);
    if (!item) {
        return (_jsxs("pre", { role: "alert", className: "bench-error", children: ["No story with id ", id] }));
    }
    const shown = control
        ? forcedStates.filter(({ state }) => state !== "disabled" || "disabled" in control)
        : [];
    const wide = story?.parameters.layout === "fullscreen";
    return (_jsxs("figure", { className: cx("bench-embed", wide && "bench-embed-wide"), "data-bench-story-embed": id, children: [_jsx("figcaption", { className: "bench-embed-name", children: item.entry.name }), story ? (_jsx(StateErrorBoundary, { storyId: id, children: _jsxs("div", { className: "bench-embed-states", children: [_jsxs("div", { className: "bench-embed-state", children: [_jsx("div", { ref: rest, className: "bench-embed-stage", "data-bench-stage": "", children: _jsx(story.Component, {}) }), shown.length > 0 ? _jsx("span", { className: "bench-embed-state-name", children: "Rest" }) : null] }), shown.map(({ name, state }) => (_jsxs("div", { className: "bench-embed-state", children: [_jsx(StateCopy, { story: story, state: state }), _jsx("span", { className: "bench-embed-state-name", children: name })] }, name)))] }) })) : (_jsxs("span", { className: "bench-muted", children: ["This export isn't a story bench can draw: ", item.entry.exportName] }))] }));
}
// At the end of Composition, bench renders the component hierarchy as a linked file tree and its props.
function Composition({ component, slug, components, props }) {
    return (_jsxs(_Fragment, { children: [_jsx(CompositionTree, { rootName: component.name, currentSlug: slug, nodes: component.composition ?? [], components: components }), _jsx(ComponentPropsTable, { entries: props })] }));
}
// Bench's drawing goes at the end of Composition, right before the heading of the section after it.
const AFTER_COMPOSITION = MDX_DOC_SECTIONS[MDX_DOC_SECTIONS.indexOf("Composition") + 1];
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
function MdxH2({ children }) {
    const ctx = useContext(DocPageContext);
    if (ctx && children === AFTER_COMPOSITION) {
        return (_jsxs(_Fragment, { children: [_jsx(Composition, { component: ctx.component, slug: ctx.slug, components: ctx.components, props: ctx.props }), _jsx("h2", { children: children })] }));
    }
    return _jsx("h2", { children: children });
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
export function ComponentDocPage({ component, components = EMPTY_COMPONENTS, storyLoader, decorators, theme, packageName, docLoader }) {
    const slug = componentRouteSlug(component);
    const [explicitPlaygroundSlug, setExplicitPlaygroundSlug] = useState(null);
    const registerExplicitPlayground = useCallback(() => {
        setExplicitPlaygroundSlug(slug);
    }, [slug]);
    const [docState, setDocState] = useState(null);
    useEffect(() => {
        let active = true;
        if (!docLoader || docModuleCache.has(component.storyFile)) {
            return () => {
                active = false;
            };
        }
        docLoader()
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
    }, [component.storyFile, docLoader]);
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
    const specifier = packageName ??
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
    if (activePage.kind === "loading" || (docLoader && !DocContent && !docError)) {
        return (_jsx("div", { "data-bench-loading": "true", "data-bench-chrome": "", className: "bench-doc bench-status", children: _jsx("span", { className: "bench-muted", children: "Loading\u2026" }) }));
    }
    if (activePage.kind === "error") {
        return (_jsx("div", { "data-bench-chrome": "", className: "bench-doc bench-status", children: _jsx("pre", { role: "alert", className: "bench-error", children: activePage.message }) }));
    }
    if (docError) {
        return (_jsx("div", { "data-bench-chrome": "", className: "bench-doc bench-status", children: _jsx("pre", { role: "alert", className: "bench-error", children: docError }) }));
    }
    if (DocContent && docCtx) {
        return (_jsxs("article", { "data-bench-component-page": slug, "data-bench-chrome": "", className: "bench-doc bench-mdx", children: [_jsx("p", { className: "bench-eyebrow", children: category }), _jsx(DocPageContext.Provider, { value: docCtx, children: createElement(DocContent, { components: MDX_COMPONENTS }) })] }));
    }
    return (_jsxs("article", { "data-bench-component-page": slug, "data-bench-chrome": "", className: "bench-doc", children: [_jsx(DocHeader, { eyebrow: category, title: label, children: importLine ? (_jsx("pre", { className: "bench-import", children: _jsx("code", { children: importLine }) })) : null }), _jsxs("div", { className: "bench-doc-body", children: [playgroundTarget && activeComponent.props.length > 0 ? (_jsx(Playground, { target: playgroundTarget, props: activeComponent.props, decorators: decorators ?? EMPTY_DECORATORS })) : null, _jsx(StateRows, { states: activePage.states, theme: theme }), activeComponent.composition && activeComponent.composition.length > 0 ? (_jsx(CompositionTree, { rootName: activeComponent.name, currentSlug: slug, nodes: activeComponent.composition, components: components })) : null, _jsx(ComponentPropsTable, { entries: activeComponent.props })] })] }));
}
//# sourceMappingURL=ComponentDocPage.js.map