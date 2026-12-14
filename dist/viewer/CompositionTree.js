import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
function slugify(input) {
    return input
        .trim()
        .replaceAll(/([a-z0-9])([A-Z])/g, "$1-$2")
        .replaceAll(/[^a-zA-Z0-9]+/g, "-")
        .replaceAll(/^-+|-+$/g, "")
        .toLowerCase();
}
function splitTitle(title) {
    const parts = title.split("/").filter(Boolean);
    if (parts.length <= 1) {
        return { category: "Components", label: title };
    }
    const label = parts.at(-1) ?? title;
    const category = parts.slice(0, -1).join(" / ");
    return { category, label };
}
function buildComponentLookup(components) {
    const map = new Map();
    for (const entry of components) {
        const slug = slugify(entry.title);
        const { category, label } = splitTitle(entry.title);
        const target = {
            slug,
            label,
            category,
            sourceLabel: entry.source?.label
        };
        const byName = slugify(entry.name);
        if (byName && !map.has(byName)) {
            map.set(byName, target);
        }
        const byLabel = slugify(label);
        if (byLabel && !map.has(byLabel)) {
            map.set(byLabel, target);
        }
    }
    return map;
}
function resolveComponentLink(node, lookup, currentSlug) {
    if (node.kind === "slot") {
        return undefined;
    }
    const candidates = [slugify(node.name)];
    if (node.name.includes(".")) {
        const tail = node.name.split(".").at(-1);
        if (tail) {
            candidates.push(slugify(tail));
        }
    }
    if (node.name.startsWith("ui-")) {
        candidates.push(slugify(node.name.slice(3)));
    }
    for (const key of candidates) {
        const match = lookup.get(key);
        if (match && match.slug !== currentSlug) {
            return match;
        }
    }
    return undefined;
}
function buildComponentHref(slug) {
    if (typeof window === "undefined") {
        return { href: `/?component=${encodeURIComponent(slug)}`, inFrame: false };
    }
    const inFrame = window.parent !== window;
    if (inFrame) {
        return { href: `/?component=${encodeURIComponent(slug)}`, inFrame: true };
    }
    if (window.location.pathname.startsWith("/component/")) {
        const search = window.location.search;
        return { href: `/component/${encodeURIComponent(slug)}${search}`, inFrame: false };
    }
    return { href: `/?component=${encodeURIComponent(slug)}`, inFrame: false };
}
function TreeBranch({ nodes, lookup, currentSlug }) {
    if (nodes.length === 0) {
        return null;
    }
    return (_jsx("ul", { className: "bench-tree-branch", role: "group", children: nodes.map((node, index) => {
            const match = resolveComponentLink(node, lookup, currentSlug);
            const key = `${node.kind ?? "component"}:${node.name}:${index}`;
            const handleClick = (event) => {
                if (!match ||
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey ||
                    event.button !== 0) {
                    return;
                }
                if (typeof window !== "undefined" && window.parent && window.parent !== window) {
                    event.preventDefault();
                    window.parent.postMessage({ type: "bench:select-component", componentSlug: match.slug }, window.location.origin);
                }
            };
            const linkTarget = match ? buildComponentHref(match.slug) : null;
            return (_jsxs("li", { className: "bench-tree-item", role: "treeitem", "aria-expanded": node.children.length > 0 ? true : undefined, children: [_jsx("div", { className: "bench-tree-row", children: match && linkTarget ? (_jsxs("a", { className: "bench-tree-link", href: linkTarget.href, target: linkTarget.inFrame ? "_top" : undefined, onClick: handleClick, children: [_jsx("span", { className: "bench-tree-name", children: node.name }), _jsx("span", { className: "bench-tree-meta", children: match.sourceLabel ? `${match.category} · ${match.sourceLabel}` : match.category })] })) : (_jsx("span", { className: node.kind === "slot" ? "bench-tree-slot" : "bench-tree-node", children: node.name })) }), _jsx(TreeBranch, { nodes: node.children, lookup: lookup, currentSlug: currentSlug })] }, key));
        }) }));
}
export function CompositionTree({ rootName, currentSlug, nodes, components }) {
    if (nodes.length === 0) {
        return null;
    }
    const lookup = buildComponentLookup(components);
    return (_jsx("section", { className: "bench-section", "aria-label": "Composition", children: _jsxs("div", { className: "bench-tree", role: "tree", "aria-label": `${rootName} component hierarchy`, children: [_jsx("div", { className: "bench-tree-root", children: _jsx("span", { className: "bench-tree-name", children: rootName }) }), _jsx(TreeBranch, { nodes: nodes, lookup: lookup, currentSlug: currentSlug })] }) }));
}
//# sourceMappingURL=CompositionTree.js.map