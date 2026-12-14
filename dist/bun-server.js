var __rewriteRelativeImportExtension = (this && this.__rewriteRelativeImportExtension) || function (path, preserveJsx) {
    if (typeof path === "string" && /^\.\.?\//.test(path)) {
        return path.replace(/\.(tsx)$|((?:\.d)?)((?:\.[^./]+?)?)\.([cm]?)ts$/i, function (m, tsx, d, ext, cm) {
            return tsx ? preserveJsx ? ".jsx" : ".js" : d && (!ext || !cm) ? m : (d + ext + "." + cm.toLowerCase() + "js");
        });
    }
    return path;
};
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, watch, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { compile as compileMdx } from "@mdx-js/mdx";
import { parseSync } from "oxc-parser";
import { renderComponentDoc, renderLlmsIndex } from "./agent-docs.js";
import { computeChangedReviewPayload } from "./changed.js";
import { loadBenchConfig } from "./config.js";
import { resolveDocForComponent } from "./doc-templates.js";
import { buildManifest, resolveStoryDiskPath, slugify } from "./manifest.js";
import { pageMdxOptions } from "./mdx-options.js";
function getBunRuntime() {
    const bun = globalThis.Bun;
    if (!bun) {
        throw new Error("Bench's native dev/verify server requires Bun (run via `bun` or `bunx --bun`).");
    }
    return bun;
}
const VIEWER_INDEX_PATH = (existsSync(resolve(import.meta.dirname, "viewer/index.js"))
    ? resolve(import.meta.dirname, "viewer/index.js")
    : resolve(import.meta.dirname, "viewer/index.ts")).replaceAll("\\", "/");
const MDX_CACHE_DIR = join(tmpdir(), "bench-mdx-cache");
const MDX_CACHE_VERSION = "v4";
function resolvePkg(specifier, rootDir) {
    try {
        return createRequire(join(rootDir, "package.json")).resolve(specifier).replaceAll("\\", "/");
    }
    catch {
        return createRequire(import.meta.url).resolve(specifier).replaceAll("\\", "/");
    }
}
/**
 * Compile an `.mdx` file to a cached `.mjs` module on disk keyed by rapidhash(source).
 * Avoids paying Shiki + @mdx-js/mdx startup across CLI runs and works natively in Bun HTML routes.
 */
