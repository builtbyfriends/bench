var __rewriteRelativeImportExtension = (this && this.__rewriteRelativeImportExtension) || function (path, preserveJsx) {
    if (typeof path === "string" && /^\.\.?\//.test(path)) {
        return path.replace(/\.(tsx)$|((?:\.d)?)((?:\.[^./]+?)?)\.([cm]?)ts$/i, function (m, tsx, d, ext, cm) {
            return tsx ? preserveJsx ? ".jsx" : ".js" : d && (!ext || !cm) ? m : (d + ext + "." + cm.toLowerCase() + "js");
        });
    }
    return path;
};
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
const configSchema = z.object({
    title: z.string().optional(),
    packageName: z.string().optional(),
    stories: z.array(z.string()).optional(),
    defaultLayout: z.enum(["padded", "centered", "fullscreen"]).optional(),
    tokensManifest: z.string().optional(),
    setup: z.string().optional(),
    port: z.number().int().positive().optional(),
    auditPaths: z.array(z.string()).optional()
});
const CONFIG_CANDIDATES = [
    "bench.config.ts",
    "bench.config.mts",
    "bench.config.js",
    "bench.config.mjs",
    "bench.config.json"
];
const SETUP_CANDIDATES = [
    "bench.setup.tsx",
    "bench.setup.ts",
    "bench/setup.tsx",
    "bench/setup.ts",
    ".bench/setup.tsx",
    ".bench/setup.ts"
];
export function defineConfig(config) {
    return config;
}
function readPackageName(rootDir) {
    const pkgPath = resolve(rootDir, "package.json");
    if (!existsSync(pkgPath)) {
        return undefined;
    }
    try {
        const parsed = z
            .object({ name: z.string().optional() })
            .safeParse(JSON.parse(readFileSync(pkgPath, "utf8")));
        return parsed.success ? parsed.data.name : undefined;
    }
    catch {
        return undefined;
    }
}
export function findBenchConfigFile(rootDir) {
    for (const name of CONFIG_CANDIDATES) {
        const full = resolve(rootDir, name);
        if (existsSync(full)) {
            return full;
        }
    }
    return null;
}
export function findBenchSetupFile(rootDir, explicit) {
    if (explicit) {
        const full = resolve(rootDir, explicit);
        return existsSync(full) ? full : null;
    }
    for (const name of SETUP_CANDIDATES) {
        const full = resolve(rootDir, name);
        if (existsSync(full)) {
            return full;
        }
    }
    return null;
}
export async function loadBenchConfig(rootDir) {
    const absRoot = resolve(rootDir);
    const configFile = findBenchConfigFile(absRoot);
    let rawConfig = {};
    if (configFile) {
        const rawValue = configFile.endsWith(".json")
            ? JSON.parse(readFileSync(configFile, "utf8"))
            : await import(__rewriteRelativeImportExtension(/* @vite-ignore */ pathToFileURL(configFile).href)).then((mod) => mod.default ?? mod);
        const parsed = configSchema.safeParse(rawValue);
        if (!parsed.success) {
            throw new Error(`Invalid Bench config in ${configFile}: ${parsed.error.message}`);
        }
        rawConfig = parsed.data;
    }
    const pkgName = readPackageName(absRoot);
    const setupFile = findBenchSetupFile(absRoot, rawConfig.setup);
    return {
        rootDir: absRoot,
        configFile,
        setupFile,
        title: rawConfig.title ?? pkgName ?? "Bench",
        packageName: rawConfig.packageName ?? pkgName,
        stories: rawConfig.stories,
        defaultLayout: rawConfig.defaultLayout,
        tokensManifest: rawConfig.tokensManifest,
        port: rawConfig.port ?? 6062,
        auditPaths: rawConfig.auditPaths
    };
}
//# sourceMappingURL=config.js.map