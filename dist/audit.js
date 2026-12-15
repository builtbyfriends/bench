import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { bunScanGlobSync } from "./bun-native.js";
const IGNORED_DIRS = new Set(["node_modules", ".git", "dist", "build", "out", "coverage", ".vite"]);
const HEX_COLOR_RE = /(?<![\w-])#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/;
const PRIVATE_DATA_SLOT_RE = /<[a-z][a-z0-9-]*\b[^>]*\bdata-slot\s*=\s*["']([^"']+)["']/;
const INLINE_LAYOUT_STYLE_RE = /\bstyle\s*=\s*\{\{[^}]*\b(?:display|flexDirection|alignItems|justifyContent|gap|rowGap|columnGap|padding(?:Top|Bottom|Left|Right|Inline(?:Start|End)?|Block(?:Start|End)?)?|margin(?:Top|Bottom|Left|Right|Inline(?:Start|End)?|Block(?:Start|End)?)?|border(?:Radius|Top|Bottom|Left|Right)?|background(?:Color)?|gridTemplateColumns)\s*:/;
const RAW_TAG_MAP = [
    { tag: "button", re: /<button\b/, componentHints: ["Button"] },
    { tag: "dialog", re: /<dialog\b/, componentHints: ["Dialog", "AlertDialog"] },
    { tag: "select", re: /<select\b/, componentHints: ["Select"] },
    {
        tag: "input",
        re: /<input\b/,
        componentHints: ["TextField", "SearchField", "Input", "Checkbox", "Switch"]
    }
];
function collectFiles(targetPath, out) {
    if (!existsSync(targetPath)) {
        return;
    }
    const stat = statSync(targetPath);
    if (stat.isFile()) {
        const ext = extname(targetPath);
        if ((ext === ".tsx" || ext === ".ts" || ext === ".css") &&
            !targetPath.includes(".stories.") &&
            !targetPath.includes(".test.") &&
            !targetPath.includes(".spec.")) {
            out.push(targetPath);
        }
        return;
    }
    if (stat.isDirectory()) {
        const bunMatches = bunScanGlobSync("**/*.{tsx,ts,css}", targetPath);
        if (bunMatches) {
            for (const file of bunMatches) {
                const rel = relative(targetPath, file).replaceAll("\\", "/");
                if (rel.split("/").some((seg) => IGNORED_DIRS.has(seg)) ||
                    file.includes(".stories.") ||
                    file.includes(".test.") ||
                    file.includes(".spec.")) {
                    continue;
                }
                out.push(file);
            }
            return;
        }
    }
    for (const entry of readdirSync(targetPath, { withFileTypes: true })) {
        if (entry.isDirectory()) {
            if (!IGNORED_DIRS.has(entry.name)) {
                collectFiles(join(targetPath, entry.name), out);
            }
            continue;
        }
        collectFiles(join(targetPath, entry.name), out);
    }
}
function globToRegExp(pattern) {
    const normalized = pattern.replaceAll("\\", "/").replace(/^\.\//, "");
    let regex = "^";
    for (let i = 0; i < normalized.length; i += 1) {
        const ch = normalized[i];
        if (ch === "*") {
            if (normalized[i + 1] === "*") {
                const after = normalized[i + 2];
                if (after === "/") {
                    regex += "(?:.*/)?";
                    i += 2;
                }
                else {
                    regex += ".*";
                    i += 1;
                }
            }
            else {
                regex += "[^/]*";
            }
        }
        else if (ch === "?") {
            regex += "[^/]";
        }
        else if (ch && /[.+^${}()|[\]\\]/.test(ch)) {
            regex += `\\${ch}`;
        }
        else if (ch) {
            regex += ch;
        }
    }
    regex += "$";
    return new RegExp(regex);
}
function buildIgnoreMatcher(patterns) {
    if (!patterns || patterns.length === 0) {
        return () => false;
    }
    const bunGlobal = globalThis.Bun;
    const matchers = patterns.map((raw) => {
        const normalized = raw.replaceAll("\\", "/").replace(/^\.\//, "");
        if (bunGlobal?.Glob) {
            const glob = new bunGlobal.Glob(normalized);
            return (rel) => glob.match(rel) || rel === normalized || rel.startsWith(`${normalized.replace(/\/$/, "")}/`);
        }
        const re = globToRegExp(normalized);
        return (rel) => re.test(rel) || rel === normalized || rel.startsWith(`${normalized.replace(/\/$/, "")}/`);
    });
    return (relPath) => matchers.some((match) => match(relPath));
}
export function auditDesignSystemUsage(options) {
    const absRoot = resolve(options.rootDir);
    const scanRoots = options.paths && options.paths.length > 0
        ? options.paths.map((item) => resolve(absRoot, item))
        : [resolve(absRoot, "src")];
    const isIgnored = buildIgnoreMatcher(options.ignore);
    const files = [];
    for (const scanRoot of scanRoots) {
        collectFiles(scanRoot, files);
    }
    const activeFiles = files.filter((file) => !isIgnored(relative(absRoot, file).replaceAll("\\", "/")));
    const knownComponents = new Set(options.manifest.components.map((component) => component.name));
    const componentOwnersByFile = new Map();
    for (const component of options.manifest.components) {
        if (component.componentFile && !component.source) {
            const normalized = component.componentFile.replaceAll("\\", "/");
            const set = componentOwnersByFile.get(normalized) ?? new Set();
            set.add(component.name);
            componentOwnersByFile.set(normalized, set);
        }
    }
    const pkgLabel = options.packageName ? ` from "${options.packageName}"` : "";
    const issues = [];
    for (const file of activeFiles) {
        const relPath = relative(absRoot, file).replaceAll("\\", "/");
        const isTsx = file.endsWith(".tsx");
        const lines = readFileSync(file, "utf8").split(/\r?\n/);
        for (let index = 0; index < lines.length; index += 1) {
            const lineText = lines[index] ?? "";
            const trimmed = lineText.trim();
            if (trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("*")) {
                continue;
            }
            const hexMatch = HEX_COLOR_RE.exec(lineText);
            if (hexMatch && !lineText.includes("url(") && !lineText.includes("data:image")) {
                issues.push({
                    file: relPath,
                    line: index + 1,
                    rule: "hardcoded-hex-color",
                    snippet: trimmed.slice(0, 120),
                    suggestion: `Replace hardcoded color ${hexMatch[0]} with a design system CSS token.`
                });
            }
            if (isTsx) {
                const ownedHere = componentOwnersByFile.get(relPath);
                for (const entry of RAW_TAG_MAP) {
                    if (!entry.re.test(lineText)) {
                        continue;
                    }
                    const matches = entry.componentHints.filter((hint) => knownComponents.has(hint) && !ownedHere?.has(hint));
                    if (matches.length > 0 && !entry.componentHints.some((hint) => ownedHere?.has(hint))) {
                        issues.push({
                            file: relPath,
                            line: index + 1,
                            rule: "raw-native-control",
                            snippet: trimmed.slice(0, 120),
                            suggestion: `Use ${matches.join(" or ")}${pkgLabel} instead of raw <${entry.tag}>.`
                        });
                    }
                }
                const hasSiblingStory = existsSync(file.replace(/\.tsx$/, ".stories.tsx")) ||
                    existsSync(file.replace(/\.tsx$/, ".stories.ts"));
                if (!ownedHere && !hasSiblingStory) {
                    const slotMatch = PRIVATE_DATA_SLOT_RE.exec(lineText);
                    if (slotMatch) {
                        issues.push({
                            file: relPath,
                            line: index + 1,
                            rule: "private-data-slot",
                            snippet: trimmed.slice(0, 120),
                            suggestion: `Consumer code should not mint private data-slot="${slotMatch[1]}" on raw HTML; export a reusable Primitive, Component, or Block${pkgLabel} instead.`
                        });
                    }
                    if (INLINE_LAYOUT_STYLE_RE.test(lineText)) {
                        issues.push({
                            file: relPath,
                            line: index + 1,
                            rule: "inline-layout-style",
                            snippet: trimmed.slice(0, 120),
                            suggestion: `Avoid inline layout/surface style={{ ... }} in consumer code; compose a layout primitive or reusable Block${pkgLabel} instead.`
                        });
                    }
                }
            }
        }
    }
    if (options.api) {
        const requireProps = new Set(options.api.requireProps ?? []);
        const forbidProps = new Set(options.api.forbidProps ?? []);
        for (const component of options.manifest.components) {
            const targetFile = component.componentFile ?? component.storyFile;
            for (const prop of component.props) {
                if (requireProps.has(prop.name) && !prop.required) {
                    issues.push({
                        file: targetFile,
                        line: 1,
                        rule: "optional-required-prop",
                        snippet: `${component.name}.${prop.name}?: ${prop.type}`,
                        suggestion: `Make \`${prop.name}\` required on \`${component.name}\` (configured via bench.config.ts api.requireProps).`
                    });
                }
                if (forbidProps.has(prop.name)) {
                    issues.push({
                        file: targetFile,
                        line: 1,
                        rule: "forbidden-prop",
                        snippet: `${component.name}.${prop.name}${prop.required ? "" : "?"}: ${prop.type}`,
                        suggestion: `Remove \`${prop.name}\` from \`${component.name}\` (configured via bench.config.ts api.forbidProps).`
                    });
                }
            }
        }
    }
    return {
        rootDir: absRoot,
        filesScanned: activeFiles.length,
        issueCount: issues.length,
        issues
    };
}
export function renderAuditPlain(report) {
    if (report.issues.length === 0) {
        return `Audit clean (${report.filesScanned} files scanned, 0 issues).\n`;
    }
    const lines = report.issues.map((issue) => `${issue.file}:${issue.line} [${issue.rule}] ${issue.suggestion}`);
    lines.push("", `Found ${report.issueCount} issue(s) across ${report.filesScanned} file(s).`);
    return `${lines.join("\n")}\n`;
}
//# sourceMappingURL=audit.js.map