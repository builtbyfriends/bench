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
function isStringArray(value) {
    return Array.isArray(value) && value.every((item) => typeof item === "string");
}
function parseBenchConfig(raw, configFile) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
        throw new Error(`Invalid Bench config in ${configFile}: expected an object`);
    }
    const obj = raw;
    const out = {};
    if (obj.title !== undefined) {
        if (typeof obj.title !== "string")
            throw new Error(`Invalid Bench config in ${configFile}: title must be a string`);
        out.title = obj.title;
    }
    if (obj.packageName !== undefined) {
        if (typeof obj.packageName !== "string")
            throw new Error(`Invalid Bench config in ${configFile}: packageName must be a string`);
        out.packageName = obj.packageName;
    }
    if (obj.stories !== undefined) {
        if (!isStringArray(obj.stories))
            throw new Error(`Invalid Bench config in ${configFile}: stories must be string[]`);
        out.stories = obj.stories;
    }
    if (obj.defaultLayout !== undefined) {
        if (obj.defaultLayout !== "padded" && obj.defaultLayout !== "centered" && obj.defaultLayout !== "fullscreen") {
            throw new Error(`Invalid Bench config in ${configFile}: defaultLayout must be padded | centered | fullscreen`);
        }
        out.defaultLayout = obj.defaultLayout;
    }
    if (obj.tokensManifest !== undefined) {
        if (typeof obj.tokensManifest !== "string")
            throw new Error(`Invalid Bench config in ${configFile}: tokensManifest must be a string`);
        out.tokensManifest = obj.tokensManifest;
    }
    if (obj.setup !== undefined) {
        if (typeof obj.setup !== "string")
            throw new Error(`Invalid Bench config in ${configFile}: setup must be a string`);
        out.setup = obj.setup;
    }
    if (obj.port !== undefined) {
        if (typeof obj.port !== "number" || !Number.isInteger(obj.port) || obj.port <= 0) {
            throw new Error(`Invalid Bench config in ${configFile}: port must be a positive integer`);
        }
        out.port = obj.port;
    }
    if (obj.auditPaths !== undefined) {
        if (!isStringArray(obj.auditPaths))
            throw new Error(`Invalid Bench config in ${configFile}: auditPaths must be string[]`);
        out.auditPaths = obj.auditPaths;
    }
    if (obj.api !== undefined) {
        if (typeof obj.api !== "object" || obj.api === null || Array.isArray(obj.api)) {
            throw new Error(`Invalid Bench config in ${configFile}: api must be an object`);
        }
        const rawApi = obj.api;
        const api = {};
        if (rawApi.requireProps !== undefined) {
            if (!isStringArray(rawApi.requireProps)) {
                throw new Error(`Invalid Bench config in ${configFile}: api.requireProps must be string[]`);
            }
            api.requireProps = rawApi.requireProps;
        }
        if (rawApi.forbidProps !== undefined) {
            if (!isStringArray(rawApi.forbidProps)) {
                throw new Error(`Invalid Bench config in ${configFile}: api.forbidProps must be string[]`);
            }
            api.forbidProps = rawApi.forbidProps;
        }
        out.api = api;
    }
    return out;
}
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
        const parsed = JSON.parse(readFileSync(pkgPath, "utf8"));
        if (typeof parsed === "object" && parsed !== null && "name" in parsed && typeof parsed.name === "string") {
            return parsed.name;
        }
        return undefined;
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
        rawConfig = parseBenchConfig(rawValue, configFile);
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
        auditPaths: rawConfig.auditPaths,
        api: rawConfig.api
    };
}
//# sourceMappingURL=config.js.map