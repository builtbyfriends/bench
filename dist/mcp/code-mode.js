import { existsSync, readFileSync } from "node:fs";
import { Host, Runtime } from "psychoscript";
import { searchComponents } from "../agent-docs.js";
import { buildCompositionGraph } from "../composition-graph.js";
import { loadBenchConfig } from "../config.js";
import { checkProjectDocs } from "../doc-templates.js";
import { resolveStoryDiskPath } from "../manifest.js";
import { runBenchCheck } from "../rails.js";
import { buildCompositionPalette, findSimilarComponents } from "../similarity.js";
import { blockingA11yViolations } from "./browser.js";
function summarizeStoryRender(result) {
    return {
        storyId: result.storyId,
        theme: result.theme,
        url: result.url,
        ok: result.ok,
        ...(result.runtimeError ? { runtimeError: result.runtimeError } : {}),
        consoleErrors: result.consoleErrors,
        pageErrors: result.pageErrors,
        metrics: result.metrics,
        clippedContent: result.clippedContent,
        ...(result.a11yViolations ? { a11yViolations: result.a11yViolations } : {}),
        ...(result.ariaSnapshot ? { ariaSnapshot: result.ariaSnapshot } : {})
    };
}
function asRecord(value) {
    return value && typeof value === "object" && !Array.isArray(value)
        ? value
        : {};
}
/**
 * Confined Psychoscript VM ("Code Mode") exposing Bench's design-system catalog,
 * Rails checks, composition graph, similarity engine, and headless browser tools.
 * Programs have zero ambient filesystem, network, process, or timer access.
 */
