import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Component, useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import { Listbox, ListboxItem } from "@ui-sdk/react/listbox";
import { Resizable, ResizableHandle, ResizablePanel } from "@ui-sdk/react/resizable";
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { z } from "zod";
import { resolveStoryExport } from "../csf.js";
import { ComponentDocPage, PageDoc, componentRouteSlug, splitComponentTitle } from "./ComponentDocPage.js";
import { connectBenchWebMcp } from "./agent.js";
import { Icon, cx } from "./parts.js";
import "./viewer.css";
const themeSchema = z.enum(["system", "light", "dark"]);
const viewportSchema = z.enum(["auto", "desktop", "mobile"]);
const themeMessageSchema = z.object({
    type: z.literal("bench:set-theme"),
    theme: themeSchema
});
const selectStoryMessageSchema = z.object({
    type: z.literal("bench:select-story"),
    storyId: z.string(),
    theme: themeSchema.optional()
});
const selectComponentMessageSchema = z.object({
    type: z.literal("bench:select-component"),
    componentSlug: z.string(),
    theme: themeSchema.optional()
});
const selectPageMessageSchema = z.object({
    type: z.literal("bench:select-page"),
    pageSlug: z.string(),
    theme: themeSchema.optional()
});
const overflowMessageSchema = z.object({
    type: z.literal("bench:overflow"),
    scrollWidth: z.number()
});
const SIDEBAR_WIDTH = 248;
const MIN_FIT_WIDTH = 900;
function publishState(state) {
    window.__BENCH_STATE__ = state;
}
function applyDocumentTheme(theme) {
    if (theme === "system") {
        delete document.documentElement.dataset.theme;
    }
    else {
        document.documentElement.dataset.theme = theme;
    }
}
function parseRoute(location) {
    const params = new URLSearchParams(location.search);
    const parsedTheme = themeSchema.safeParse(params.get("theme"));
    const theme = parsedTheme.success ? parsedTheme.data : "system";
    const isolatedMatch = /^\/story\/([^/]+)\/?$/.exec(location.pathname);
    if (isolatedMatch?.[1]) {
        return { mode: "isolated", storyId: decodeURIComponent(isolatedMatch[1]), target: null, theme };
    }
    const docMatch = /^\/(component|page)\/([^/]+)\/?$/.exec(location.pathname);
    if (docMatch?.[1] && docMatch[2]) {
        const kind = docMatch[1] === "page" ? "page" : "component";
        return { mode: "doc", storyId: null, target: { kind, slug: decodeURIComponent(docMatch[2]) }, theme };
    }
    const pageSlug = params.get("page");
    const componentSlug = params.get("component");
    const target = pageSlug
        ? { kind: "page", slug: pageSlug }
        : componentSlug
            ? { kind: "component", slug: componentSlug }
            : null;
    return { mode: "shell", storyId: params.get("story"), target, theme };
}
class StoryErrorBoundary extends Component {
    state = { error: null };
    static getDerivedStateFromError(error) {
        return { error: error.message || String(error) };
    }
    componentDidCatch(error, _info) {
        const message = error.stack ?? error.message;
        this.props.onError(message);
    }
    render() {
        if (this.state.error) {
            return (_jsx("pre", { role: "alert", className: "bench-error", children: this.state.error }));
        }
        return this.props.children;
    }
}
const loadedStoryModules = new Map();
function resolveFromCache(storyId, registry, decorators) {
    const entry = registry.manifest.stories.find((item) => item.id === storyId);
    if (!entry) {
        return null;
    }
    const cachedMod = loadedStoryModules.get(entry.filePath);
    if (!cachedMod) {
        return null;
    }
    const resolved = resolveStoryExport(cachedMod, entry.exportName, decorators);
    if (!resolved) {
        return {
            kind: "error",
            storyId,
            message: `Export "${entry.exportName}" in ${entry.filePath} is not a supported CSF story.`
        };
    }
    return { kind: "ready", storyId, story: resolved, entry };
}
function StoryCanvas({ storyId, registry, decorators, defaultLayout }) {
    const [loaded, setLoaded] = useState(() => resolveFromCache(storyId, registry, decorators) ?? { kind: "loading", storyId });
    useEffect(() => {
        let active = true;
        const entry = registry.manifest.stories.find((item) => item.id === storyId);
        const loader = entry ? registry.storyLoaders[entry.filePath] : undefined;
        if (!entry || !loader) {
            const message = entry ? `No loader registered for ${entry.filePath}` : `Story not found: ${storyId}`;
            publishState({ status: "error", storyId, error: message });
            queueMicrotask(() => {
                if (active) {
                    setLoaded({ kind: "missing", storyId, message });
                }
            });
            return () => {
                active = false;
            };
        }
        const cached = resolveFromCache(storyId, registry, decorators);
        if (cached) {
            publishState(cached.kind === "ready"
                ? { status: "ready", storyId }
                : { status: "error", storyId, error: cached.message });
            queueMicrotask(() => {
                if (active) {
                    setLoaded(cached);
                }
            });
            return () => {
                active = false;
            };
        }
        publishState({ status: "loading", storyId });
        loader()
            .then((mod) => {
            loadedStoryModules.set(entry.filePath, mod);
            if (!active) {
                return;
            }
            const resolved = resolveStoryExport(mod, entry.exportName, decorators);
            if (!resolved) {
                const message = `Export "${entry.exportName}" in ${entry.filePath} is not a supported CSF story.`;
                publishState({ status: "error", storyId, error: message });
                setLoaded({ kind: "error", storyId, message });
                return;
            }
            publishState({ status: "ready", storyId });
            setLoaded({ kind: "ready", storyId, story: resolved, entry });
        })
            .catch((cause) => {
            if (!active) {
                return;
            }
            const message = cause instanceof Error ? cause.message : String(cause);
            publishState({ status: "error", storyId, error: message });
            setLoaded({ kind: "error", storyId, message });
        });
        return () => {
            active = false;
        };
    }, [storyId, registry, decorators]);
    const activeState = loaded.storyId === storyId ? loaded : (resolveFromCache(storyId, registry, decorators) ?? loaded);
    if (activeState.kind === "loading") {
        return (_jsx("div", { "data-bench-loading": "true", className: "bench-status", children: _jsx("span", { className: "bench-muted", children: "Loading\u2026" }) }));
    }
    if (activeState.kind === "missing" || activeState.kind === "error") {
        return (_jsx("div", { className: "bench-status", children: _jsx("pre", { role: "alert", className: "bench-error", children: activeState.message }) }));
    }
    const layout = activeState.story.parameters.layout ?? defaultLayout ?? "padded";
    const StoryComponent = activeState.story.Component;
    return (_jsx("div", { "data-bench-story-root": activeState.storyId, "data-bench-stage": "", className: cx("bench-story", layout === "fullscreen" && "bench-story-fullscreen", layout === "centered" && "bench-story-centered"), children: _jsx(StoryErrorBoundary, { storyId: activeState.storyId, onError: (message) => publishState({ status: "error", storyId: activeState.storyId, error: message }), children: _jsx(StoryComponent, {}) }, activeState.storyId) }));
}
function isEditableElement(target) {
    if (!target || !("tagName" in target)) {
        return false;
    }
    const tag = String(target.tagName).toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
        return true;
    }
    return "isContentEditable" in target && Boolean(target.isContentEditable);
}
const NAV_KEYS = new Map([
    ["ArrowDown", "next-story"],
    ["j", "next-story"],
    ["ArrowUp", "prev-story"],
    ["k", "prev-story"],
    ["ArrowRight", "next-group"],
    ["l", "next-group"],
    ["ArrowLeft", "prev-group"],
    ["h", "prev-group"],
    ["/", "focus-search"]
]);
const EDITABLE_NAV_KEYS = new Map([
    ["Escape", "blur-search"],
    ["ArrowDown", "next-story"],
    ["ArrowUp", "prev-story"]
]);
function resolveNavAction(event, inEditable) {
    if (event.metaKey || event.ctrlKey || event.altKey) {
        return null;
    }
    return (inEditable ? EDITABLE_NAV_KEYS : NAV_KEYS).get(event.key) ?? null;
}
function targetKey(target) {
    return `${target.kind}:${target.slug}`;
}
const LAYER_ORDER = new Map([
    ["Tokens", 0],
    ["Primitives", 1],
    ["Components", 2],
    ["Blocks", 3],
    ["Examples", 4]
]);
function layerRank(category) {
    const top = category.split(" / ")[0]?.trim() ?? category;
    return LAYER_ORDER.get(top) ?? 99;
}
function groupNavItems(pages, components) {
    const groups = new Map();
    const add = (category, item) => {
        const list = groups.get(category) ?? [];
        list.push(item);
        groups.set(category, list);
    };
    for (const page of pages) {
        add(page.group, {
            kind: "page",
            slug: page.slug,
            key: targetKey({ kind: "page", slug: page.slug }),
            label: page.title,
            icon: page.icon
        });
    }
    for (const component of components) {
        const { category, label } = splitComponentTitle(component.title);
        const slug = componentRouteSlug(component);
        add(category, {
            kind: "component",
            slug,
            key: targetKey({ kind: "component", slug }),
            label,
            sourceLabel: component.source?.label
        });
    }
    return [...groups.entries()]
        .sort(([a], [b]) => layerRank(a) - layerRank(b))
        .map(([category, items]) => ({ category, items }));
}
function stepNavigation(groups, currentKey, direction) {
    if (groups.length === 0) {
        return null;
    }
    if (direction === "next-group" || direction === "prev-group") {
        const groupIndex = groups.findIndex((group) => group.items.some((item) => item.key === currentKey));
        const delta = direction === "next-group" ? 1 : -1;
        const nextIndex = groupIndex === -1 ? 0 : (groupIndex + delta + groups.length) % groups.length;
        return groups[nextIndex]?.items[0] ?? null;
    }
    const flatItems = groups.flatMap((group) => group.items);
    if (flatItems.length === 0) {
        return null;
    }
    const currentIndex = flatItems.findIndex((item) => item.key === currentKey);
    const delta = direction === "next-story" ? 1 : -1;
    const nextIndex = currentIndex === -1 ? 0 : (currentIndex + delta + flatItems.length) % flatItems.length;
    return flatItems[nextIndex] ?? null;
}
function formatChangedTooltip(diff) {
    const lines = [`Changed files (${diff.files.length}):`, ...diff.files.map((f) => `  • ${f}`)];
    if (diff.addedProps.length > 0)
        lines.push(`Added props: ${diff.addedProps.join(", ")}`);
    if (diff.removedProps.length > 0)
        lines.push(`Removed props: ${diff.removedProps.join(", ")}`);
    if (diff.changedProps.length > 0)
        lines.push(`Changed props: ${diff.changedProps.join(", ")}`);
    if (diff.addedStories.length > 0)
        lines.push(`Added stories: ${diff.addedStories.join(", ")}`);
    if (diff.removedStories.length > 0)
        lines.push(`Removed stories: ${diff.removedStories.join(", ")}`);
    return lines.join("\n");
}
function ViewerSidebar({ title, query, onQueryChange, groups, selectedKey, onSelect, searchInputRef, navRef, changedComponents, changedOnly, onToggleChangedOnly, overlay = false }) {
    const items = new Map(groups.flatMap((group) => group.items.map((item) => [item.key, item])));
    const changedCount = Object.keys(changedComponents).length;
    return (_jsxs("nav", { className: "bench-sidebar", "data-mode": overlay ? "overlay" : "docked", "aria-label": title, children: [_jsx("div", { className: "bench-sidebar-header", children: _jsx("span", { className: "bench-title", children: title }) }), _jsxs("div", { className: "bench-sidebar-body", children: [_jsxs("div", { className: "bench-sidebar-search", children: [_jsx(Input, { ref: searchInputRef, type: "search", "aria-label": "Search", placeholder: "Search", value: query, onValueChange: onQueryChange }), changedCount > 0 ? (_jsxs("button", { type: "button", className: "bench-changed-toggle", "aria-pressed": changedOnly, "data-active": changedOnly ? "true" : undefined, onClick: onToggleChangedOnly, children: [_jsx("span", { className: "bench-nav-changed-dot", "aria-hidden": "true" }), _jsxs("span", { children: ["Changed (", changedCount, ")"] })] })) : null] }), _jsx("div", { ref: navRef, className: "bench-nav", children: groups.map((group) => {
                            const selected = group.items.some((item) => item.key === selectedKey) ? selectedKey : null;
                            return (_jsxs("section", { className: "bench-group", "aria-label": group.category, children: [_jsx("p", { className: "bench-group-title", children: group.category }), _jsx(Listbox, { "aria-label": group.category, value: selected, onValueChange: (value) => {
                                            if (typeof value !== "string") {
                                                return;
                                            }
                                            const next = items.get(value);
                                            if (next) {
                                                onSelect(next);
                                            }
                                        }, children: group.items.map((item) => {
                                            const diff = item.kind === "component" ? changedComponents[item.slug] : undefined;
                                            return (_jsxs(ListboxItem, { value: item.key, "aria-current": item.key === selectedKey ? "page" : undefined, "data-composed": item.sourceLabel ? "true" : undefined, "data-changed": diff ? "true" : undefined, children: [item.icon ? _jsx(Icon, { name: item.icon }) : null, _jsx("span", { className: "bench-nav-label", children: item.label }), diff ? (_jsx("span", { className: "bench-nav-changed-dot", "aria-label": diff.summary, title: formatChangedTooltip(diff) })) : null, item.sourceLabel ? (_jsx("span", { className: "bench-nav-source", title: `Composed from ${item.sourceLabel}`, children: item.sourceLabel })) : null] }, item.key));
                                        }) })] }, group.category));
                        }) }), _jsxs("p", { className: "bench-hint", children: [_jsx("kbd", { className: "bench-kbd", children: "\u2191" }), _jsx("kbd", { className: "bench-kbd", children: "\u2193" }), _jsx("span", { children: "page" }), _jsx("kbd", { className: "bench-kbd", children: "/" }), _jsx("span", { children: "search" })] })] })] }));
}
function ViewerToolbar({ title, theme, onThemeChange, viewport, onViewportChange, openHref, sidebarVisible, onToggleSidebar, activeDiff }) {
    return (_jsxs("header", { className: "bench-toolbar", children: [_jsx(Button, { "data-variant": "ghost", "data-icon-only": "", "aria-label": sidebarVisible ? "Hide sidebar" : "Show sidebar", "aria-expanded": sidebarVisible, title: sidebarVisible ? "Hide sidebar" : "Show sidebar", onClick: onToggleSidebar, children: _jsx(Icon, { name: "sidebar" }) }), _jsx("span", { className: "bench-title", children: title }), activeDiff ? (_jsxs("span", { className: "bench-changed-pill", "data-bench-changed-pill": "true", title: formatChangedTooltip(activeDiff), children: [_jsx("span", { className: "bench-nav-changed-dot", "aria-hidden": "true" }), _jsx("span", { children: activeDiff.summary })] })) : null, _jsx("span", { className: "bench-toolbar-spacer" }), _jsxs(SegmentedControl, { "aria-label": "Viewport", value: viewport, onValueChange: (value) => {
                    const parsed = viewportSchema.safeParse(value);
                    if (parsed.success) {
                        onViewportChange(parsed.data);
                    }
                }, children: [_jsx(SegmentedControlIndicator, {}), _jsx(SegmentedControlItem, { value: "auto", children: "Fit" }), _jsx(SegmentedControlItem, { value: "desktop", children: "Desktop" }), _jsx(SegmentedControlItem, { value: "mobile", children: "Mobile" })] }), _jsxs(SegmentedControl, { "aria-label": "Theme", value: theme, onValueChange: (value) => {
                    const parsed = themeSchema.safeParse(value);
                    if (parsed.success) {
                        onThemeChange(parsed.data);
                    }
                }, children: [_jsx(SegmentedControlIndicator, {}), _jsxs(SegmentedControlItem, { value: "system", "aria-label": "System", children: [_jsx(Icon, { name: "computer" }), _jsx("span", { className: "bench-sr-only", children: "System" })] }), _jsxs(SegmentedControlItem, { value: "light", "aria-label": "Light", children: [_jsx(Icon, { name: "sun" }), _jsx("span", { className: "bench-sr-only", children: "Light" })] }), _jsxs(SegmentedControlItem, { value: "dark", "aria-label": "Dark", children: [_jsx(Icon, { name: "moon" }), _jsx("span", { className: "bench-sr-only", children: "Dark" })] })] }), openHref ? (_jsx(Button, { render: _jsx("a", { href: openHref, target: "_blank", rel: "noreferrer" }), "data-variant": "ghost", "data-icon-only": "", "aria-label": "Open in a new tab", title: "Open in a new tab", children: _jsx(Icon, { name: "link" }) })) : null] }));
}
function findInitialTarget(manifest, pages, initial) {
    if (initial.target?.kind === "page" && pages.some((page) => page.slug === initial.target?.slug)) {
        return initial.target;
    }
    if (initial.target?.kind === "component") {
        const exact = manifest.components.find((component) => componentRouteSlug(component) === initial.target?.slug);
        if (exact) {
            return { kind: "component", slug: componentRouteSlug(exact) };
        }
    }
    if (initial.storyId) {
        const owner = manifest.components.find((component) => component.stories.some((story) => story.id === initial.storyId));
        if (owner) {
            return { kind: "component", slug: componentRouteSlug(owner) };
        }
    }
    const firstPage = pages[0];
    if (firstPage) {
        return { kind: "page", slug: firstPage.slug };
    }
    const first = manifest.components[0];
    return first ? { kind: "component", slug: componentRouteSlug(first) } : null;
}
function useViewerMessages({ onTheme, onStory, onTarget, onOverflow }) {
    useEffect(() => {
        const onMessage = (event) => {
            if (event.origin !== window.location.origin) {
                return;
            }
            const themeMsg = themeMessageSchema.safeParse(event.data);
            if (themeMsg.success) {
                onTheme(themeMsg.data.theme);
                return;
            }
            const selectStoryMsg = selectStoryMessageSchema.safeParse(event.data);
            if (selectStoryMsg.success) {
                onStory(selectStoryMsg.data.storyId, selectStoryMsg.data.theme);
                return;
            }
            const selectComponentMsg = selectComponentMessageSchema.safeParse(event.data);
            if (selectComponentMsg.success) {
                onTarget({ kind: "component", slug: selectComponentMsg.data.componentSlug }, selectComponentMsg.data.theme);
                return;
            }
            const selectPageMsg = selectPageMessageSchema.safeParse(event.data);
            if (selectPageMsg.success) {
                onTarget({ kind: "page", slug: selectPageMsg.data.pageSlug }, selectPageMsg.data.theme);
                return;
            }
            const overflowMsg = overflowMessageSchema.safeParse(event.data);
            if (overflowMsg.success) {
                onOverflow(overflowMsg.data.scrollWidth);
            }
        };
        window.addEventListener("message", onMessage);
        return () => window.removeEventListener("message", onMessage);
    }, [onTarget, onStory, onTheme, onOverflow]);
}
function useReportDocOverflow(enabled, targetKeyValue) {
    useEffect(() => {
        if (!enabled || window.parent === window) {
            return;
        }
        let frame = 0;
        const check = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
                const doc = document.documentElement;
                if (doc.scrollWidth > doc.clientWidth + 2) {
                    window.parent.postMessage({ type: "bench:overflow", scrollWidth: doc.scrollWidth }, window.location.origin);
                }
            });
        };
        check();
        const observer = typeof ResizeObserver === "function" ? new ResizeObserver(check) : null;
        observer?.observe(document.documentElement);
        observer?.observe(document.body);
        window.addEventListener("resize", check);
        return () => {
            cancelAnimationFrame(frame);
            observer?.disconnect();
            window.removeEventListener("resize", check);
        };
    }, [enabled, targetKeyValue]);
}
function useShellKeyboardNav({ enabled, groups, selectedKey, select, searchInputRef, onFocusSearch, onEscape }) {
    useEffect(() => {
        if (!enabled) {
            return;
        }
        const onKeyDown = (event) => {
            if (event.key === "Escape" && !isEditableElement(event.target)) {
                onEscape();
                return;
            }
            const action = resolveNavAction(event, isEditableElement(event.target));
            if (!action) {
                return;
            }
            if (action === "focus-search") {
                event.preventDefault();
                onFocusSearch();
                requestAnimationFrame(() => {
                    searchInputRef.current?.focus();
                    searchInputRef.current?.select();
                });
                return;
            }
            if (action === "blur-search") {
                searchInputRef.current?.blur();
                return;
            }
            const next = stepNavigation(groups, selectedKey, action);
            if (next) {
                event.preventDefault();
                select(next);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [enabled, searchInputRef, select, selectedKey, groups, onFocusSearch, onEscape]);
}
function filterNavGroups(pages, components, query, changedSlugs) {
    const lowered = query.trim().toLowerCase();
    const filteredPages = changedSlugs
        ? []
        : !lowered
            ? pages
            : pages.filter((page) => page.title.toLowerCase().includes(lowered) || page.group.toLowerCase().includes(lowered));
    const scopedComponents = changedSlugs
        ? components.filter((component) => changedSlugs.has(componentRouteSlug(component)))
        : components;
    const filteredComponents = !lowered
        ? scopedComponents
        : scopedComponents.filter((component) => component.name.toLowerCase().includes(lowered) ||
            component.title.toLowerCase().includes(lowered) ||
            (component.source?.label.toLowerCase().includes(lowered) ?? false) ||
            (component.source?.package.toLowerCase().includes(lowered) ?? false) ||
            component.stories.some((story) => story.name.toLowerCase().includes(lowered)));
    return groupNavItems(filteredPages, filteredComponents);
}
function buildDocHref(target, theme) {
    if (!target) {
        return null;
    }
    return `/${target.kind}/${encodeURIComponent(target.slug)}${theme === "system" ? "" : `?theme=${theme}`}`;
}
function postTarget(frame, target, theme) {
    if (!target) {
        return;
    }
    const message = target.kind === "page"
        ? { type: "bench:select-page", pageSlug: target.slug, theme }
        : { type: "bench:select-component", componentSlug: target.slug, theme };
    frame?.contentWindow?.postMessage(message, window.location.origin);
}
function DocView({ target, registry, pages, decorators, theme, packageName }) {
    if (target?.kind === "page") {
        const page = pages.find((item) => item.slug === target.slug);
        return page ? _jsx(PageDoc, { page: page }) : null;
    }
    const component = registry.manifest.components.find((item) => componentRouteSlug(item) === target?.slug) ??
        registry.manifest.components[0];
    if (!component) {
        return null;
    }
    return (_jsx(ComponentDocPage, { component: component, components: registry.manifest.components, storyLoader: registry.storyLoaders[component.storyFile], decorators: decorators, theme: theme, packageName: packageName, docLoader: registry.docLoaders[component.storyFile] }));
}
function frameTitle(target, pages, manifest) {
    if (target?.kind === "page") {
        return pages.find((page) => page.slug === target.slug)?.title ?? "Documentation";
    }
    const component = manifest.components.find((item) => componentRouteSlug(item) === target?.slug);
    return component ? splitComponentTitle(component.title).label : "Documentation";
}
function ViewerFrame({ frameRef, src, title, viewport, onLoad }) {
    return (_jsx("div", { className: "bench-stage", children: _jsx("div", { className: cx("bench-page", viewport === "desktop" && "bench-page-desktop", viewport === "mobile" && "bench-page-mobile"), children: src ? (_jsx("iframe", { ref: frameRef, title: title, src: src, onLoad: onLoad, className: "bench-frame" })) : (_jsx("div", { className: "bench-empty", children: _jsx("span", { className: "bench-muted", children: "Add a *.stories.tsx file to get started." }) })) }) }));
}
const EMPTY_PAGES = [];
export function ViewerApp({ registry, pages = EMPTY_PAGES, decorators, defaultLayout, packageName, initialChanged }) {
    const [initial] = useState(() => parseRoute(window.location));
    const [selectedStoryId, setSelectedStoryId] = useState(initial.storyId ?? registry.manifest.stories[0]?.id ?? null);
    const [target, setTarget] = useState(() => findInitialTarget(registry.manifest, pages, initial));
    const [theme, setTheme] = useState(initial.theme);
    const [query, setQuery] = useState("");
    const [changedReview, setChangedReview] = useState(initialChanged ?? null);
    const [changedOnly, setChangedOnly] = useState(false);
    const [viewport, setViewport] = useState("auto");
    const [shellWidth, setShellWidth] = useState(() => window.innerWidth);
    const [overflowRequiredWidth, setOverflowRequiredWidth] = useState(0);
    const [manualSidebar, setManualSidebar] = useState(null);
    const searchInputRef = useRef(null);
    const navRef = useRef(null);
    const iframeRef = useRef(null);
    const selectRef = useRef(() => { });
    const [initialFrameSrc] = useState(() => buildDocHref(findInitialTarget(registry.manifest, pages, initial), initial.theme));
    useEffect(() => {
        applyDocumentTheme(theme);
    }, [theme]);
    useEffect(() => connectBenchWebMcp(), []);
    useEffect(() => {
        if (initial.mode !== "shell") {
            return;
        }
        const onResize = () => setShellWidth(window.innerWidth);
        window.addEventListener("resize", onResize);
        return () => window.removeEventListener("resize", onResize);
    }, [initial.mode]);
    useEffect(() => {
        if (initial.mode !== "shell" || initialChanged !== undefined) {
            return;
        }
        let active = true;
        const loadChanged = () => {
            if (typeof fetch !== "function")
                return;
            fetch("/_bench/changed.json", { cache: "no-store" })
                .then((res) => (res.ok ? res.json() : null))
                .then((payload) => {
                if (active && payload && payload.available) {
                    setChangedReview(payload);
                }
            })
                .catch(() => { });
        };
        loadChanged();
        const onVisibility = () => {
            if (document.visibilityState === "visible")
                loadChanged();
        };
        window.addEventListener("focus", loadChanged);
        document.addEventListener("visibilitychange", onVisibility);
        return () => {
            active = false;
            window.removeEventListener("focus", loadChanged);
            document.removeEventListener("visibilitychange", onVisibility);
        };
    }, [initial.mode, initialChanged]);
    useEffect(() => {
        navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView?.({ block: "center" });
    }, []);
    const handleStoryMessage = useCallback((storyId, nextTheme) => {
        setSelectedStoryId((current) => {
            if (current === storyId) {
                const cached = resolveFromCache(storyId, registry, decorators);
                if (cached) {
                    publishState(cached.kind === "ready"
                        ? { status: "ready", storyId }
                        : { status: "error", storyId, error: cached.message });
                }
            }
            return storyId;
        });
        if (nextTheme) {
            setTheme(nextTheme);
        }
    }, [registry, decorators]);
    const handleTargetMessage = useCallback((next, nextTheme) => {
        if (initial.mode === "shell") {
            selectRef.current(next);
        }
        else {
            setTarget(next);
        }
        if (nextTheme) {
            setTheme(nextTheme);
        }
    }, [initial.mode]);
    const handleOverflowMessage = useCallback((scrollWidth) => {
        setOverflowRequiredWidth((current) => Math.max(current, scrollWidth + SIDEBAR_WIDTH, window.innerWidth + 40));
    }, []);
    useViewerMessages({
        onTheme: setTheme,
        onStory: handleStoryMessage,
        onTarget: handleTargetMessage,
        onOverflow: handleOverflowMessage
    });
    const changedComponents = changedReview?.components ?? {};
    const changedSlugSet = changedOnly && Object.keys(changedComponents).length > 0
        ? new Set(Object.keys(changedComponents))
        : undefined;
    const navGroups = filterNavGroups(pages, registry.manifest.components, query, changedSlugSet);
    const selectedKey = target ? targetKey(target) : null;
    const activeDiff = target?.kind === "component" ? changedComponents[target.slug] : undefined;
    const toggleChangedOnly = useCallback(() => setChangedOnly((prev) => !prev), []);
    useReportDocOverflow(initial.mode === "doc", selectedKey);
    const requiredWidth = viewport === "desktop"
        ? 1440 + SIDEBAR_WIDTH
        : viewport === "mobile"
            ? 390 + SIDEBAR_WIDTH
            : Math.max(MIN_FIT_WIDTH, overflowRequiredWidth);
    const autoHidden = shellWidth < requiredWidth;
    const dockedVisible = !autoHidden && manualSidebar !== "closed";
    const overlayVisible = autoHidden && manualSidebar === "open";
    const sidebarVisible = dockedVisible || overlayVisible;
    const select = useCallback((next) => {
        setTarget({ kind: next.kind, slug: next.slug });
        setOverflowRequiredWidth(0);
        if (autoHidden) {
            setManualSidebar(null);
        }
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.delete("story");
        nextUrl.searchParams.delete(next.kind === "page" ? "component" : "page");
        nextUrl.searchParams.set(next.kind, next.slug);
        window.history.replaceState(null, "", nextUrl.toString());
        postTarget(iframeRef.current, next, theme);
        requestAnimationFrame(() => {
            navRef.current
                ?.querySelector('[aria-current="page"]')
                ?.scrollIntoView?.({ block: "nearest" });
        });
    }, [theme, autoHidden]);
    useEffect(() => {
        selectRef.current = select;
    }, [select]);
    const changeTheme = useCallback((nextTheme) => {
        setTheme(nextTheme);
        postTarget(iframeRef.current, target, nextTheme);
    }, [target]);
    const toggleSidebar = useCallback(() => {
        setManualSidebar((current) => {
            if (autoHidden) {
                return current === "open" ? null : "open";
            }
            return current === "closed" ? null : "closed";
        });
    }, [autoHidden]);
    const openForSearch = useCallback(() => {
        if (!sidebarVisible) {
            setManualSidebar("open");
        }
    }, [sidebarVisible]);
    const closeOverlay = useCallback(() => {
        if (overlayVisible) {
            setManualSidebar(null);
        }
    }, [overlayVisible]);
    useShellKeyboardNav({
        enabled: initial.mode === "shell",
        groups: navGroups,
        selectedKey,
        select,
        searchInputRef,
        onFocusSearch: openForSearch,
        onEscape: closeOverlay
    });
    if (initial.mode === "isolated" && selectedStoryId) {
        return (_jsx(StoryCanvas, { storyId: selectedStoryId, registry: registry, decorators: decorators, defaultLayout: defaultLayout }));
    }
    if (initial.mode === "doc") {
        return (_jsx(DocView, { target: target, registry: registry, pages: pages, decorators: decorators, theme: theme, packageName: packageName }));
    }
    const mainContent = (_jsxs("main", { className: "bench-main", "aria-label": "Preview", children: [_jsx(ViewerToolbar, { title: frameTitle(target, pages, registry.manifest), theme: theme, onThemeChange: changeTheme, viewport: viewport, onViewportChange: setViewport, openHref: buildDocHref(target, theme), sidebarVisible: sidebarVisible, onToggleSidebar: toggleSidebar, activeDiff: activeDiff }), _jsx(ViewerFrame, { frameRef: iframeRef, src: initialFrameSrc, title: frameTitle(target, pages, registry.manifest), viewport: viewport, onLoad: () => postTarget(iframeRef.current, target, theme) })] }));
    return (_jsxs("div", { className: "bench-shell", "data-bench-chrome": "", "data-sidebar": dockedVisible ? "docked" : "hidden", children: [dockedVisible ? (_jsxs(Resizable, { className: "bench-resizable", autoSaveId: "bench-sidebar", children: [_jsx(ResizablePanel, { id: "sidebar", defaultSize: "240px", minSize: "180px", maxSize: "420px", className: "bench-sidebar-panel", children: _jsx(ViewerSidebar, { title: registry.title, query: query, onQueryChange: setQuery, groups: navGroups, selectedKey: selectedKey, onSelect: select, searchInputRef: searchInputRef, navRef: navRef, changedComponents: changedComponents, changedOnly: changedOnly, onToggleChangedOnly: toggleChangedOnly }) }), _jsx(ResizableHandle, { "aria-label": "Resize sidebar", className: "bench-resize-handle" }), _jsx(ResizablePanel, { id: "main", minSize: "320px", className: "bench-main-panel", children: mainContent })] })) : (mainContent), overlayVisible ? (_jsxs(_Fragment, { children: [_jsx("div", { className: "bench-scrim", onClick: () => setManualSidebar(null), "aria-hidden": "true" }), _jsx(ViewerSidebar, { title: registry.title, query: query, onQueryChange: setQuery, groups: navGroups, selectedKey: selectedKey, onSelect: select, searchInputRef: searchInputRef, navRef: navRef, changedComponents: changedComponents, changedOnly: changedOnly, onToggleChangedOnly: toggleChangedOnly, overlay: true })] })) : null] }));
}
//# sourceMappingURL=ViewerApp.js.map