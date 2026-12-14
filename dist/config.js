var __rewriteRelativeImportExtension = (this && this.__rewriteRelativeImportExtension) || function (path, preserveJsx) {
    if (typeof path === "string" && /^\.\.?\//.test(path)) {
        return path.replace(/\.(tsx)$|((?:\.d)?)((?:\.[^./]+?)?)\.([cm]?)ts$/i, function (m, tsx, d, ext, cm) {
            return tsx ? preserveJsx ? ".jsx" : ".js" : d && (!ext || !cm) ? m : (d + ext + "." + cm.toLowerCase() + "js");
        });
    }
    return path;
};
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { BENCH_LAYERS } from "./doc-sections.js";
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
    if (obj.auditIgnore !== undefined) {
        if (!isStringArray(obj.auditIgnore))
            throw new Error(`Invalid Bench config in ${configFile}: auditIgnore must be string[]`);
        out.auditIgnore = obj.auditIgnore;
    }
    if (obj.graph !== undefined) {
        if (typeof obj.graph !== "object" || obj.graph === null || Array.isArray(obj.graph)) {
            throw new Error(`Invalid Bench config in ${configFile}: graph must be an object`);
        }
        const g = obj.graph;
        const validLayers = new Set(BENCH_LAYERS);
        const parseLayerMap = (rawMap, field) => {
            if (typeof rawMap !== "object" || rawMap === null || Array.isArray(rawMap)) {
                throw new Error(`Invalid Bench config in ${configFile}: graph.${field} must be an object`);
            }
            const res = {};
            for (const [k, v] of Object.entries(rawMap)) {
                if (!validLayers.has(k)) {
                    throw new Error(`Invalid Bench config in ${configFile}: graph.${field} key "${k}" must be one of ${BENCH_LAYERS.join(", ")}`);
                }
                if (typeof v !== "number" || !Number.isInteger(v) || v < 0) {
                    throw new Error(`Invalid Bench config in ${configFile}: graph.${field}.${k} must be a non-negative integer`);
                }
                res[k] = v;
            }
            return res;
        };
        const graphRules = {};
        if (g.maxProps !== undefined)
            graphRules.maxProps = parseLayerMap(g.maxProps, "maxProps");
        if (g.maxConditionalBranches !== undefined) {
            graphRules.maxConditionalBranches = parseLayerMap(g.maxConditionalBranches, "maxConditionalBranches");
        }
        if (g.ignoreSmells !== undefined) {
            if (!isStringArray(g.ignoreSmells)) {
                throw new Error(`Invalid Bench config in ${configFile}: graph.ignoreSmells must be string[]`);
            }
            graphRules.ignoreSmells = g.ignoreSmells;
        }
        out.graph = graphRules;
    }
    if (obj.requireDocs !== undefined) {
        if (typeof obj.requireDocs === "boolean") {
            out.requireDocs = obj.requireDocs;
        }
        else if (isStringArray(obj.requireDocs)) {
            const valid = new Set(BENCH_LAYERS);
            for (const layer of obj.requireDocs) {
                if (!valid.has(layer)) {
                    throw new Error(`Invalid Bench config in ${configFile}: requireDocs layer "${layer}" must be one of ${BENCH_LAYERS.join(", ")}`);
                }
            }
            out.requireDocs = obj.requireDocs;
        }
        else {
            throw new Error(`Invalid Bench config in ${configFile}: requireDocs must be boolean or BenchLayer[]`);
        }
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
    if (obj.compose !== undefined) {
        if (!Array.isArray(obj.compose)) {
            throw new Error(`Invalid Bench config in ${configFile}: compose must be an array`);
        }
        const entries = [];
        for (const item of obj.compose) {
            if (typeof item === "string") {
                entries.push(item);
                continue;
            }
            if (typeof item !== "object" || item === null || Array.isArray(item)) {
                throw new Error(`Invalid Bench config in ${configFile}: compose entries must be string or { package, label?, stories? }`);
            }
            const rec = item;
            if (typeof rec.package !== "string" || rec.package.trim().length === 0) {
                throw new Error(`Invalid Bench config in ${configFile}: compose entry requires a non-empty package string`);
            }
            if (rec.label !== undefined && typeof rec.label !== "string") {
                throw new Error(`Invalid Bench config in ${configFile}: compose.label must be a string`);
            }
            if (rec.stories !== undefined && !isStringArray(rec.stories)) {
                throw new Error(`Invalid Bench config in ${configFile}: compose.stories must be string[]`);
            }
            entries.push({
                package: rec.package,
                label: rec.label,
                stories: rec.stories
            });
        }
        out.compose = entries;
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
function resolveComposedPackageDir(absRoot, spec) {
    if (spec.startsWith(".") || spec.startsWith("/")) {
        const candidate = resolve(absRoot, spec);
        return existsSync(candidate) ? candidate : null;
    }
    try {
        const req = createRequire(join(absRoot, "package.json"));
        const pkgJson = req.resolve(`${spec}/package.json`);
        return dirname(pkgJson);
    }
    catch {
        return null;
    }
}
async function resolveComposedSources(absRoot, entries) {
    if (!entries || entries.length === 0) {
        return [];
    }
    const out = [];
    for (const entry of entries) {
        const spec = typeof entry === "string" ? entry : entry.package;
        const dir = resolveComposedPackageDir(absRoot, spec);
        if (!dir) {
            throw new Error(`Could not resolve composed Bench package "${spec}" from ${absRoot}.`);
        }
        const nested = await loadBenchConfig(dir, true);
        const pkgName = nested.packageName ?? readPackageName(dir) ?? (spec.startsWith(".") ? basename(dir) : spec);
        const label = (typeof entry === "object" && entry.label) || pkgName;
        out.push({
            package: pkgName,
            label,
            rootDir: dir,
            stories: (typeof entry === "object" && entry.stories) || nested.stories,
            setupFile: nested.setupFile
        });
    }
    return out;
}
export async function loadBenchConfig(rootDir, skipCompose = false) {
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
    const composed = skipCompose ? [] : await resolveComposedSources(absRoot, rawConfig.compose);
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
        auditIgnore: rawConfig.auditIgnore,
        api: rawConfig.api,
        graph: rawConfig.graph,
        composed,
        requireDocs: rawConfig.requireDocs
    };
}
//# sourceMappingURL=config.js.map