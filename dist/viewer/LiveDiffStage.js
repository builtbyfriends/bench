import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useRef, useState } from "react";
function buildStorySrc(baseUrl, storyId, theme) {
    const cleanBase = baseUrl.replace(/\/+$/, "");
    const query = theme === "system" ? "" : `?theme=${theme}`;
    return `${cleanBase}/story/${encodeURIComponent(storyId)}${query}`;
}
export function LiveDiffStage({ storyId, beforeBaseUrl, afterBaseUrl, theme = "system", mode = "scrubber", interact = false }) {
    const [scrub, setScrub] = useState(50);
    const [opacity, setOpacity] = useState(50);
    const draggingRef = useRef(false);
    const containerRef = useRef(null);
    const beforeSrc = buildStorySrc(beforeBaseUrl, storyId, theme);
    const afterSrc = buildStorySrc(afterBaseUrl, storyId, theme);
    const updateScrub = (event) => {
        const box = containerRef.current;
        if (!box) {
            return;
        }
        const rect = box.getBoundingClientRect();
        const clamped = Math.min(Math.max(event.clientX - rect.left, 0), rect.width);
        setScrub(rect.width > 0 ? (clamped / rect.width) * 100 : 50);
    };
    if (mode === "side") {
        return (_jsxs("div", { style: {
                display: "grid",
                gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                gap: "12px",
                width: "100%",
                height: "100%"
            }, children: [_jsx("iframe", { title: `${storyId} before`, src: beforeSrc, style: { width: "100%", height: "100%", border: "none" } }), _jsx("iframe", { title: `${storyId} after`, src: afterSrc, style: { width: "100%", height: "100%", border: "none" } })] }));
    }
    const afterFrameStyle = {
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        border: "none",
        pointerEvents: interact ? "auto" : "none"
    };
    if (mode === "scrubber") {
        afterFrameStyle.clipPath = `inset(0 0 0 ${scrub}%)`;
    }
    else if (mode === "diff") {
        afterFrameStyle.mixBlendMode = "difference";
    }
    else {
        afterFrameStyle.opacity = opacity / 100;
    }
    return (_jsxs("div", { style: { display: "flex", flexDirection: "column", gap: "8px", width: "100%", height: "100%" }, children: [mode === "onion" ? (_jsxs("div", { style: { display: "flex", alignItems: "center", gap: "8px", fontSize: "12px" }, children: [_jsx("span", { children: "Opacity" }), _jsx("input", { type: "range", "aria-label": "After layer opacity", min: 0, max: 100, value: opacity, onChange: (event) => setOpacity(Number(event.target.value)) }), _jsxs("span", { children: [opacity, "%"] })] })) : null, _jsxs("div", { ref: containerRef, onPointerDown: (event) => {
                    if (mode !== "scrubber" || interact) {
                        return;
                    }
                    draggingRef.current = true;
                    event.currentTarget.setPointerCapture(event.pointerId);
                    updateScrub(event);
                }, onPointerMove: (event) => {
                    if (!draggingRef.current) {
                        return;
                    }
                    updateScrub(event);
                }, onPointerUp: () => {
                    draggingRef.current = false;
                }, style: {
                    position: "relative",
                    flex: 1,
                    minHeight: "360px",
                    width: "100%",
                    overflow: "hidden",
                    cursor: mode === "scrubber" && !interact ? "ew-resize" : "default"
                }, children: [_jsx("iframe", { title: `${storyId} before`, src: beforeSrc, style: {
                            position: "absolute",
                            inset: 0,
                            width: "100%",
                            height: "100%",
                            border: "none",
                            pointerEvents: interact ? "auto" : "none"
                        } }), _jsx("iframe", { title: `${storyId} after`, src: afterSrc, style: afterFrameStyle }), mode === "scrubber" ? (_jsx("div", { style: {
                            position: "absolute",
                            top: 0,
                            bottom: 0,
                            left: `${scrub}%`,
                            width: "2px",
                            background: "var(--bench-accent, currentColor)",
                            pointerEvents: "none"
                        } })) : null] })] }));
}
//# sourceMappingURL=LiveDiffStage.js.map