export function createBenchCodeModeRuntime(ctx) {
    const { rootDir, scan, pool, getViewerUrl } = ctx;
    return Runtime.make({
        globals: () => ({
            bench: {
                listComponents: Host.fn(([filter]) => {
                    const manifest = scan();
                    const needle = typeof filter === "string" ? filter.trim().toLowerCase() : "";
                    const components = manifest.components
                        .filter((component) => !needle ||
                        component.name.toLowerCase().includes(needle) ||
                        component.title.toLowerCase().includes(needle) ||
                        component.stories.some((story) => story.id.toLowerCase().includes(needle)))
                        .map((component) => ({
                        name: component.name,
                        title: component.title,
                        storyFile: component.storyFile,
                        componentFile: component.componentFile,
                        ...(component.source ? { source: component.source } : {}),
                        propCount: component.props.length,
                        requiredProps: component.props.filter((p) => p.required).map((p) => p.name),
                        stories: component.stories.map((story) => ({
                            id: story.id,
                            name: story.name,
                            exportName: story.exportName,
                            line: story.line
                        }))
                    }));
                    return {
                        totalComponents: components.length,
                        totalStories: components.reduce((sum, c) => sum + c.stories.length, 0),
                        components
                    };
                }),
                getComponent: Host.fn(([query, includeSource]) => {
                    if (typeof query !== "string" || !query.trim()) {
                        throw new Error("getComponent(query) requires a non-empty string query");
                    }
                    const manifest = scan();
                    const needle = query.trim().toLowerCase();
                    const match = manifest.components.find((component) => component.name.toLowerCase() === needle ||
                        component.title.toLowerCase() === needle ||
                        component.stories.some((story) => story.id.toLowerCase() === needle));
                    if (!match) {
                        return null;
                    }
                    const storyPath = resolveStoryDiskPath(rootDir, match.storyFile, match.source);
                    return {
                        ...match,
                        ...(includeSource !== false && existsSync(storyPath)
                            ? { storySource: readFileSync(storyPath, "utf8") }
                            : {})
                    };
                }),
                searchComponents: Host.fn(([query, limit]) => {
                    if (typeof query !== "string" || !query.trim()) {
                        throw new Error("searchComponents(query, limit?) requires a non-empty string query");
                    }
                    const max = typeof limit === "number" && Number.isFinite(limit) ? Math.max(1, Math.min(30, Math.floor(limit))) : 10;
                    return searchComponents(rootDir, scan(), query, max);
                }),
                checkDocs: Host.fn(([opts]) => {
                    const rec = asRecord(opts);
                    return checkProjectDocs(rootDir, scan(), {
                        docsDir: typeof rec["docsDir"] === "string" ? rec["docsDir"] : undefined,
                        allowMissing: typeof rec["allowMissing"] === "boolean" ? rec["allowMissing"] : undefined
                    });
                }),
                checkDesignSystem: Host.fn(async ([opts]) => {
                    const rec = asRecord(opts);
                    const config = await loadBenchConfig(rootDir);
                    return runBenchCheck({
                        rootDir,
                        config,
                        manifest: scan(),
                        allowMissingDocs: typeof rec["allowMissingDocs"] === "boolean" ? rec["allowMissingDocs"] : undefined,
                        strictDuplicates: typeof rec["strictDuplicates"] === "boolean" ? rec["strictDuplicates"] : undefined
                    });
                }, { type: "async" }),
                getCompositionGraph: Host.fn(() => buildCompositionGraph(rootDir, scan())),
                findSimilarComponents: Host.fn(async ([opts]) => {
                    const rec = asRecord(opts);
                    const rawLayer = rec["layer"];
                    const layer = rawLayer === "Primitives" || rawLayer === "Components" || rawLayer === "Blocks"
                        ? rawLayer
                        : undefined;
                    return findSimilarComponents({
                        rootDir,
                        manifest: scan(),
                        layer,
                        minScore: typeof rec["minScore"] === "number" ? rec["minScore"] : undefined,
                        limit: typeof rec["limit"] === "number" ? rec["limit"] : undefined
                    });
                }, { type: "async" }),
                getCompositionPalette: Host.fn(([query]) => buildCompositionPalette({
                    rootDir,
                    manifest: scan(),
                    query: typeof query === "string" ? query : undefined
                })),
                inspectStory: Host.fn(async ([storyId, opts]) => {
                    if (typeof storyId !== "string" || !storyId.trim()) {
                        throw new Error("inspectStory(storyId, opts?) requires a storyId string");
                    }
                    const rec = asRecord(opts);
                    const viewerUrl = await getViewerUrl();
                    const result = await pool.renderStory({
                        viewerUrl,
                        storyId,
                        theme: rec["theme"] === "dark" ? "dark" : "light",
                        width: typeof rec["width"] === "number" ? rec["width"] : undefined,
                        height: typeof rec["height"] === "number" ? rec["height"] : undefined,
                        includeA11y: true,
                        includeAria: true
                    });
                    return summarizeStoryRender(result);
                }, { type: "async" }),
                verifyStory: Host.fn(async ([storyId, opts]) => {
                    if (typeof storyId !== "string" || !storyId.trim()) {
                        throw new Error("verifyStory(storyId, opts?) requires a storyId string");
                    }
                    const rec = asRecord(opts);
                    const viewerUrl = await getViewerUrl();
                    const width = typeof rec["width"] === "number" ? rec["width"] : undefined;
                    const height = typeof rec["height"] === "number" ? rec["height"] : undefined;
                    const light = await pool.renderStory({
                        viewerUrl,
                        storyId,
                        theme: "light",
                        width,
                        height,
                        includeA11y: true
                    });
                    const dark = await pool.renderStory({
                        viewerUrl,
                        storyId,
                        theme: "dark",
                        width,
                        height,
                        includeA11y: true
                    });
                    const passed = light.ok &&
                        dark.ok &&
                        blockingA11yViolations(light).length === 0 &&
                        blockingA11yViolations(dark).length === 0;
                    return {
                        storyId,
                        passed,
                        light: summarizeStoryRender(light),
                        dark: summarizeStoryRender(dark)
                    };
                }, { type: "async" }),
                renderComponentPage: Host.fn(async ([slug, opts]) => {
                    if (typeof slug !== "string" || !slug.trim()) {
                        throw new Error("renderComponentPage(slug, opts?) requires a component slug string");
                    }
                    const rec = asRecord(opts);
                    const viewerUrl = await getViewerUrl();
                    const res = await pool.renderComponentPage({
                        viewerUrl,
                        slug,
                        theme: rec["theme"] === "dark" ? "dark" : "light",
                        width: typeof rec["width"] === "number" ? rec["width"] : undefined,
                        height: typeof rec["height"] === "number" ? rec["height"] : undefined,
                        includeScreenshot: false
                    });
                    const { screenshotBase64: _ignored, ...summary } = res;
                    return summary;
                }, { type: "async" })
            }
        })
    });
}
export async function runBenchCodeModeScript(ctx, code, timeoutMs = 30_000) {
    const started = performance.now();
    const runtime = createBenchCodeModeRuntime(ctx);
    const controller = new AbortController();
    const clampedTimeout = Math.max(100, Math.min(120_000, Math.floor(timeoutMs)));
    const timer = setTimeout(() => {
        controller.abort(new Error(`Script timed out after ${clampedTimeout}ms`));
    }, clampedTimeout);
    try {
        const result = await runtime.execute(code, { signal: controller.signal });
        const logs = (result.logs ?? []).map((entry) => typeof entry === "string" ? entry : JSON.stringify(entry));
        if (result.ok) {
            return {
                ok: true,
                value: result.value,
                logs,
                durationMs: Math.round(performance.now() - started)
            };
        }
        return {
            ok: false,
            error: {
                kind: result.error.kind,
                message: result.error.message,
                ...(result.error.location
                    ? { location: { line: result.error.location.line, column: result.error.location.column } }
                    : {})
            },
            logs,
            durationMs: Math.round(performance.now() - started)
        };
    }
    catch (err) {
        return {
            ok: false,
            error: {
                kind: err instanceof Error && err.name === "AbortError" ? "timeout" : "runtime",
                message: err instanceof Error ? err.message : String(err)
            },
            logs: [],
            durationMs: Math.round(performance.now() - started)
        };
    }
    finally {
        clearTimeout(timer);
    }
}
//# sourceMappingURL=code-mode.js.map