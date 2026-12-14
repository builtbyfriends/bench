import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { build as viteBuild, createServer } from "vite";
import { z } from "zod";
import { loadBenchConfig } from "./config.js";
import { VIRTUAL_ENTRY_ID, componentViewer } from "./vite.js";
const addressSchema = z.object({
    port: z.number().int().positive()
});
const BENCH_PKG_ROOT = resolve(import.meta.dirname, "..");
async function buildInlineViteConfig(rootDir, options = {}) {
    const legacyConfig = resolve(rootDir, "bench/vite.config.ts");
    if (existsSync(legacyConfig)) {
        return {
            configFile: legacyConfig,
            logLevel: options.silent ? "silent" : "info",
            server: {
                host: options.host ?? "127.0.0.1",
                port: options.port ?? 0,
                strictPort: false
            }
        };
    }
    const benchConfig = await loadBenchConfig(rootDir);
    const existingViteConfig = resolve(rootDir, "vite.config.ts");
    const hasUserViteConfig = existsSync(existingViteConfig);
    return {
        configFile: hasUserViteConfig ? existingViteConfig : false,
        root: benchConfig.rootDir,
        logLevel: options.silent ? "silent" : "info",
        optimizeDeps: {
            include: ["react", "react-dom", "react-dom/client", "react/jsx-dev-runtime", "react/jsx-runtime"]
        },
        plugins: [
            ...(hasUserViteConfig ? [] : [react()]),
            componentViewer({
                rootDir: benchConfig.rootDir,
                title: benchConfig.title,
                packageName: benchConfig.packageName,
                stories: benchConfig.stories,
                defaultLayout: benchConfig.defaultLayout,
                tokensManifest: benchConfig.tokensManifest,
                setupFile: benchConfig.setupFile,
                compose: benchConfig.composed,
                virtualEntry: true
            })
        ],
        server: {
            host: options.host ?? "127.0.0.1",
            port: options.port ?? benchConfig.port,
            strictPort: false,
            fs: {
                allow: [benchConfig.rootDir, BENCH_PKG_ROOT, ...benchConfig.composed.map((item) => item.rootDir)]
            }
        }
    };
}
export async function startEphemeralViewerServer(rootDir) {
    const inlineConfig = await buildInlineViteConfig(rootDir, {
        port: 0,
        host: "127.0.0.1",
        silent: true
    });
    const server = await createServer(inlineConfig);
    await server.listen();
    const parsed = addressSchema.safeParse(server.httpServer?.address());
    if (!parsed.success) {
        await server.close();
        throw new Error("Failed to bind ephemeral Vite viewer server to a local port.");
    }
    return {
        url: `http://127.0.0.1:${parsed.data.port}`,
        close: async () => {
            await server.close();
        }
    };
}
export async function startBenchDevServer(rootDir, options = {}) {
    const inlineConfig = await buildInlineViteConfig(rootDir, {
        port: options.port,
        host: options.host ?? "localhost",
        silent: false
    });
    const server = await createServer(inlineConfig);
    await server.listen();
    server.printUrls();
    const parsed = addressSchema.safeParse(server.httpServer?.address());
    const port = parsed.success ? parsed.data.port : (options.port ?? 6062);
    return {
        url: `http://${options.host ?? "localhost"}:${port}`,
        close: async () => {
            await server.close();
        }
    };
}
export async function buildStaticBench(rootDir, outDir) {
    const benchConfig = await loadBenchConfig(rootDir);
    const resolvedOut = resolve(benchConfig.rootDir, outDir);
    const tempDir = mkdtempSync(join(tmpdir(), "bench-build-"));
    const htmlPath = join(tempDir, "index.html");
    const safeTitle = benchConfig.title.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    writeFileSync(htmlPath, [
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
        `    <script type="module" src="${VIRTUAL_ENTRY_ID}"></script>`,
        `  </body>`,
        `</html>`
    ].join("\n"), "utf8");
    try {
        await viteBuild({
            configFile: false,
            root: tempDir,
            logLevel: "silent",
            optimizeDeps: {
                include: ["react", "react-dom", "react-dom/client", "react/jsx-dev-runtime", "react/jsx-runtime"]
            },
            plugins: [
                react(),
                componentViewer({
                    rootDir: benchConfig.rootDir,
                    title: benchConfig.title,
                    packageName: benchConfig.packageName,
                    stories: benchConfig.stories,
                    defaultLayout: benchConfig.defaultLayout,
                    tokensManifest: benchConfig.tokensManifest,
                    setupFile: benchConfig.setupFile,
                    compose: benchConfig.composed,
                    virtualEntry: true
                })
            ],
            build: {
                outDir: resolvedOut,
                emptyOutDir: true
            }
        });
        return resolvedOut;
    }
    finally {
        rmSync(tempDir, { recursive: true, force: true });
    }
}
//# sourceMappingURL=ephemeral-server.js.map