import { existsSync } from "node:fs";
import { resolve } from "node:path";
import mdx from "@mdx-js/rollup";
import { renderComponentDoc, renderLlmsIndex } from "./agent-docs.js";
import { resolveDocForComponent } from "./doc-templates.js";
import { buildManifest, resolveStoryDiskPath, slugify } from "./manifest.js";
import { pageMdxOptions } from "./mdx-options.js";
export const VIRTUAL_REGISTRY_ID = "virtual:bench/registry";
const RESOLVED_REGISTRY_ID = `\0${VIRTUAL_REGISTRY_ID}`;
export const VIRTUAL_ENTRY_ID = "virtual:bench/entry";
const RESOLVED_ENTRY_ID = `\0${VIRTUAL_ENTRY_ID}`;
const VIEWER_INDEX_PATH = (existsSync(resolve(import.meta.dirname, "viewer/index.js"))
    ? resolve(import.meta.dirname, "viewer/index.js")
    : resolve(import.meta.dirname, "viewer/index.ts")).replaceAll("\\", "/");
function generateRegistryModule(manifest, title) {
    const storyFileSources = new Map();
    for (const story of manifest.stories) {
        if (!storyFileSources.has(story.filePath)) {
            storyFileSources.set(story.filePath, story.source);
        }
    }
    const loaders = [...storyFileSources.entries()]
        .map(([filePath, source]) => {
        const absPath = resolveStoryDiskPath(manifest.rootDir, filePath, source).replaceAll("\\", "/");
        return `  ${JSON.stringify(filePath)}: () => import(${JSON.stringify(absPath)}),`;
    })
        .join("\n");
    const docLoaders = manifest.components
        .flatMap((component) => {
        const docFile = resolveDocForComponent(manifest.rootDir, component);
        return docFile
            ? [
                `  ${JSON.stringify(component.storyFile)}: () => import(${JSON.stringify(docFile.replaceAll("\\", "/"))}),`
            ]
            : [];
    })
        .join("\n");
    return [
        `export const viewerTitle = ${JSON.stringify(title)};`,
        `export const manifest = ${JSON.stringify(manifest)};`,
        `export const storyLoaders = {`,
        loaders,
        `};`,
        `export const docLoaders = {`,
        docLoaders,
        `};`
    ].join("\n");
}
function generateVirtualEntryModule(options) {
    const composedSetupImports = (options.composedSetupFiles ?? []).map((file, index) => `  const composedSetup${index} = await import(${JSON.stringify(file.replaceAll("\\", "/"))});`);
    const composedDecorators = (options.composedSetupFiles ?? []).map((_, index) => `...(composedSetup${index}.decorators ?? []),`);
    const needsSetupLoader = Boolean(options.setupFile) || composedSetupImports.length > 0;
    const setupLoader = needsSetupLoader
        ? [
            `const pathname = window.location.pathname;`,
            `const needsSetup = pathname.startsWith("/story/") || pathname.startsWith("/component/") || pathname.startsWith("/page/");`,
            `let benchSetup = {};`,
            `let composedDecorators = [];`,
            `if (needsSetup) {`,
            ...(options.setupFile
                ? [`  benchSetup = await import(${JSON.stringify(options.setupFile.replaceAll("\\", "/"))});`]
                : []),
            ...composedSetupImports,
            ...(composedDecorators.length > 0
                ? [`  composedDecorators = [${composedDecorators.join(" ")}];`]
                : []),
            `}`
        ].join("\n")
        : `const benchSetup = {};\nconst composedDecorators = [];`;
    return [
        `import { StrictMode, createElement } from "react";`,
        `import { createRoot } from "react-dom/client";`,
        `import { ViewerApp } from ${JSON.stringify(VIEWER_INDEX_PATH)};`,
        `import { docLoaders, manifest, storyLoaders, viewerTitle } from ${JSON.stringify(VIRTUAL_REGISTRY_ID)};`,
        setupLoader,
        `const root = document.getElementById("root");`,
        `if (root) {`,
        `  createRoot(root).render(`,
        `    createElement(`,
        `      StrictMode,`,
        `      null,`,
        `      createElement(ViewerApp, {`,
        `        registry: { title: viewerTitle, manifest, storyLoaders, docLoaders },`,
        `        decorators: [...composedDecorators, ...(benchSetup.decorators ?? [])],`,
        `        pages: benchSetup.pages,`,
        `        packageName: ${JSON.stringify(options.packageName)},`,
        `        defaultLayout: ${JSON.stringify(options.defaultLayout)}`,
        `      })`,
        `    )`,
        `  );`,
        `}`
    ].join("\n");
}
function renderVirtualHtml(title) {
    const safeTitle = title.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    return [
        `<!doctype html>`,
        `<html lang="en">`,
        `  <head>`,
        `    <meta charset="utf-8" />`,
        `    <meta name="viewport" content="width=device-width, initial-scale=1" />`,
        `    <title>${safeTitle}</title>`,
        `    <link rel="icon" href="data:," />`,
        `  </head>`,
        `  <body>`,
        `    <div id="root"></div>`,
        `    <script type="module" src="/@id/${VIRTUAL_ENTRY_ID}"></script>`,
        `  </body>`,
        `</html>`
    ].join("\n");
}
export function componentViewer(options = {}) {
    let rootDir = options.rootDir ? resolve(options.rootDir) : process.cwd();
    const title = options.title ?? "Component Viewer";
    let cachedManifest = null;
    const getManifest = () => {
        cachedManifest ??= buildManifest({
            rootDir,
            storyGlobs: options.stories,
            tokensManifest: options.tokensManifest,
            compose: options.compose
        });
        return cachedManifest;
    };
    const invalidate = (server) => {
        cachedManifest = null;
        const mod = server.moduleGraph.getModuleById(RESOLVED_REGISTRY_ID);
        if (mod) {
            server.moduleGraph.invalidateModule(mod);
        }
    };
    const bench = {
        name: "bench",
        configResolved(config) {
            if (!options.rootDir) {
                rootDir = config.root;
            }
            cachedManifest = null;
        },
        resolveId(id) {
            if (id === VIRTUAL_REGISTRY_ID) {
                return RESOLVED_REGISTRY_ID;
            }
            if (id === VIRTUAL_ENTRY_ID || id === `/@id/${VIRTUAL_ENTRY_ID}`) {
                return RESOLVED_ENTRY_ID;
            }
            return null;
        },
        load(id) {
            if (id === RESOLVED_REGISTRY_ID) {
                return generateRegistryModule(getManifest(), title);
            }
            if (id === RESOLVED_ENTRY_ID) {
                const composedSetupFiles = (options.compose ?? [])
                    .map((item) => item.setupFile)
                    .filter((file) => Boolean(file));
                return generateVirtualEntryModule({
                    setupFile: options.setupFile,
                    composedSetupFiles,
                    packageName: options.packageName,
                    defaultLayout: options.defaultLayout
                });
            }
            return null;
        },
        configureServer(server) {
            server.watcher.on("add", (file) => {
                if (/\.(?:stories\.[jt]sx?|mdx?)$/.test(file)) {
                    invalidate(server);
                }
            });
            server.watcher.on("unlink", (file) => {
                if (/\.(?:stories\.[jt]sx?|mdx?)$/.test(file)) {
                    invalidate(server);
                }
            });
            server.watcher.on("change", (file) => {
                if (/\.(?:stories\.[jt]sx?|mdx?)$/.test(file)) {
                    invalidate(server);
                }
            });
            server.middlewares.use((req, res, next) => {
                const urlPath = (req.url ?? "").split("?")[0] ?? "";
                if (urlPath === "/manifest.json") {
                    res.setHeader("content-type", "application/json; charset=utf-8");
                    res.setHeader("access-control-allow-origin", "*");
                    res.end(JSON.stringify(getManifest(), null, 2));
                    return;
                }
                if (urlPath === "/llms.txt") {
                    res.setHeader("content-type", "text/plain; charset=utf-8");
                    res.setHeader("access-control-allow-origin", "*");
                    res.end(renderLlmsIndex(rootDir, getManifest()));
                    return;
                }
                const docMatch = /^\/component\/([^/]+)\.md$/.exec(urlPath);
                if (docMatch?.[1]) {
                    const slug = decodeURIComponent(docMatch[1]);
                    const manifest = getManifest();
                    const component = manifest.components.find((item) => slugify(item.title) === slug);
                    if (component) {
                        res.setHeader("content-type", "text/markdown; charset=utf-8");
                        res.setHeader("access-control-allow-origin", "*");
                        res.end(renderComponentDoc(rootDir, component));
                        return;
                    }
                    res.statusCode = 404;
                    res.end(`Component not found: ${slug}\n`);
                    return;
                }
                next();
            });
            if (options.virtualEntry) {
                return () => {
                    server.middlewares.use((req, res, next) => {
                        const accept = req.headers.accept ?? "";
                        const urlPath = (req.url ?? "").split("?")[0] ?? "";
                        if (req.method === "GET" &&
                            (urlPath === "/" ||
                                urlPath === "/index.html" ||
                                urlPath.startsWith("/component/") ||
                                urlPath.startsWith("/page/") ||
                                urlPath.startsWith("/story/")) &&
                            (accept.includes("text/html") || accept === "*/*" || accept === "")) {
                            void server
                                .transformIndexHtml(req.url ?? "/", renderVirtualHtml(title))
                                .then((html) => {
                                res.setHeader("content-type", "text/html; charset=utf-8");
                                res.end(html);
                            })
                                .catch(next);
                            return;
                        }
                        next();
                    });
                };
            }
            return undefined;
        },
        generateBundle() {
            const manifest = getManifest();
            this.emitFile({
                type: "asset",
                fileName: "manifest.json",
                source: JSON.stringify(manifest, null, 2)
            });
            this.emitFile({
                type: "asset",
                fileName: "llms.txt",
                source: renderLlmsIndex(rootDir, manifest)
            });
            for (const component of manifest.components) {
                const slug = slugify(component.title);
                this.emitFile({
                    type: "asset",
                    fileName: `component/${slug}.md`,
                    source: renderComponentDoc(rootDir, component)
                });
            }
            this.emitFile({
                type: "asset",
                fileName: "_headers",
                source: "/manifest.json\n  Access-Control-Allow-Origin: *\n/llms.txt\n  Access-Control-Allow-Origin: *\n"
            });
        }
    };
    return [
        {
            enforce: "pre",
            ...mdx(pageMdxOptions)
        },
        bench
    ];
}
//# sourceMappingURL=vite.js.map