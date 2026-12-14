import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// Bench draws a component's anatomy and spec from its parts as they render: Speccer pins every
// part (each element with a data-slot), and the key beside it reads each part's size, spacing and
// type from the browser and names the design token each value comes from.
import { useEffect, useRef, useState } from "react";
import speccer, { removeSpeccer } from "@phun-ky/speccer";
import "@phun-ky/speccer/dist/speccer.css";
const LITERALS = "123456789";
// Token values by what they resolve to, read once from every custom property the page's stylesheets set.
let tokenIndex = null;
function tokens(scope) {
    if (tokenIndex) {
        return tokenIndex;
    }
    const names = new Set();
    const visit = (rules) => {
        for (const rule of rules) {
            if (rule instanceof CSSStyleRule) {
                for (const property of rule.style) {
                    if (property.startsWith("--")) {
                        names.add(property);
                    }
                }
            }
            if ("cssRules" in rule && rule.cssRules instanceof CSSRuleList) {
                visit(rule.cssRules);
            }
        }
    };
    for (const sheet of document.styleSheets) {
        try {
            visit(sheet.cssRules);
        }
        catch {
            // A stylesheet from another origin can't be read.
        }
    }
    const probe = document.createElement("span");
    probe.style.position = "absolute";
    probe.style.visibility = "hidden";
    scope.append(probe);
    const index = new Map();
    for (const name of names) {
        probe.style.width = `var(${name})`;
        const value = getComputedStyle(probe).width;
        if (value.endsWith("px") && value !== "0px") {
            index.set(value, [...(index.get(value) ?? []), name]);
        }
    }
    probe.remove();
    tokenIndex = index;
    return index;
}
const FAMILY = {
    Height: /^--size-/,
    Width: /^--size-/,
    Padding: /^--space-/,
    Gap: /^--space-/,
    Radius: /^--radius-/,
    "Font size": /^--font-size-/,
    "Line height": /^--line-height-/
};
function token(index, label, value) {
    const names = index.get(value) ?? [];
    const family = FAMILY[label];
    return names.find((name) => family?.test(name)) ?? (family ? undefined : names[0]);
}
function measure(part, index) {
    const style = getComputedStyle(part);
    const box = part.getBoundingClientRect();
    const specs = [];
    const add = (label, value) => {
        if (value && value !== "0px" && value !== "normal" && value !== "auto") {
            specs.push({ label, value, token: token(index, label, value) });
        }
    };
    add("Height", `${Math.round(box.height)}px`);
    const block = style.paddingBlockStart === style.paddingBlockEnd
        ? style.paddingBlockStart
        : `${style.paddingBlockStart} ${style.paddingBlockEnd}`;
    const inline = style.paddingInlineStart === style.paddingInlineEnd
        ? style.paddingInlineStart
        : `${style.paddingInlineStart} ${style.paddingInlineEnd}`;
    const padding = block === inline ? block : `${block} ${inline}`;
    if (padding !== "0px") {
        const named = [...new Set([block, inline])]
            .filter((value) => value !== "0px")
            .map((value) => token(index, "Padding", value));
        specs.push({ label: "Padding", value: padding, token: named.filter(Boolean).join(" ") || undefined });
    }
    if (style.display.includes("flex") || style.display.includes("grid")) {
        add("Gap", style.columnGap);
    }
    add("Radius", style.borderTopLeftRadius);
    if (part.childElementCount === 0 && part.textContent?.trim()) {
        add("Font size", style.fontSize);
        add("Line height", style.lineHeight);
        specs.push({ label: "Weight", value: style.fontWeight });
    }
    return specs;
}
const visible = (element) => {
    const box = element.getBoundingClientRect();
    return box.width > 0 && box.height > 0;
};
let drawing = Promise.resolve();
export function Anatomy({ story }) {
    const stage = useRef(null);
    const [parts, setParts] = useState([]);
    useEffect(() => {
        const area = stage.current;
        if (!area) {
            return;
        }
        let live = true;
        let frame = 0;
        let timer;
        let lastSignature = "";
        const pinned = [...area.querySelectorAll("[data-slot]")].filter(visible);
        if (pinned.length === 0) {
            return;
        }
        // The outermost part pins to the left; the parts inside it take turns above and below.
        pinned.forEach((part, index) => part.setAttribute("data-speccer", `pin ${index === 0 ? "left" : index % 2 === 1 ? "top" : "bottom"}`));
        const signature = () => pinned
            .map((part) => {
            const r = part.getBoundingClientRect();
            return `${Math.round(r.left + window.scrollX)},${Math.round(r.top + window.scrollY)},${Math.round(r.width)},${Math.round(r.height)}`;
        })
            .join(";");
        const read = () => {
            const index = tokens(area);
            setParts(pinned.map((part) => ({ name: part.dataset.slot ?? part.localName, specs: measure(part, index) })));
        };
        const draw = (force = false) => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
                if (!live) {
                    return;
                }
                const nextSignature = signature();
                if (!force && nextSignature === lastSignature) {
                    return;
                }
                lastSignature = nextSignature;
                drawing = drawing.then(async () => {
                    if (live) {
                        removeSpeccer();
                        await speccer();
                    }
                });
            });
        };
        const scheduleDraw = () => {
            if (timer !== undefined) {
                clearTimeout(timer);
            }
            timer = setTimeout(() => {
                timer = undefined;
                draw();
            }, 120);
        };
        void document.fonts.ready.then(() => {
            if (live) {
                read();
                draw(true);
            }
        });
        const resize = new ResizeObserver(scheduleDraw);
        resize.observe(area);
        window.addEventListener("resize", scheduleDraw);
        // A drawing wider than the page scrolls sideways, and the pins follow once scrolling settles.
        area.addEventListener("scroll", scheduleDraw, { passive: true });
        return () => {
            live = false;
            cancelAnimationFrame(frame);
            if (timer !== undefined) {
                clearTimeout(timer);
            }
            resize.disconnect();
            window.removeEventListener("resize", scheduleDraw);
            area.removeEventListener("scroll", scheduleDraw);
            removeSpeccer();
        };
    }, [story]);
    return (_jsxs("figure", { className: "bench-anatomy", "data-bench-anatomy": true, children: [_jsx("div", { ref: stage, className: "bench-anatomy-stage", "data-bench-stage": "", "data-speccer": "pin-area", "data-speccer-literals": LITERALS, children: _jsx(story.Component, {}) }), _jsx("ol", { className: "bench-anatomy-key", children: parts.map((part, index) => (_jsxs("li", { children: [_jsx("span", { className: "bench-anatomy-pin", "aria-hidden": "true", children: LITERALS[index % LITERALS.length] }), _jsxs("span", { className: "bench-anatomy-part", children: [_jsx("code", { children: part.name }), _jsx("span", { className: "bench-anatomy-specs", children: part.specs.map((spec) => (_jsxs("span", { children: [spec.label, " ", spec.value, spec.token ? _jsx("code", { children: spec.token.replaceAll("--", "") }) : null] }, spec.label))) })] })] }, `${part.name}-${part.specs.map((spec) => `${spec.label}:${spec.value}`).join("|")}`))) })] }));
}
//# sourceMappingURL=Anatomy.js.map