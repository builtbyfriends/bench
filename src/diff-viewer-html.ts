import { readFileSync } from "node:fs"
import type { PixelDiffReport, VisualDiffEntry } from "./pixel-diff.ts"

type EmbeddedEntry = {
  key: string
  storyId: string
  theme: string
  status: VisualDiffEntry["status"]
  diffPixels: number
  totalPixels: number
  diffRatio: number
  width?: number | undefined
  height?: number | undefined
  beforeDataUrl?: string | undefined
  afterDataUrl?: string | undefined
  diffDataUrl?: string | undefined
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

function toPngDataUrl(filePath?: string): string | undefined {
  if (!filePath) {
    return undefined
  }
  return `data:image/png;base64,${readFileSync(filePath).toString("base64")}`
}

export function renderDiffViewerHtml(report: PixelDiffReport, title = "Changed Visual Diff Viewer"): string {
  const embedded: Array<EmbeddedEntry> = report.entries.map((entry) => ({
    key: entry.key,
    storyId: entry.storyId,
    theme: entry.theme,
    status: entry.status,
    diffPixels: entry.diffPixels,
    totalPixels: entry.totalPixels,
    diffRatio: entry.diffRatio,
    width: entry.width,
    height: entry.height,
    beforeDataUrl: toPngDataUrl(entry.beforePath),
    afterDataUrl: toPngDataUrl(entry.afterPath),
    diffDataUrl: toPngDataUrl(entry.diffPath)
  }))

  const payload = JSON.stringify({
    title,
    summary: {
      totalChecked: report.totalChecked,
      changedCount: report.changedCount,
      addedCount: report.addedCount,
      removedCount: report.removedCount,
      unchangedCount: report.unchangedCount,
      durationMs: report.durationMs
    },
    entries: embedded
  })
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(title)}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0f1115; color: #e5e7eb; height: 100vh; display: grid; grid-template-columns: 280px minmax(0, 1fr); overflow: hidden; }
  aside { border-right: 1px solid #232732; display: flex; flex-direction: column; overflow: hidden; background: #14171f; }
  .head { padding: 12px; border-bottom: 1px solid #232732; }
  .head h1 { margin: 0 0 8px; font-size: 13px; font-weight: 600; }
  .pills { display: flex; gap: 6px; flex-wrap: wrap; font-size: 11px; }
  .pill { padding: 2px 7px; border-radius: 999px; border: 1px solid #2a3040; cursor: pointer; background: transparent; color: #9ca3af; }
  .pill.active { background: #2563eb; border-color: #2563eb; color: #fff; }
  .list { overflow-y: auto; padding: 8px; flex: 1; }
  .item { width: 100%; text-align: left; padding: 8px; border-radius: 8px; border: 1px solid transparent; background: transparent; color: inherit; cursor: pointer; margin-bottom: 4px; }
  .item:hover { background: #1c202b; }
  .item.active { background: #1f2535; border-color: #3b82f6; }
  .item-top { display: flex; justify-content: space-between; align-items: center; gap: 6px; font-size: 12px; font-weight: 500; }
  .item-sub { font-size: 11px; color: #9ca3af; font-family: ui-monospace, monospace; margin-top: 2px; }
  .badge { font-size: 10px; padding: 1px 6px; border-radius: 999px; text-transform: uppercase; font-weight: 600; }
  .b-changed { background: rgba(239,68,68,.18); color: #f87171; }
  .b-added { background: rgba(16,185,129,.18); color: #34d399; }
  .b-removed { background: rgba(245,158,11,.18); color: #fbbf24; }
  .b-unchanged { background: rgba(156,163,175,.15); color: #9ca3af; }
  main { display: flex; flex-direction: column; min-width: 0; overflow: hidden; }
  header { padding: 10px 16px; border-bottom: 1px solid #232732; display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; background: #14171f; }
  .modes { display: inline-flex; gap: 4px; background: #0f1115; padding: 3px; border-radius: 8px; border: 1px solid #232732; }
  .modes button { border: none; background: transparent; color: #9ca3af; padding: 5px 10px; border-radius: 6px; font-size: 12px; cursor: pointer; }
  .modes button.active { background: #2563eb; color: #fff; }
  .stage { flex: 1; overflow: auto; padding: 20px; display: flex; flex-direction: column; align-items: center; gap: 12px; }
  .side { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; width: 100%; max-width: 1280px; }
  .frame { background: #181c24; border: 1px solid #262b38; border-radius: 10px; overflow: hidden; }
  .frame-label { padding: 6px 10px; font-size: 11px; color: #9ca3af; border-bottom: 1px solid #262b38; font-family: ui-monospace, monospace; }
  .frame img { display: block; max-width: 100%; height: auto; }
  .swipe-wrap { position: relative; display: inline-block; max-width: 100%; border: 1px solid #262b38; border-radius: 10px; overflow: hidden; user-select: none; }
  .swipe-wrap img { display: block; max-width: 100%; height: auto; }
  .swipe-after { position: absolute; inset: 0; overflow: hidden; }
  .swipe-line { position: absolute; top: 0; bottom: 0; width: 2px; background: #3b82f6; pointer-events: none; }
  .controls { display: flex; align-items: center; gap: 10px; font-size: 12px; color: #9ca3af; }
</style>
</head>
<body>
<aside>
  <div class="head">
    <h1 id="title"></h1>
    <div class="pills" id="filters"></div>
  </div>
  <div class="list" id="list"></div>
</aside>
<main>
  <header>
    <div>
      <div id="active-title" style="font-size:13px;font-weight:600;font-family:ui-monospace,monospace;"></div>
      <div id="active-stats" style="font-size:11px;color:#9ca3af;margin-top:2px;"></div>
    </div>
    <div class="modes" id="modes">
      <button data-mode="side">1 Side-by-side</button>
      <button data-mode="swipe">2 Swipe</button>
      <button data-mode="diff">3 Pixel diff</button>
      <button data-mode="onion">4 Onion / Blink</button>
    </div>
  </header>
  <div class="stage" id="stage"></div>
</main>
<script>
const REPORT = ${payload};
const state = { filter: "changed", mode: "swipe", index: 0, swipe: 50, opacity: 50 };
document.getElementById("title").textContent = REPORT.title + " (" + REPORT.summary.durationMs + "ms)";

function visibleEntries() {
  if (state.filter === "all") return REPORT.entries;
  return REPORT.entries.filter((e) => e.status === state.filter);
}

const VALID_STATUSES = new Set(["changed", "added", "removed", "unchanged"]);

function makeFrame(labelText, imgSrc, emptyText) {
  const frame = document.createElement("div");
  frame.className = "frame";
  const label = document.createElement("div");
  label.className = "frame-label";
  label.textContent = labelText;
  frame.appendChild(label);
  if (imgSrc) {
    const img = document.createElement("img");
    img.src = imgSrc;
    frame.appendChild(img);
  } else {
    const empty = document.createElement("div");
    empty.style.padding = "24px";
    empty.style.color = "#9ca3af";
    empty.textContent = emptyText;
    frame.appendChild(empty);
  }
  return frame;
}

function renderFilters() {
  const defs = [
    ["changed", "Changed (" + REPORT.summary.changedCount + ")"],
    ["added", "Added (" + REPORT.summary.addedCount + ")"],
    ["removed", "Removed (" + REPORT.summary.removedCount + ")"],
    ["unchanged", "Unchanged (" + REPORT.summary.unchangedCount + ")"],
    ["all", "All (" + REPORT.summary.totalChecked + ")"],
  ];
  const el = document.getElementById("filters");
  el.replaceChildren(...defs.map(([k, label]) => {
    const btn = document.createElement("button");
    btn.className = "pill" + (state.filter === k ? " active" : "");
    btn.dataset.f = k;
    btn.textContent = label;
    return btn;
  }));
}

function renderList() {
  const entries = visibleEntries();
  if (state.index >= entries.length) state.index = 0;
  const el = document.getElementById("list");
  if (entries.length === 0) {
    const empty = document.createElement("div");
    empty.style.padding = "16px";
    empty.style.fontSize = "12px";
    empty.style.color = "#9ca3af";
    empty.textContent = "No stories in this filter.";
    el.replaceChildren(empty);
    return;
  }
  el.replaceChildren(...entries.map((e, i) => {
    const pct = (e.diffRatio * 100).toFixed(2) + "%";
    const statusClass = VALID_STATUSES.has(e.status) ? e.status : "unchanged";
    const btn = document.createElement("button");
    btn.className = "item" + (i === state.index ? " active" : "");
    btn.dataset.i = String(i);

    const top = document.createElement("div");
    top.className = "item-top";
    const storySpan = document.createElement("span");
    storySpan.textContent = e.storyId;
    const badge = document.createElement("span");
    badge.className = "badge b-" + statusClass;
    badge.textContent = e.status;
    top.append(storySpan, badge);

    const sub = document.createElement("div");
    sub.className = "item-sub";
    sub.textContent = e.theme + " · " + e.diffPixels + "px (" + pct + ")";

    btn.append(top, sub);
    return btn;
  }));
}

function renderStage() {
  const entries = visibleEntries();
  const e = entries[state.index];
  document.querySelectorAll("#modes button").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
  const stage = document.getElementById("stage");
  if (!e) {
    document.getElementById("active-title").textContent = "Nothing selected";
    document.getElementById("active-stats").textContent = "";
    stage.replaceChildren();
    return;
  }
  document.getElementById("active-title").textContent = e.storyId + " [" + e.theme + "]";
  document.getElementById("active-stats").textContent = e.diffPixels + " diff px / " + e.totalPixels + " px (" + (e.diffRatio * 100).toFixed(3) + "%) · Keys: 1-4 modes, j/k nav, Space blink";
  if (state.mode === "side") {
    const side = document.createElement("div");
    side.className = "side";
    side.append(
      makeFrame("Before", e.beforeDataUrl, "None"),
      makeFrame("After", e.afterDataUrl, "None")
    );
    stage.replaceChildren(side);
  } else if (state.mode === "diff") {
    stage.replaceChildren(makeFrame("Pixel Diff (" + e.diffPixels + "px)", e.diffDataUrl, "Identical pixels"));
  } else if (state.mode === "swipe") {
    const controls = document.createElement("div");
    controls.className = "controls";
    const beforeLabel = document.createElement("span");
    beforeLabel.textContent = "Before";
    const range = document.createElement("input");
    range.id = "swipe-range";
    range.type = "range";
    range.min = "0";
    range.max = "100";
    range.value = String(state.swipe);
    const afterLabel = document.createElement("span");
    afterLabel.textContent = "After";
    controls.append(beforeLabel, range, afterLabel);

    const wrap = document.createElement("div");
    wrap.className = "swipe-wrap";
    if (e.beforeDataUrl) {
      const beforeImg = document.createElement("img");
      beforeImg.src = e.beforeDataUrl;
      wrap.appendChild(beforeImg);
    }
    const afterWrap = document.createElement("div");
    afterWrap.className = "swipe-after";
    afterWrap.id = "swipe-after";
    afterWrap.style.clipPath = "inset(0 0 0 " + state.swipe + "%)";
    if (e.afterDataUrl) {
      const afterImg = document.createElement("img");
      afterImg.src = e.afterDataUrl;
      afterWrap.appendChild(afterImg);
    }
    const line = document.createElement("div");
    line.className = "swipe-line";
    line.id = "swipe-line";
    line.style.left = state.swipe + "%";
    wrap.append(afterWrap, line);

    stage.replaceChildren(controls, wrap);
    range.addEventListener("input", () => {
      state.swipe = Number(range.value);
      afterWrap.style.clipPath = "inset(0 0 0 " + state.swipe + "%)";
      line.style.left = state.swipe + "%";
    });
  } else {
    const controls = document.createElement("div");
    controls.className = "controls";
    const opLabel = document.createElement("span");
    opLabel.textContent = "Opacity";
    const range = document.createElement("input");
    range.id = "onion-range";
    range.type = "range";
    range.min = "0";
    range.max = "100";
    range.value = String(state.opacity);
    const opVal = document.createElement("span");
    opVal.id = "onion-val";
    opVal.textContent = state.opacity + "%";
    controls.append(opLabel, range, opVal);

    const wrap = document.createElement("div");
    wrap.className = "swipe-wrap";
    if (e.beforeDataUrl) {
      const beforeImg = document.createElement("img");
      beforeImg.src = e.beforeDataUrl;
      wrap.appendChild(beforeImg);
    }
    const afterWrap = document.createElement("div");
    afterWrap.className = "swipe-after";
    afterWrap.id = "onion-after";
    afterWrap.style.opacity = String(state.opacity / 100);
    if (e.afterDataUrl) {
      const afterImg = document.createElement("img");
      afterImg.src = e.afterDataUrl;
      afterWrap.appendChild(afterImg);
    }
    wrap.appendChild(afterWrap);

    stage.replaceChildren(controls, wrap);
    range.addEventListener("input", () => {
      state.opacity = Number(range.value);
      afterWrap.style.opacity = String(state.opacity / 100);
      opVal.textContent = state.opacity + "%";
    });
  }
}

function renderAll() { renderFilters(); renderList(); renderStage(); }
document.getElementById("filters").addEventListener("click", (ev) => { const b = ev.target.closest("[data-f]"); if (!b) return; state.filter = b.dataset.f; state.index = 0; renderAll(); });
document.getElementById("list").addEventListener("click", (ev) => { const b = ev.target.closest("[data-i]"); if (!b) return; state.index = Number(b.dataset.i); renderAll(); });
document.getElementById("modes").addEventListener("click", (ev) => { const b = ev.target.closest("[data-mode]"); if (!b) return; state.mode = b.dataset.mode; renderStage(); });
window.addEventListener("keydown", (ev) => {
  if (ev.key === "1") { state.mode = "side"; renderStage(); }
  else if (ev.key === "2") { state.mode = "swipe"; renderStage(); }
  else if (ev.key === "3") { state.mode = "diff"; renderStage(); }
  else if (ev.key === "4") { state.mode = "onion"; renderStage(); }
  else if (ev.key === "j") { const n = visibleEntries().length; if (n) { state.index = (state.index + 1) % n; renderAll(); } }
  else if (ev.key === "k") { const n = visibleEntries().length; if (n) { state.index = (state.index - 1 + n) % n; renderAll(); } }
  else if (ev.key === " " && state.mode === "onion") { ev.preventDefault(); state.opacity = state.opacity > 50 ? 0 : 100; renderStage(); }
});
if (REPORT.summary.changedCount === 0) state.filter = "all";
renderAll();
</script>
</body>
</html>`
}
