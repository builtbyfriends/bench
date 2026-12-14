import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
export function cx(...names) {
    return names.filter(Boolean).join(" ");
}
const paths = {
    search: (_jsxs(_Fragment, { children: [_jsx("circle", { cx: "11", cy: "11", r: "7" }), _jsx("path", { d: "m20 20-3.5-3.5" })] })),
    link: (_jsx("path", { d: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" })),
    sun: (_jsxs(_Fragment, { children: [_jsx("circle", { cx: "12", cy: "12", r: "4" }), _jsx("path", { d: "M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" })] })),
    moon: _jsx("path", { d: "M20 14A8 8 0 1 1 10 4a6 6 0 0 0 10 10z" }),
    computer: (_jsxs(_Fragment, { children: [_jsx("rect", { x: "3", y: "4", width: "18", height: "12", rx: "2" }), _jsx("path", { d: "M8 20h8M12 16v4" })] })),
    sidebar: (_jsxs(_Fragment, { children: [_jsx("rect", { x: "3", y: "4", width: "18", height: "16", rx: "2" }), _jsx("path", { d: "M9 4v16" })] }))
};
export function Icon({ name }) {
    const path = paths[name];
    if (!path) {
        return null;
    }
    return (_jsx("svg", { className: "bench-icon", "aria-hidden": "true", "data-icon": name, viewBox: "0 0 24 24", children: path }));
}
//# sourceMappingURL=parts.js.map