export function rewriteMdxImports(code, absMdxPath, rootDir) {
    const mdxDir = dirname(absMdxPath);
    const localReq = createRequire(absMdxPath);
    const rootReq = createRequire(join(rootDir, "package.json"));
    const resolveSpec = (spec) => {
        if (spec === "react/jsx-runtime" || spec === "react/jsx-dev-runtime") {
            return resolvePkg("react/jsx-runtime", rootDir);
        }
        if (spec.startsWith("./") || spec.startsWith("../")) {
            return resolve(mdxDir, spec).replaceAll("\\", "/");
        }
        if (spec.startsWith("/") || spec.startsWith("http:") || spec.startsWith("https:") || spec.startsWith("data:")) {
            return spec;
        }
        try {
            return localReq.resolve(spec).replaceAll("\\", "/");
        }
        catch {
            try {
                return rootReq.resolve(spec).replaceAll("\\", "/");
            }
            catch {
                return spec;
            }
        }
    };
    // Use oxc-parser AST spans so only real import/export module specifiers are rewritten
    // (never English prose containing "from " or "import " inside JSX/string literals).
    const parsed = parseSync("mdx.mjs", code, { sourceType: "module" });
    const edits = [];
    for (const stmt of parsed.program.body) {
        if ((stmt.type === "ImportDeclaration" ||
            stmt.type === "ExportAllDeclaration" ||
            stmt.type === "ExportNamedDeclaration") &&
            stmt.source &&
            typeof stmt.source.value === "string") {
            const resolved = resolveSpec(stmt.source.value);
            if (resolved !== stmt.source.value) {
                edits.push({
                    start: stmt.source.start,
                    end: stmt.source.end,
                    replacement: JSON.stringify(resolved)
                });
            }
        }
    }
    if (edits.length === 0)
        return code;
    edits.sort((a, b) => b.start - a.start);
    let out = code;
    for (const edit of edits) {
        out = out.slice(0, edit.start) + edit.replacement + out.slice(edit.end);
    }
    return out;
}
async function compileMdxToCachedFile(absPath, rootDir) {
    const bun = getBunRuntime();
    const source = readFileSync(absPath, "utf8");
    const jsxRuntimePath = resolvePkg("react/jsx-runtime", rootDir);
    const hash = bun.hash
        .rapidhash(`${MDX_CACHE_VERSION}:${absPath}:${jsxRuntimePath}:${source}`)
        .toString(36);
    mkdirSync(MDX_CACHE_DIR, { recursive: true });
    const cachedFile = join(MDX_CACHE_DIR, `${hash}.mjs`);
    if (existsSync(cachedFile)) {
        return cachedFile.replaceAll("\\", "/");
    }
    const compiled = await compileMdx(source, { ...pageMdxOptions, development: false });
    const rewritten = rewriteMdxImports(String(compiled), absPath, rootDir);
    writeFileSync(cachedFile, rewritten, "utf8");
    return cachedFile.replaceAll("\\", "/");
}
async function generateRegistryCode(manifest, title, rootDir) {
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
    const docLoaderEntries = await Promise.all(manifest.components.map(async (component) => {
        if (component.title.startsWith("Examples/"))
            return null;
        const docFile = resolveDocForComponent(manifest.rootDir, component);
        if (!docFile)
            return null;
        const compiledPath = docFile.endsWith(".mdx")
            ? await compileMdxToCachedFile(docFile, rootDir)
            : docFile.replaceAll("\\", "/");
        return `  ${JSON.stringify(component.storyFile)}: () => import(${JSON.stringify(compiledPath)}),`;
    }));
    const docLoaders = docLoaderEntries.filter((line) => Boolean(line)).join("\n");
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
function generateSetupModuleCode(setupFiles) {
    const imports = setupFiles.map((file, index) => `import * as setup${index} from ${JSON.stringify(file.replaceAll("\\", "/"))};`);
    const decoratorsList = setupFiles.map((_, index) => `...(setup${index}.decorators ?? []),`).join(" ");
    const lastIndex = setupFiles.length - 1;
    return [
        ...imports,
        `export const decorators = [${decoratorsList}];`,
        `export const pages = ${lastIndex >= 0 ? `setup${lastIndex}.pages` : "undefined"};`
    ].join("\n");
}
function generateEntryCode(options) {
    const reactPath = resolvePkg("react", options.rootDir);
    const reactDomClientPath = resolvePkg("react-dom/client", options.rootDir);
    const setupLine = options.hasSetup && options.loadSetup
        ? `import * as benchSetup from "./setup.ts";`
        : options.hasSetup
            ? [
                `const pathname = window.location.pathname;`,
                `const needsSetup = pathname.startsWith("/story/") || pathname.startsWith("/component/") || pathname.startsWith("/page/");`,
                `const benchSetup = needsSetup ? await import("./setup.ts") : {};`
            ].join("\n")
            : `const benchSetup = {};`;
    return [
        `import { StrictMode, createElement } from ${JSON.stringify(reactPath)};`,
        `import { createRoot } from ${JSON.stringify(reactDomClientPath)};`,
        `import { ViewerApp } from ${JSON.stringify(VIEWER_INDEX_PATH)};`,
        `import { docLoaders, manifest, storyLoaders, viewerTitle } from "./registry.ts";`,
        setupLine,
        `const root = document.getElementById("root");`,
        `if (root) {`,
        `  createRoot(root).render(`,
        `    createElement(`,
        `      StrictMode,`,
        `      null,`,
        `      createElement(ViewerApp, {`,
        `        registry: { title: viewerTitle, manifest, storyLoaders, docLoaders },`,
        `        decorators: benchSetup.decorators,`,
        `        pages: benchSetup.pages,`,
        `        packageName: ${JSON.stringify(options.packageName)},`,
        `        defaultLayout: ${JSON.stringify(options.defaultLayout)}`,
        `      })`,
        `    )`,
        `  );`,
        `}`
    ].join("\n");
}
function renderHtmlShell(title, scriptSrc, cssFiles = []) {
    const safeTitle = title.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    const links = cssFiles.map((file) => `    <link rel="stylesheet" href="${file}" />`).join("\n");
    return [
        `<!doctype html>`,
        `<html lang="en">`,
        `  <head>`,
        `    <meta charset="utf-8" />`,
        `    <meta name="viewport" content="width=device-width, initial-scale=1" />`,
        `    <title>${safeTitle}</title>`,
        `    <link rel="icon" href="data:," />`,
        ...(links ? [links] : []),
        `  </head>`,
        `  <body>`,
        `    <div id="root"></div>`,
        `    <script type="module" src="${scriptSrc}"></script>`,
        `  </body>`,
        `</html>`
    ].join("\n");
}
function collectSetupFiles(config) {
    return [
        ...config.composed.map((item) => item.setupFile).filter((file) => Boolean(file)),
        ...(config.setupFile ? [config.setupFile] : [])
    ];
}
/**
 * In-memory Bun.build ephemeral server for ultra-fast `bench verify` / `bench render` / `bench inspect`.
 * Zero output files written to disk; chunks are served straight from a RAM Map.
 */
export async function startEphemeralViewerServer(rootDir) {
    const bun = getBunRuntime();
    const config = await loadBenchConfig(rootDir);
    const manifest = buildManifest({
        rootDir: config.rootDir,
        storyGlobs: config.stories,
        tokensManifest: config.tokensManifest,
        compose: config.composed
    });
    const setupFiles = collectSetupFiles(config);
    const hasSetup = setupFiles.length > 0;
    const srcDir = mkdtempSync(join(tmpdir(), "bench-ephemeral-"));
    try {
        const entryFile = join(srcDir, "entry.ts");
        const registryFile = join(srcDir, "registry.ts");
        const setupFile = join(srcDir, "setup.ts");
        writeFileSync(entryFile, generateEntryCode({
            rootDir: config.rootDir,
            loadSetup: false,
            hasSetup,
            packageName: config.packageName,
            defaultLayout: config.defaultLayout
        }), "utf8");
        writeFileSync(registryFile, await generateRegistryCode(manifest, config.title, config.rootDir), "utf8");
        if (hasSetup) {
            writeFileSync(setupFile, generateSetupModuleCode(setupFiles), "utf8");
        }
        const result = await bun.build({
            entrypoints: hasSetup ? [entryFile, setupFile] : [entryFile],
            splitting: true,
            format: "esm",
            target: "browser",
            sourcemap: "none",
            minify: false
        });
        if (!result.success) {
            const details = result.logs.map((log) => log.message ?? String(log)).join("\n");
            throw new Error(`Bench in-memory build failed:\n${details}`);
        }
        const memoryAssets = new Map();
        let entryJs = "entry.js";
        const shellCss = [];
        const stageCss = [];
        for (const artifact of result.outputs) {
            const rel = artifact.path.replace(/^\.?\//, "");
            const bytes = new Uint8Array(await artifact.arrayBuffer());
            memoryAssets.set(rel, { bytes, type: artifact.type });
            if (basename(rel) === "entry.js") {
                entryJs = rel;
            }
            if (rel.endsWith(".css")) {
                stageCss.push(`/_bench/${rel}`);
                if (basename(rel) === "entry.css") {
                    shellCss.push(`/_bench/${rel}`);
                }
            }
        }
        const server = bun.serve({
            hostname: "127.0.0.1",
            port: 0,
            fetch(req) {
                const pathname = new URL(req.url).pathname;
                if (pathname.startsWith("/_bench/")) {
                    const rel = pathname.slice("/_bench/".length);
                    const asset = memoryAssets.get(rel);
                    if (asset) {
                        return new Response(new Uint8Array(asset.bytes), {
                            headers: { "content-type": asset.type, "cache-control": "no-store" }
                        });
                    }
                    return new Response("Not found", { status: 404 });
                }
                if (pathname === "/manifest.json") {
                    return new Response(JSON.stringify(manifest, null, 2), {
                        headers: { "content-type": "application/json; charset=utf-8" }
                    });
                }
                const isStageRoute = pathname.startsWith("/story/") || pathname.startsWith("/component/") || pathname.startsWith("/page/");
                if (pathname === "/" || pathname === "/index.html" || isStageRoute) {
                    return new Response(renderHtmlShell(config.title, `/_bench/${entryJs}`, isStageRoute ? stageCss : shellCss), { headers: { "content-type": "text/html; charset=utf-8" } });
                }
                return new Response("Not found", { status: 404 });
            }
        });
        return {
            url: `http://127.0.0.1:${server.port}`,
            close: async () => {
                server.stop(true);
            }
        };
    }
    finally {
        rmSync(srcDir, { recursive: true, force: true });
    }
}
/**
 * Interactive `bench dev` server using Bun's native HTMLBundle routes + `development: { hmr: true }`
 * for true React Fast Refresh, instant CSS HMR, and strict shell CSS isolation.
 */
export async function startBenchDevServer(rootDir, options = {}) {
    const bun = getBunRuntime();
    const config = await loadBenchConfig(rootDir);
    const host = options.host ?? "localhost";
    const port = options.port ?? config.port;
    const setupFiles = collectSetupFiles(config);
    const hasSetup = setupFiles.length > 0;
    const devDir = mkdtempSync(join(tmpdir(), "bench-dev-"));
    let currentManifest = buildManifest({
        rootDir: config.rootDir,
        storyGlobs: config.stories,
        tokensManifest: config.tokensManifest,
        compose: config.composed
    });
    const registryFile = join(devDir, "registry.ts");
    const setupFile = join(devDir, "setup.ts");
    const shellEntry = join(devDir, "entry-shell.ts");
    const stageEntry = join(devDir, "entry-stage.ts");
    const shellHtml = join(devDir, "shell.html");
    const stageHtml = join(devDir, "stage.html");
    let cachedChanged = null;
    const getChanged = () => {
        if (!cachedChanged) {
            cachedChanged = computeChangedReviewPayload(config.rootDir, currentManifest);
        }
        return cachedChanged;
    };
    const syncRegistry = async () => {
        currentManifest = buildManifest({
            rootDir: config.rootDir,
            storyGlobs: config.stories,
            tokensManifest: config.tokensManifest,
            compose: config.composed
        });
        cachedChanged = null;
        writeFileSync(registryFile, await generateRegistryCode(currentManifest, config.title, config.rootDir), "utf8");
    };
    await syncRegistry();
    if (hasSetup) {
        writeFileSync(setupFile, generateSetupModuleCode(setupFiles), "utf8");
    }
    writeFileSync(shellEntry, generateEntryCode({
        rootDir: config.rootDir,
        loadSetup: false,
        hasSetup: false,
        packageName: config.packageName,
        defaultLayout: config.defaultLayout
    }), "utf8");
    writeFileSync(stageEntry, generateEntryCode({
        rootDir: config.rootDir,
        loadSetup: true,
        hasSetup,
        packageName: config.packageName,
        defaultLayout: config.defaultLayout
    }), "utf8");
    writeFileSync(shellHtml, renderHtmlShell(config.title, "./entry-shell.ts"), "utf8");
    writeFileSync(stageHtml, renderHtmlShell(config.title, "./entry-stage.ts"), "utf8");
    const [shellMod, stageMod] = (await Promise.all([
        import(__rewriteRelativeImportExtension(pathToFileURL(shellHtml).href)),
        import(__rewriteRelativeImportExtension(pathToFileURL(stageHtml).href))
    ]));
    const server = bun.serve({
        hostname: host,
        port,
        development: { hmr: true, console: true },
        routes: {
            "/": shellMod.default,
            "/index.html": shellMod.default,
            "/story/*": stageMod.default,
            "/component/*": stageMod.default,
            "/page/*": stageMod.default,
            "/manifest.json": () => new Response(JSON.stringify(currentManifest, null, 2), {
                headers: {
                    "content-type": "application/json; charset=utf-8",
                    "access-control-allow-origin": "*",
                    "cache-control": "no-store"
                }
            }),
            "/llms.txt": () => new Response(renderLlmsIndex(config.rootDir, currentManifest), {
                headers: {
                    "content-type": "text/plain; charset=utf-8",
                    "access-control-allow-origin": "*",
                    "cache-control": "no-store"
                }
            }),
            "/_bench/changed.json": () => new Response(JSON.stringify(getChanged(), null, 2), {
                headers: {
                    "content-type": "application/json; charset=utf-8",
                    "access-control-allow-origin": "*",
                    "cache-control": "no-store"
                }
            })
        },
        fetch(req) {
            const pathname = new URL(req.url).pathname;
            const docMdMatch = /^\/component\/([^/]+)\.md$/.exec(pathname);
            if (docMdMatch?.[1]) {
                const slug = decodeURIComponent(docMdMatch[1]);
                const component = currentManifest.components.find((item) => slugify(item.title) === slug);
                if (component) {
                    return new Response(renderComponentDoc(config.rootDir, component), {
                        headers: {
                            "content-type": "text/markdown; charset=utf-8",
                            "access-control-allow-origin": "*",
                            "cache-control": "no-store"
                        }
                    });
                }
                return new Response(`Component not found: ${slug}\n`, { status: 404 });
            }
            const staticCandidate = resolve(config.rootDir, pathname.replace(/^\/+/, ""));
            if (staticCandidate.startsWith(config.rootDir) &&
                existsSync(staticCandidate) &&
                statSync(staticCandidate).isFile()) {
                return new Response(bun.file(staticCandidate));
            }
            return new Response("Not found", { status: 404 });
        }
    });
    // Watch for story/MDX additions/edits so registry.ts updates and triggers Bun's native HMR.
    const watchers = [];
    let syncTimer = null;
    for (const dir of [config.rootDir, ...config.composed.map((c) => c.rootDir)]) {
        if (!existsSync(dir))
            continue;
        try {
            const watcher = watch(dir, { recursive: true }, (_event, filename) => {
                if (!filename)
                    return;
                const normalized = filename.replaceAll("\\", "/");
                if (normalized.includes("node_modules/") || normalized.includes(".git/"))
                    return;
                if (!/\.(?:stories\.[jt]sx?|mdx?)$/.test(normalized))
                    return;
                if (syncTimer)
                    clearTimeout(syncTimer);
                syncTimer = setTimeout(() => {
                    void syncRegistry().catch(() => { });
                }, 50);
            });
            watchers.push(watcher);
        }
        catch {
            // Recursive watch unsupported; HMR still works for already-discovered component/CSS modules.
        }
    }
    const url = `http://${host}:${server.port}`;
    console.log(`\n  Bench (Bun native Fast Refresh) ready at ${url}\n`);
    return {
        url,
        close: async () => {
            if (syncTimer)
                clearTimeout(syncTimer);
            for (const watcher of watchers)
                watcher.close();
            server.stop(true);
            rmSync(devDir, { recursive: true, force: true });
        }
    };
}
export async function buildStaticBench(rootDir, outDir) {
    const bun = getBunRuntime();
    const config = await loadBenchConfig(rootDir);
    const resolvedOut = resolve(config.rootDir, outDir);
    rmSync(resolvedOut, { recursive: true, force: true });
    mkdirSync(resolvedOut, { recursive: true });
    const manifest = buildManifest({
        rootDir: config.rootDir,
        storyGlobs: config.stories,
        tokensManifest: config.tokensManifest,
        compose: config.composed
    });
    const setupFiles = collectSetupFiles(config);
    const hasSetup = setupFiles.length > 0;
    const srcDir = mkdtempSync(join(tmpdir(), "bench-static-src-"));
    try {
        const entryFile = join(srcDir, "entry.ts");
        const registryFile = join(srcDir, "registry.ts");
        const setupFile = join(srcDir, "setup.ts");
        writeFileSync(entryFile, generateEntryCode({
            rootDir: config.rootDir,
            loadSetup: false,
            hasSetup,
            packageName: config.packageName,
            defaultLayout: config.defaultLayout
        }), "utf8");
        writeFileSync(registryFile, await generateRegistryCode(manifest, config.title, config.rootDir), "utf8");
        if (hasSetup) {
            writeFileSync(setupFile, generateSetupModuleCode(setupFiles), "utf8");
        }
        const benchAssetsDir = join(resolvedOut, "_bench");
        const result = await bun.build({
            entrypoints: hasSetup ? [entryFile, setupFile] : [entryFile],
            outdir: benchAssetsDir,
            splitting: true,
            format: "esm",
            target: "browser",
            sourcemap: "none",
            minify: true
        });
        if (!result.success) {
            const details = result.logs.map((log) => log.message ?? String(log)).join("\n");
            throw new Error(`Bench static build failed:\n${details}`);
        }
        const relOutputs = result.outputs.map((output) => output.path.slice(benchAssetsDir.length + 1).replaceAll("\\", "/"));
        const entryJs = relOutputs.find((f) => basename(f) === "entry.js") ?? "entry.js";
        const cssFiles = relOutputs.filter((f) => f.endsWith(".css")).map((f) => `/_bench/${f}`);
        writeFileSync(join(resolvedOut, "index.html"), renderHtmlShell(config.title, `/_bench/${entryJs}`, cssFiles), "utf8");
        writeFileSync(join(resolvedOut, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
        writeFileSync(join(resolvedOut, "llms.txt"), renderLlmsIndex(config.rootDir, manifest), "utf8");
        mkdirSync(join(resolvedOut, "component"), { recursive: true });
        for (const component of manifest.components) {
            const slug = slugify(component.title);
            writeFileSync(join(resolvedOut, "component", `${slug}.md`), renderComponentDoc(config.rootDir, component), "utf8");
        }
        writeFileSync(join(resolvedOut, "_headers"), "/manifest.json\n  Access-Control-Allow-Origin: *\n/llms.txt\n  Access-Control-Allow-Origin: *\n", "utf8");
        return resolvedOut;
    }
    finally {
        rmSync(srcDir, { recursive: true, force: true });
    }
}
//# sourceMappingURL=bun-server.js.map