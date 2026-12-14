import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const ROOT_HELP = [
    "bench — agent-first CLI for CSF 4 components (no dev server required).",
    "",
    "For coding agents:",
    "  Commands inspect your project directly and print JSON ({ ok: true, data } / { ok: false, error }).",
    "  Pass --plain when a human reads the output. Run `bench <command> --help` for examples.",
    "",
    "Commands:",
    "  init        Scaffold a canonical 5-layer Bench design system starter with strict Rails config",
    "  check       Run the full Bench Rails gate (check-docs + audit + graph + duplicate block scan + optional --verify)",
    "  dev         Start the zero-config Bench component viewer dev server",
    "  build       Build the static Bench viewer + manifest.json + llms.txt + component Markdown",
    "  list        List all components, story IDs, prop counts, and file paths (--md / --mdx)",
    "  search      Search components by keyword across names, categories, parts, props, and descriptions",
    "  show        Show extracted TypeScript props, stories, and CSF 4 source (--md / --mdx)",
    "  docs        Generate llms.txt index + per-component Markdown or MDX docs on disk",
    "  new         Scaffold a required component doc template (.mdx or .md) and optional CSF 4 story",
    "  check-docs  Validate required component docs (sections, placeholders, AI slop, story IDs)",
    "  audit       Scan app code for hardcoded hex colors and raw controls that bypass the design system",
    "  graph       Inspect the resolved component dependency graph, layer inversions, smells, and repeated JSX motifs",
    "  similar     Find near-duplicate blocks/components via WL-JSX, prop-shape, token, and optional --runtime ARIA/visual similarity",
    "  palette     Print the ranked Primitives/Components building-block palette for composing new UI",
    "  analyze     Run composition & block-alignment analysis (--align, --compose <spec>, --offline, --runtime)",
    "  eval        Run repeatable component discoverability evals via Vercel AI Gateway (deepseek)",
    "  manifest    Print or write the full component manifest JSON",
    "  render      Render a story in headless Chromium and save PNG/WebP/JPEG screenshot(s)",
    "  inspect     Run axe-core accessibility audit + ARIA snapshot on a story",
    "  verify      Verify a story (or --all / --changed) in light/dark mode (+ --responsive overflow check)",
    "  snapshot    Print current stories as batch JSONL lines to stdout",
    "  batch       Run multiple story checks from JSONL in one session until failed is 0",
    "  diff        Show added/removed components, stories, and prop changes vs git base",
    "  changed     List stories transitively affected by uncommitted/git changes (import graph)",
    "  pixel-diff  Diff before/after PNG directories with pixelmatch and generate report.html",
    "  agent-init  Write a Bench CLI block into AGENTS.md",
    "  mcp         Start the stdio MCP server",
    "",
    "Global flags:",
    "  --root <dir>      Project root directory (default: cwd)",
    "  --tokens <path>   Optional tokens manifest JSON path",
    "  --plain           Human-readable output instead of JSON",
    "  --md              Agent-optimized Markdown output (list, show)",
    "  --mdx             Agent-optimized MDX output with frontmatter & <Story /> embeds (list, show, docs)",
    "  -h, --help        Show help",
    "",
    "Config (bench.config.ts / bench.config.json):",
    '  compose: ["seven-years"]               Pull upstream package stories/docs into Bench (config key, not a CLI subcommand)',
    '  requireDocs: ["Primitives", "Components"]  Limit required .mdx docs to specific layers (or false for app view packages)'
].join("\n");
const COMMAND_HELP = {
    init: [
        "Usage: bench init [--title <name>] [--package <pkg>] [--force] [--plain] [--root <dir>]",
        "",
        "Scaffolds an opinionated 5-layer Bench design system starter (bench.config.ts with strict API rules, Tokens, Primitives/Spinner, Components/Button, Blocks/ActionBar, Examples/SettingsFooter) that passes `bench check` out of the box.",
        "",
        "Examples:",
        '  bench init --title "Acme UI" --package "@acme/ui" --plain'
    ].join("\n"),
    check: [
        "Usage: bench check [--allow-missing] [--strict-duplicates] [--verify | --verify-all] [--plain] [--root <dir>]",
        "",
        "Runs Bench's unified Rails gate in one command: check-docs (5-layer taxonomy, MDX docs, meta.args), audit (tokens, raw controls, required/forbidden props), graph (layer inversions, cycles, composition smells), and duplicate block detection. Pass --verify (or --verify-all) to also run responsive Chromium verification.",
        "",
        "Examples:",
        "  bench check --plain",
        "  bench check --strict-duplicates --verify --plain"
    ].join("\n"),
    dev: [
        "Usage: bench dev [--port <n>] [--host <host>] [--root <dir>]",
        "",
        "Starts the Bench component viewer using bench.config.ts / bench.setup.tsx if present, or zero-config discovery.",
        "",
        "Examples:",
        "  bench dev",
        "  bench dev --port 6062"
    ].join("\n"),
    build: [
        "Usage: bench build [--out <dir>] [--root <dir>]",
        "",
        "Builds the static Bench viewer along with manifest.json, llms.txt, and /component/<slug>.md.",
        "",
        "Examples:",
        "  bench build",
        "  bench build --out dist/bench"
    ].join("\n"),
    audit: [
        "Usage: bench audit [--path <dir>] [--package <name>] [--plain] [--root <dir>]",
        "",
        "Scans app source files for hardcoded hex colors and raw native controls that bypass design system components.",
        "",
        "Examples:",
        "  bench audit --path src",
        "  bench audit --path apps/web/src --package seven-years --plain"
    ].join("\n"),
    graph: [
        "Usage: bench graph [--plain] [--root <dir>]",
        "",
        "Builds the resolved component dependency graph: uses/usedBy edges, fan-in/fan-out, layer inversions, circular dependencies, orphan primitives, composition smells, and repeated JSX motifs.",
        "",
        "Examples:",
        "  bench graph",
        "  bench graph --plain"
    ].join("\n"),
    similar: [
        "Usage: bench similar [--layer Primitives|Components|Blocks] [--min-score 0.45] [--limit 20] [--runtime] [--url <viewer-url>] [--plain] [--root <dir>]",
        "",
        "Detects near-duplicate components and blocks using Weisfeiler-Lehman JSX similarity, prop-shape similarity, token/slot overlap, and optional --runtime ARIA + visual dHash comparison.",
        "",
        "Examples:",
        "  bench similar --plain",
        "  bench similar --layer Blocks --runtime"
    ].join("\n"),
    palette: [
        "Usage: bench palette [query] [--plain] [--root <dir>]",
        "",
        "Returns the ranked Primitives, Components, and precedent Blocks available for composing new UI, including exact import specifiers, required props, slots, and usage frequency.",
        "",
        "Examples:",
        "  bench palette --plain",
        '  bench palette "settings form action bar"'
    ].join("\n"),
    analyze: [
        "Usage: bench analyze [--align | --compose <spec>] [--offline] [--runtime] [--model <id>] [--plain|--md] [--root <dir>]",
        "",
        "Runs deterministic graph/similarity/palette analysis and (when AI_GATEWAY_API_KEY is set and --offline is omitted) synthesizes optimal compositions and block-alignment proposals validated against the AST manifest.",
        "",
        "Examples:",
        "  bench analyze --align --offline --md",
        '  bench analyze --compose "Destructive project delete banner" --md'
    ].join("\n"),
    list: [
        "Usage: bench list [--filter <query>] [--tokens] [--plain|--md|--mdx] [--root <dir>]",
        "",
        "Examples:",
        "  bench list",
        "  bench list --md",
        "  bench list --mdx",
        "  bench list --filter button",
        "  bench list --plain"
    ].join("\n"),
    search: [
        "Usage: bench search <query> [--limit 10] [--md|--plain] [--root <dir>]",
        "",
        "Examples:",
        '  bench search "confirm dialog" --md',
        '  bench search "toast notification"'
    ].join("\n"),
    show: [
        "Usage: bench show <name|title|storyId> [--no-source] [--plain|--md|--mdx] [--root <dir>]",
        "",
        "Examples:",
        "  bench show Button",
        "  bench show Button --md",
        "  bench show Button --mdx",
        "  bench show components-actions-button--default",
        "  bench show Button --plain"
    ].join("\n"),
    docs: [
        "Usage: bench docs [--format md|mdx] [--mdx] [--out docs] [--root <dir>]",
        "",
        "Generates an agent-ready llms.txt index, README.md, and per-component Markdown or MDX pages (imports, ASCII composition tree, TS props, data attributes, CSS variables, and CSF 4 stories).",
        "",
        "Examples:",
        "  bench docs",
        "  bench docs --format mdx --out docs"
    ].join("\n"),
    new: [
        "Usage: bench new <ComponentName> [--title <title>] [--dir src/components] [--format mdx|md] [--with-story] [--force] [--root <dir>]",
        "",
        "Scaffolds a ui-sdk-format component doc template (<Playground />, Installation, Composition, Usage, Styling, Data Attributes, API Reference, Accessibility) with TODO markers enforced by `bench check-docs`.",
        "",
        "Canonical layers (--title prefix):",
        "  Tokens/      Semantic design tokens (color, spacing, radius, size, typography)",
        "  Primitives/  Styled HTML elements (e.g. Spinner, Surface, Text, Input)",
        "  Components/  Undoubtedly reusable compositions of primitives (e.g. Button, Dialog)",
        "  Blocks/      Pseudo-reusable, domain-specific compositions (e.g. Action Bar, Composer)",
        "  Examples/    Optional in-situ reference views (no exported component or .mdx doc required)",
        "",
        "Examples:",
        "  bench new Button --dir src/components --with-story",
        "  bench new ActionBar --title \"Blocks/Action Bar\" --format mdx"
    ].join("\n"),
    "check-docs": [
        "Usage: bench check-docs [--docs-dir docs] [--allow-missing] [--plain] [--root <dir>]",
        "",
        "Validates every component's .mdx/.md doc for ui-sdk required sections, top <Playground /> placement, unfilled TODO/TBD placeholders, generic AI slop phrases, and valid CSF 4 <Story id=\"...\" /> references.",
        "",
        "Examples:",
        "  bench check-docs",
        "  bench check-docs --plain"
    ].join("\n"),
    eval: [
        "Usage: bench eval (--scenarios <file.json> | --skill <bench|bench-categorize|bench-align|all>) [--model deepseek/deepseek-v4-flash] [--package <name>] [--offline] [--ab] [--out <report.md>] [--plain] [--root <dir>]",
        "",
        "Runs repeatable component discoverability evals or bundled skill evals (bench, bench-categorize, bench-align) via Vercel AI Gateway (AI_GATEWAY_API_KEY) or deterministic --offline fixtures.",
        "",
        "Examples:",
        "  bench eval --scenarios scripts/eval/discoverability.json --package seven-years --plain",
        "  bench eval --skill all --offline --ab --plain",
        "  bench eval --skill bench-align --ab --plain"
    ].join("\n"),
    manifest: [
        "Usage: bench manifest [--out <file>] [--tokens <path>] [--root <dir>]",
        "",
        "Examples:",
        "  bench manifest",
        "  bench manifest --out dist/manifest.json"
    ].join("\n"),
    render: [
        "Usage: bench render <storyId> [--theme light|dark|both] [--scale 1|2|3] [--format png|webp|jpeg] [--quality 1-100] [--crop viewport|component] [--out <dir>] [--url <viewer-url>] [--root <dir>]",
        "",
        "Boots Vite in-process with your project's real assets/CSS when --url is omitted, saves images, and prints their paths.",
        "",
        "Examples:",
        "  bench render components-button--default --theme both --scale 2 --format webp --quality 92 --crop component"
    ].join("\n"),
    inspect: [
        "Usage: bench inspect <storyId> [--theme light|dark] [--url <viewer-url>] [--root <dir>]",
        "",
        "Examples:",
        "  bench inspect components-button--default"
    ].join("\n"),
    verify: [
        "Usage: bench verify <storyId|--all|--changed> [--responsive] [--base HEAD] [--out <dir>] [--url <viewer-url>] [--root <dir>]",
        "",
        "Runs headless Chromium verification in light and dark modes (runtime/console errors, axe-core a11y, and optional --responsive mobile/desktop overflow checks).",
        "",
        "Examples:",
        "  bench verify components-button--default",
        "  bench verify --all",
        "  bench verify --changed --responsive"
    ].join("\n"),
    snapshot: [
        "Usage: bench snapshot [--theme light|dark|both] [--root <dir>]",
        "",
        "Prints one JSONL batch check line per story to stdout. Pipe into `bench batch -` to verify."
    ].join("\n"),
    batch: [
        "Usage: bench batch <file|-> [--url <viewer-url>] [--root <dir>]",
        "",
        "Reads JSONL steps ({ storyId, theme, expect: { ok, maxBlockingA11y, overflowX } }) and runs them in one session."
    ].join("\n"),
    diff: [
        "Usage: bench diff [--base HEAD] [--root <dir>]",
        "",
        "Compares components, stories, and extracted TypeScript props against a git commit (default: HEAD)."
    ].join("\n"),
    changed: [
        "Usage: bench changed [--base HEAD] [--plain] [--root <dir>]",
        "",
        "Uses static import-graph traversal to list every story transitively affected by changed files."
    ].join("\n"),
    "pixel-diff": [
        "Usage: bench pixel-diff --before <dir> --after <dir> [--out <dir>] [--root <dir>]",
        "",
        "Diffs PNG screenshots with pixelmatch and generates a self-contained HTML diff viewer at <out>/report.html."
    ].join("\n"),
    "agent-init": [
        "Usage: bench agent-init [--file AGENTS.md] [--root <dir>]",
        "",
        "Writes a Bench CLI section into AGENTS.md so coding agents inspect components without starting a dev server."
    ].join("\n"),
    mcp: [
        "Usage: bench mcp [--root <dir>] [--url <viewer-url>] [--tokens <path>]",
        "",
        "Starts the stdio MCP server."
    ].join("\n")
};
function okJson(data) {
    return {
        exitCode: 0,
        stdout: `${JSON.stringify({ ok: true, data }, null, 2)}\n`,
        stderr: ""
    };
}
function failJson(error) {
    return {
        exitCode: 1,
        stdout: `${JSON.stringify({ ok: false, error }, null, 2)}\n`,
        stderr: ""
    };
}
function readFlag(args, name) {
    const prefix = `--${name}=`;
    for (let index = 0; index < args.length; index += 1) {
        const arg = args[index];
        if (!arg) {
            continue;
        }
        if (arg.startsWith(prefix)) {
            return arg.slice(prefix.length);
        }
        if (arg === `--${name}`) {
            return args[index + 1];
        }
    }
    return undefined;
}
function hasFlag(args, ...names) {
    return args.some((arg) => names.includes(arg));
}
const BOOLEAN_FLAGS = new Set([
    "--all",
    "--changed",
    "--responsive",
    "--plain",
    "--md",
    "--mdx",
    "--tokens",
    "--no-source",
    "--full-source",
    "--with-story",
    "--force",
    "--allow-missing",
    "--strict-duplicates",
    "--verify",
    "--verify-all",
    "--offline",
    "--runtime",
    "--align",
    "--ab",
    "-h",
    "--help"
]);
function allPositionals(args) {
    const result = [];
    for (let index = 1; index < args.length; index += 1) {
        const arg = args[index];
        if (!arg) {
            continue;
        }
        if (arg !== "-" && arg.startsWith("-")) {
            if (!arg.includes("=") && !BOOLEAN_FLAGS.has(arg)) {
                index += 1;
            }
            continue;
        }
        result.push(arg);
    }
    return result;
}
function firstPositional(args) {
    return allPositionals(args)[0];
}
function getCommandHelp(command) {
    for (const [key, value] of Object.entries(COMMAND_HELP)) {
        if (key === command) {
            return value;
        }
    }
    return undefined;
}
function formatListPlain(components) {
    if (components.length === 0) {
        return "No components found.\n";
    }
    const lines = [];
    for (const component of components) {
        const sourceBadge = component.source ? ` [${component.source.label}]` : "";
        lines.push(`${component.title}${sourceBadge} (${component.props.length} props) — ${component.storyFile}`);
        for (const story of component.stories) {
            lines.push(`  • ${story.id}  (${story.exportName}, line ${story.line})`);
        }
    }
    return `${lines.join("\n")}\n`;
}
function formatCompositionLines(nodes, prefix = "  ") {
    const lines = [];
    nodes.forEach((node, index) => {
        const last = index === nodes.length - 1;
        lines.push(`${prefix}${last ? "└─ " : "├─ "}${node.name}`);
        if (node.children.length > 0) {
            lines.push(...formatCompositionLines(node.children, `${prefix}${last ? "   " : "│  "}`));
        }
    });
    return lines;
}
function formatShowPlain(component) {
    const sourceBadge = component.source ? ` [${component.source.label}]` : "";
    const lines = [
        `${component.name}${sourceBadge} — ${component.title}`,
        `Story file: ${component.storyFile}`
    ];
    if (component.source) {
        lines.push(`Source package: ${component.source.package}`);
    }
    if (component.componentFile) {
        lines.push(`Component file: ${component.componentFile}`);
    }
    if (component.composition && component.composition.length > 0) {
        lines.push("", "Composition:", `  ${component.name}`, ...formatCompositionLines(component.composition));
    }
    lines.push("", "Props:");
    if (component.props.length === 0) {
        lines.push("  (none detected)");
    }
    else {
        for (const prop of component.props) {
            lines.push(`  ${prop.name}${prop.required ? "" : "?"}: ${prop.type}`);
        }
    }
    lines.push("", "Stories:");
    for (const story of component.stories) {
        lines.push(`  ${story.id} (${story.exportName}, line ${story.line})`);
    }
    return `${lines.join("\n")}\n`;
}
async function handleList(rootDir, manifest, args) {
    const filter = readFlag(args, "filter")?.trim().toLowerCase();
    const includeTokens = hasFlag(args, "--tokens");
    const filtered = manifest.components.filter((component) => !filter ||
        component.name.toLowerCase().includes(filter) ||
        component.title.toLowerCase().includes(filter) ||
        component.stories.some((story) => story.id.toLowerCase().includes(filter)));
    if (hasFlag(args, "--md", "--mdx")) {
        const format = hasFlag(args, "--mdx") ? "mdx" : "md";
        const { renderLlmsIndex } = await import("./agent-docs.js");
        return {
            exitCode: 0,
            stdout: renderLlmsIndex(rootDir, { ...manifest, components: filtered }, format),
            stderr: ""
        };
    }
    if (hasFlag(args, "--plain")) {
        return { exitCode: 0, stdout: formatListPlain(filtered), stderr: "" };
    }
    const data = {
        totalComponents: filtered.length,
        totalStories: filtered.reduce((sum, item) => sum + item.stories.length, 0),
        components: filtered.map((component) => ({
            name: component.name,
            title: component.title,
            storyFile: component.storyFile,
            componentFile: component.componentFile,
            ...(component.source ? { source: component.source } : {}),
            propCount: component.props.length,
            stories: component.stories.map((story) => ({
                id: story.id,
                name: story.name,
                exportName: story.exportName,
                line: story.line
            }))
        }))
    };
    if (includeTokens && manifest.tokens) {
        data.tokens = manifest.tokens;
    }
    return okJson(data);
}
function findComponentByQuery(manifest, query) {
    const needle = query.trim().toLowerCase();
    return manifest.components.find((component) => component.name.toLowerCase() === needle ||
        component.title.toLowerCase() === needle ||
        component.stories.some((story) => story.id.toLowerCase() === needle));
}
function showSingleJson(rootDir, match, includeSource) {
    const data = { ...match };
    if (includeSource) {
        const storyRel = match.source && match.storyFile.startsWith(`${match.source.package}::`)
            ? match.storyFile.slice(match.source.package.length + 2)
            : match.storyFile;
        const storyPath = resolve(match.source?.rootDir ?? rootDir, storyRel);
        if (existsSync(storyPath)) {
            data.storySource = readFileSync(storyPath, "utf8");
        }
    }
    return data;
}
async function handleShow(rootDir, manifest, args) {
    const queries = allPositionals(args);
    if (queries.length === 0) {
        return failJson({
            code: "MISSING_ARGUMENT",
            message: "Missing component name, title, or storyId.",
            suggestions: ["Run `bench list` to see available components.", "Example: `bench show Button`"]
        });
    }
    const matches = [];
    for (const query of queries) {
        const match = findComponentByQuery(manifest, query);
        if (!match) {
            return failJson({
                code: "COMPONENT_NOT_FOUND",
                message: `Component not found for query: ${query}`,
                suggestions: [
                    `Run \`bench search ${JSON.stringify(query)} --md\` to search partial matches.`,
                    "Run `bench list --md` to inspect all discovered components."
                ]
            });
        }
        matches.push(match);
    }
    const includeSource = !hasFlag(args, "--no-source");
    const maxSourceLines = hasFlag(args, "--full-source") ? undefined : 60;
    if (hasFlag(args, "--md", "--mdx")) {
        const format = hasFlag(args, "--mdx") ? "mdx" : "md";
        const { renderComponentDoc } = await import("./agent-docs.js");
        const docs = matches.map((match) => renderComponentDoc(rootDir, match, { includeSource, format, maxSourceLines }));
        return { exitCode: 0, stdout: docs.join("\n---\n\n"), stderr: "" };
    }
    if (hasFlag(args, "--plain")) {
        return {
            exitCode: 0,
            stdout: matches.map((match) => formatShowPlain(match)).join("\n---\n\n"),
            stderr: ""
        };
    }
    if (matches.length === 1 && matches[0]) {
        return okJson(showSingleJson(rootDir, matches[0], includeSource));
    }
    return okJson(matches.map((match) => showSingleJson(rootDir, match, includeSource)));
}
function handleAgentInit(rootDir, args) {
    const targetName = readFlag(args, "file") ?? "AGENTS.md";
    const targetPath = resolve(rootDir, targetName);
    const startMarker = "<!-- bench:start -->";
    const endMarker = "<!-- bench:end -->";
    const block = [
        startMarker,
        "## Bench CLI",
        "Use `bench` (via `bun run bench` or `bunx bench`) to inspect, verify, and document components without starting a dev server:",
        "- **Layers**: `Tokens/` (design tokens) → `Primitives/` (styled HTML elements) → `Components/` (reusable compositions of primitives) → `Blocks/` (domain-specific compositions) → `Examples/` (optional in-situ reference views; no exported component or `.mdx` required). Data-fetching features belong in the app, not Bench.",
        "- `bench init --plain` — scaffold a canonical 5-layer design system starter with strict API rails.",
        "- `bench check --plain` — run the unified Rails gate (`check-docs` + `audit` + `graph` + duplicate block scan; pass `--verify` for responsive Chromium checks).",
        "- `bench list --md` — component index; `bench search <keywords> --md` — find components by concept/prop; `bench show <Component> --md` — imports, composition tree, props, data attributes, and stories.",
        "- `bench verify --all` (or `--changed --responsive`) — run headless Chromium light/dark runtime, console, axe-core a11y, and overflow checks in one session.",
        "- `bench audit --path src` — flag hardcoded hex colors and raw native controls bypassing design system components.",
        "- `bench graph --plain` / `bench similar --plain` / `bench palette --plain` — inspect the dependency graph, near-duplicate blocks, repeated JSX motifs, and available Primitives/Components.",
        "- `bench analyze --align --offline --md` — run deterministic composition & block-alignment analysis.",
        "- `bench new <Component> --dir <dir> --format mdx` — scaffold a ui-sdk-format component doc with `<Playground />` at the top.",
        "- `bench check-docs` — validate component docs for required sections, `<Playground />` placement, unfilled placeholders, AI slop, and `<Story id />` references.",
        "- `bench docs --format mdx` — generate `llms.txt` and reference pages under `docs/`.",
        endMarker
    ].join("\n");
    let action = "created";
    if (existsSync(targetPath)) {
        action = "updated";
        const existing = readFileSync(targetPath, "utf8");
        const startIdx = existing.indexOf(startMarker);
        const endIdx = existing.indexOf(endMarker);
        const nextContent = startIdx !== -1 && endIdx !== -1
            ? `${existing.slice(0, startIdx)}${block}${existing.slice(endIdx + endMarker.length)}`
            : `${existing.trimEnd()}\n\n${block}\n`;
        writeFileSync(targetPath, nextContent, "utf8");
    }
    else {
        writeFileSync(targetPath, `${block}\n`, "utf8");
    }
    return okJson({ file: targetName, action });
}
function parsePositiveNumber(raw, fallback) {
    const parsed = Number(raw ?? String(fallback));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
async function runInspect(pool, viewerUrl, storyId, args) {
    const theme = readFlag(args, "theme") === "dark" ? "dark" : "light";
    const result = await pool.renderStory({
        viewerUrl,
        storyId,
        theme,
        includeA11y: true,
        includeAria: true
    });
    return result.ok
        ? okJson(result)
        : failJson({
            code: "STORY_INSPECT_FAILED",
            message: result.runtimeError ?? `Story ${storyId} failed to render cleanly.`,
            suggestions: [
                ...result.consoleErrors.map((text) => `Console error: ${text}`),
                ...result.pageErrors.map((text) => `Page error: ${text}`)
            ]
        });
}
async function mapConcurrent(items, concurrency, worker) {
    const results = new Array(items.length);
    let nextIndex = 0;
    const runWorker = async () => {
        while (nextIndex < items.length) {
            const current = nextIndex;
            nextIndex += 1;
            const item = items[current];
            if (item !== undefined) {
                results[current] = await worker(item, current);
            }
        }
    };
    const count = Math.max(1, Math.min(concurrency, items.length));
    await Promise.all(Array.from({ length: count }, () => runWorker()));
    return results;
}
async function runRender(pool, viewerUrl, storyId, outDir, args) {
    const { screenshotExtensionFor } = await import("./mcp/browser.js");
    const rawTheme = readFlag(args, "theme");
    const themes = rawTheme === "both" ? ["light", "dark"] : [rawTheme === "dark" ? "dark" : "light"];
    const rawFormat = readFlag(args, "format");
    const format = rawFormat === "webp" || rawFormat === "jpeg" ? rawFormat : "png";
    const crop = readFlag(args, "crop") === "component" ? "component" : "viewport";
    const scale = parsePositiveNumber(readFlag(args, "scale"), 2);
    const quality = parsePositiveNumber(readFlag(args, "quality"), 90);
    const ext = screenshotExtensionFor(format);
    const componentSlug = readFlag(args, "component") ?? (!storyId.includes("--") ? storyId : undefined);
    if (componentSlug) {
        const fullPage = hasFlag(args, "--full-page");
        const savedFiles = [];
        const pageResults = [];
        for (const theme of themes) {
            const res = await pool.renderComponentPage({
                viewerUrl,
                slug: componentSlug,
                theme,
                scale,
                format,
                quality,
                fullPage,
                includeScreenshot: true
            });
            if (res.screenshotBase64) {
                const file = resolve(outDir, `${componentSlug}.${theme}.${ext}`);
                writeFileSync(file, Buffer.from(res.screenshotBase64, "base64"));
                savedFiles.push(file);
            }
            const { screenshotBase64: _ignored, ...rest } = res;
            pageResults.push(rest);
        }
        return okJson({
            component: componentSlug,
            format,
            quality,
            scale,
            fullPage,
            savedFiles,
            results: pageResults
        });
    }
    const results = [];
    const savedFiles = [];
    for (const theme of themes) {
        const res = await pool.renderStory({
            viewerUrl,
            storyId,
            theme,
            scale,
            format,
            quality,
            crop,
            includeScreenshot: true
        });
        results.push(res);
        if (res.screenshotBase64) {
            const file = resolve(outDir, `${storyId}.${theme}.${ext}`);
            writeFileSync(file, Buffer.from(res.screenshotBase64, "base64"));
            savedFiles.push(file);
        }
    }
    return okJson({
        storyId,
        format,
        quality,
        scale,
        crop,
        savedFiles,
        results: results.map(({ screenshotBase64: _ignored, ...rest }) => rest)
    });
}
function collectRenderReasons(label, item, blockingA11y) {
    const reasons = [];
    let rendered = true;
    if (item.runtimeError) {
        rendered = false;
        reasons.push(`${label}: runtime error: ${item.runtimeError}`);
    }
    if (item.emptyRender) {
        rendered = false;
        reasons.push(`${label}: empty render: ${item.emptyRender}`);
    }
    for (const error of item.pageErrors) {
        rendered = false;
        reasons.push(`${label}: page error: ${error}`);
    }
    for (const error of item.consoleErrors) {
        reasons.push(`${label}: console error: ${error}`);
    }
    for (const issue of item.pinIssues) {
        reasons.push(`${label}: anatomy pin: ${issue}`);
    }
    for (const issue of item.clippedContent) {
        reasons.push(`${label}: content cut off: ${issue}`);
    }
    for (const violation of blockingA11y(item)) {
        reasons.push(`${label}: ${violation.id} (${violation.impact}, ${violation.nodes} nodes): ${violation.help}`);
        for (const example of violation.examples) {
            reasons.push(`  ${example.target} :: ${example.html}`);
        }
    }
    if (!item.ok && reasons.length === 0) {
        rendered = false;
        reasons.push(`${label}: story did not finish mounting`);
    }
    return { rendered, reasons };
}
export function formatVerifyBatchPlain(summary, responsive) {
    const scope = summary.all ? "all" : "changed";
    const suffix = responsive ? " --responsive" : "";
    const docFailures = summary.docPageFailures ?? [];
    const totalFailed = summary.failed + docFailures.length;
    const status = totalFailed === 0 ? "PASSED" : "FAILED";
    const lines = [
        `Verify (${scope}${suffix}): ${status} (${summary.passed}/${summary.verified} passed, ${summary.failed} failed${summary.notRendering > 0 ? `, ${summary.notRendering} not rendering` : ""}${docFailures.length > 0 ? `, ${docFailures.length} doc page(s) failing` : ""})`
    ];
    if (summary.failures.length > 0) {
        const notRenderingItems = summary.failures.filter((item) => !item.rendered);
        const renderedFailItems = summary.failures.filter((item) => item.rendered);
        if (notRenderingItems.length > 0) {
            lines.push("", "Stories not rendering:");
            for (const item of notRenderingItems) {
                lines.push(`  ✗ ${item.storyId} (NOT RENDERING)`);
                for (const reason of item.reasons ?? []) {
                    lines.push(`      - ${reason}`);
                }
            }
        }
        if (renderedFailItems.length > 0) {
            lines.push("", "Stories rendered with check failures:");
            for (const item of renderedFailItems) {
                lines.push(`  ✗ ${item.storyId} (RENDERED, CHECKS FAILED)`);
                for (const reason of item.reasons ?? []) {
                    lines.push(`      - ${reason}`);
                }
            }
        }
    }
    if (docFailures.length > 0) {
        lines.push("", "Component doc pages failing (what the user sees at /component/<slug>):");
        for (const item of docFailures) {
            lines.push(`  ✗ ${item.slug} (/component/${item.slug})${item.playgroundEmpty ? " (PLAYGROUND BLANK)" : ""}`);
            for (const reason of item.reasons) {
                lines.push(`      - ${reason}`);
            }
        }
    }
    return `${lines.join("\n")}\n`;
}
async function runVerifyDetail(pool, viewerUrl, storyId, outDir, responsive = false) {
    const { blockingA11yViolations } = await import("./mcp/browser.js");
    const [light, dark, mobile] = await Promise.all([
        pool.renderStory({
            viewerUrl,
            storyId,
            theme: "light",
            includeScreenshot: true,
            includeA11y: true
        }),
        pool.renderStory({
            viewerUrl,
            storyId,
            theme: "dark",
            includeScreenshot: true,
            includeA11y: true
        }),
        responsive
            ? pool.renderStory({
                viewerUrl,
                storyId,
                theme: "light",
                width: 390,
                height: 844,
                includeScreenshot: false,
                includeA11y: false
            })
            : Promise.resolve(null)
    ]);
    const savedFiles = [];
    for (const item of [light, dark]) {
        if (item.screenshotBase64) {
            const file = resolve(outDir, `${storyId}.${item.theme}.png`);
            writeFileSync(file, Buffer.from(item.screenshotBase64, "base64"));
            savedFiles.push(file);
        }
    }
    const lightCheck = collectRenderReasons("light", light, blockingA11yViolations);
    const darkCheck = collectRenderReasons("dark", dark, blockingA11yViolations);
    const mobileCheck = mobile
        ? collectRenderReasons(`mobile (${mobile.metrics.viewportWidth}px)`, mobile, blockingA11yViolations)
        : { rendered: true, reasons: [] };
    const overflowFailures = [];
    if (responsive) {
        if (light.metrics.overflowX) {
            overflowFailures.push(`desktop (${light.metrics.viewportWidth}px): horizontal overflow (scrollWidth ${light.metrics.scrollWidth}px)`);
        }
        if (mobile && mobile.metrics.overflowX) {
            overflowFailures.push(`mobile (${mobile.metrics.viewportWidth}px): horizontal overflow (scrollWidth ${mobile.metrics.scrollWidth}px)`);
        }
    }
    const reasons = [
        ...lightCheck.reasons,
        ...darkCheck.reasons,
        ...mobileCheck.reasons,
        ...overflowFailures.map((issue) => `overflow: ${issue}`)
    ];
    const rendered = lightCheck.rendered && darkCheck.rendered && mobileCheck.rendered;
    const passed = light.ok &&
        dark.ok &&
        (!mobile || mobile.ok) &&
        blockingA11yViolations(light).length === 0 &&
        blockingA11yViolations(dark).length === 0 &&
        overflowFailures.length === 0 &&
        reasons.length === 0;
    const { screenshotBase64: _lightPng, ...lightSummary } = light;
    const { screenshotBase64: _darkPng, ...darkSummary } = dark;
    if (passed) {
        return {
            cli: okJson({
                storyId,
                passed,
                rendered: true,
                savedFiles,
                light: lightSummary,
                dark: darkSummary,
                ...(mobile ? { mobile: mobile.metrics } : {})
            }),
            item: { storyId, passed: true, rendered: true }
        };
    }
    const suggestions = [...reasons];
    if (savedFiles.length > 0) {
        suggestions.push(`Inspect saved screenshots: ${savedFiles.join(", ")}`);
    }
    return {
        cli: failJson({
            code: rendered ? "STORY_VERIFY_FAILED" : "STORY_NOT_RENDERING",
            message: rendered
                ? `Story ${storyId} rendered but failed light/dark verification.`
                : `Story ${storyId} is not rendering.`,
            suggestions
        }),
        item: { storyId, passed: false, rendered, reasons }
    };
}
async function runVerify(pool, viewerUrl, storyId, outDir, responsive = false) {
    const { cli } = await runVerifyDetail(pool, viewerUrl, storyId, outDir, responsive);
    return cli;
}
async function handleBrowserCommand(command, rootDir, args) {
    const verifyAll = command === "verify" && hasFlag(args, "--all");
    const verifyChanged = command === "verify" && hasFlag(args, "--changed");
    const responsive = hasFlag(args, "--responsive");
    const storyId = firstPositional(args);
    const componentFlag = command === "render" ? readFlag(args, "component") : undefined;
    if (!verifyAll && !verifyChanged && !storyId && !componentFlag) {
        return failJson({
            code: "MISSING_ARGUMENT",
            message: `Missing <storyId> for ${command}.`,
            suggestions: [
                "Run `bench list` to see available story IDs.",
                ...(command === "verify"
                    ? [
                        "Or run `bench verify --all` to verify every story in one headless browser session.",
                        "Or run `bench verify --changed` to verify all git-affected stories."
                    ]
                    : [])
            ]
        });
    }
    const explicitUrl = readFlag(args, "url");
    const [{ startEphemeralViewerServer }, { ViewerBrowserPool }] = await Promise.all([
        import("./ephemeral-server.js"),
        import("./mcp/browser.js")
    ]);
    const ephemeral = explicitUrl ? null : await startEphemeralViewerServer(rootDir);
    const viewerUrl = explicitUrl ?? ephemeral?.url ?? "";
    const pool = new ViewerBrowserPool();
    try {
        if (command === "inspect") {
            return await runInspect(pool, viewerUrl, storyId ?? "", args);
        }
        const outDir = resolve(readFlag(args, "out") ?? join(tmpdir(), "bench-shots"));
        mkdirSync(outDir, { recursive: true });
        if (command === "render") {
            return await runRender(pool, viewerUrl, storyId ?? "", outDir, args);
        }
        if (verifyAll || verifyChanged) {
            const base = readFlag(args, "base") ?? "HEAD";
            let stories;
            if (verifyAll) {
                const [{ loadBenchConfig }, { buildManifest }] = await Promise.all([
                    import("./config.js"),
                    import("./manifest.js")
                ]);
                const config = await loadBenchConfig(rootDir);
                stories = buildManifest({
                    rootDir,
                    storyGlobs: config.stories,
                    tokensManifest: config.tokensManifest,
                    compose: config.composed
                }).stories;
            }
            else {
                const { findChangedStoriesAgainstGit } = await import("./changed.js");
                stories = findChangedStoriesAgainstGit(rootDir, base).affectedStories;
            }
            if (stories.length === 0) {
                const emptySummary = {
                    all: verifyAll,
                    changed: verifyChanged,
                    ...(verifyChanged ? { base } : {}),
                    verified: 0,
                    passed: 0,
                    failed: 0,
                    notRendering: 0,
                    results: [],
                    failures: []
                };
                if (hasFlag(args, "--plain")) {
                    return { exitCode: 0, stdout: formatVerifyBatchPlain(emptySummary, responsive), stderr: "" };
                }
                return okJson(emptySummary);
            }
            const results = await mapConcurrent(stories, 2, async (story) => {
                const { item } = await runVerifyDetail(pool, viewerUrl, story.id, outDir, responsive);
                return item;
            });
            // Also verify the actual user-facing `/component/<slug>` doc page (including top <Playground />)
            // so blank Playgrounds or MDX errors are caught in the same run.
            const componentSlugs = [
                ...new Set(stories
                    .map((story) => story.id.split("--")[0] ?? "")
                    .filter((slug) => Boolean(slug) && !slug.startsWith("examples-")))
            ];
            const docPageResults = await mapConcurrent(componentSlugs, 2, async (slug) => {
                const res = await pool.renderComponentPage({
                    viewerUrl,
                    slug,
                    theme: "light",
                    width: 1280,
                    height: 900,
                    includeScreenshot: false
                });
                if (res.ok)
                    return null;
                const reasons = [];
                for (const notice of res.emptyNotices)
                    reasons.push(`playground blank: ${notice}`);
                for (const alert of res.errorAlerts)
                    reasons.push(`doc page error: ${alert}`);
                for (const err of res.pageErrors)
                    reasons.push(`page error: ${err}`);
                for (const err of res.consoleErrors)
                    reasons.push(`console error: ${err}`);
                if (res.metrics.overflowX) {
                    reasons.push(`overflow: doc page scrollWidth ${res.metrics.scrollWidth}px > ${res.metrics.viewportWidth}px`);
                }
                return {
                    slug,
                    playgroundEmpty: res.playgroundEmpty,
                    reasons
                };
            });
            const docPageFailures = docPageResults.filter((item) => item !== null);
            const failures = results.filter((item) => !item.passed);
            const notRendering = failures.filter((item) => !item.rendered).length;
            const summary = {
                all: verifyAll,
                changed: verifyChanged,
                ...(verifyChanged ? { base } : {}),
                verified: results.length,
                passed: results.length - failures.length,
                failed: failures.length,
                notRendering,
                results,
                failures,
                docPagesChecked: componentSlugs.length,
                docPageFailures
            };
            const allPassed = failures.length === 0 && docPageFailures.length === 0;
            if (hasFlag(args, "--plain")) {
                return {
                    exitCode: allPassed ? 0 : 1,
                    stdout: formatVerifyBatchPlain(summary, responsive),
                    stderr: ""
                };
            }
            return {
                exitCode: allPassed ? 0 : 1,
                stdout: `${JSON.stringify({ ok: allPassed, data: summary }, null, 2)}\n`,
                stderr: ""
            };
        }
        return await runVerify(pool, viewerUrl, storyId ?? "", outDir, responsive);
    }
    finally {
        await pool.close();
        if (ephemeral) {
            await ephemeral.close();
        }
    }
}
function evaluateBatchStep(step, rendered, countBlockingA11y) {
    const diffs = [];
    const expectedOk = step.expect?.ok ?? true;
    if (rendered.ok !== expectedOk) {
        diffs.push(`ok: expected ${String(expectedOk)}, got ${String(rendered.ok)}`);
    }
    if (step.expect?.maxBlockingA11y !== undefined) {
        const count = countBlockingA11y(rendered);
        if (count > step.expect.maxBlockingA11y) {
            diffs.push(`blockingA11y: expected <= ${String(step.expect.maxBlockingA11y)}, got ${String(count)}`);
        }
    }
    if (step.expect?.overflowX !== undefined && rendered.metrics.overflowX !== step.expect.overflowX) {
        diffs.push(`overflowX: expected ${String(step.expect.overflowX)}, got ${String(rendered.metrics.overflowX)}`);
    }
    return diffs;
}
function handleSnapshot(manifest, args) {
    const rawTheme = readFlag(args, "theme");
    const themes = rawTheme === "both" ? ["light", "dark"] : [rawTheme === "dark" ? "dark" : "light"];
    const lines = [];
    for (const story of manifest.stories) {
        for (const theme of themes) {
            lines.push(JSON.stringify({ storyId: story.id, theme, expect: { ok: true, maxBlockingA11y: 0 } }));
        }
    }
    return { exitCode: 0, stdout: lines.length > 0 ? `${lines.join("\n")}\n` : "", stderr: "" };
}
async function handleBatch(rootDir, args) {
    const sourceArg = firstPositional(args);
    if (!sourceArg) {
        return failJson({
            code: "MISSING_ARGUMENT",
            message: "Missing JSONL file path or `-` for stdin.",
            suggestions: ["Run `bench snapshot | bench batch -`."]
        });
    }
    const { z } = await import("zod");
    const batchStepSchema = z.object({
        storyId: z.string(),
        theme: z.enum(["light", "dark"]).optional(),
        width: z.number().int().positive().optional(),
        height: z.number().int().positive().optional(),
        expect: z
            .object({
            ok: z.boolean().optional(),
            maxBlockingA11y: z.number().int().nonnegative().optional(),
            overflowX: z.boolean().optional()
        })
            .optional()
    });
    const rawText = sourceArg === "-" ? readFileSync(0, "utf8") : readFileSync(resolve(rootDir, sourceArg), "utf8");
    const steps = [];
    const lines = rawText.split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
        const trimmed = lines[index]?.trim() ?? "";
        if (trimmed.length === 0) {
            continue;
        }
        try {
            const raw = JSON.parse(trimmed);
            steps.push(batchStepSchema.parse(raw));
        }
        catch (cause) {
            return failJson({
                code: "INVALID_BATCH_INPUT",
                message: `Invalid JSONL on line ${index + 1}: ${cause instanceof Error ? cause.message : String(cause)}`,
                suggestions: ["Run `bench snapshot` to generate valid JSONL input for `bench batch`."]
            });
        }
    }
    const explicitUrl = readFlag(args, "url");
    const [{ startEphemeralViewerServer }, { blockingA11yViolations, ViewerBrowserPool }] = await Promise.all([
        import("./ephemeral-server.js"),
        import("./mcp/browser.js")
    ]);
    const ephemeral = explicitUrl ? null : await startEphemeralViewerServer(rootDir);
    const viewerUrl = explicitUrl ?? ephemeral?.url ?? "";
    const pool = new ViewerBrowserPool();
    try {
        const results = await mapConcurrent(steps, 4, async (step) => {
            const theme = step.theme ?? "light";
            const rendered = await pool.renderStory({
                viewerUrl,
                storyId: step.storyId,
                theme,
                width: step.width,
                height: step.height,
                includeA11y: step.expect?.maxBlockingA11y !== undefined
            });
            const diffs = evaluateBatchStep(step, rendered, (r) => blockingA11yViolations(r).length);
            return { storyId: step.storyId, theme, pass: diffs.length === 0, diffs };
        });
        const failed = results.filter((item) => !item.pass).length;
        return {
            exitCode: failed === 0 ? 0 : 1,
            stdout: `${JSON.stringify({ ok: failed === 0, data: { total: results.length, passed: results.length - failed, failed, steps: results } }, null, 2)}\n`,
            stderr: ""
        };
    }
    finally {
        await pool.close();
        if (ephemeral) {
            await ephemeral.close();
        }
    }
}
async function handlePixelDiff(rootDir, args) {
    const beforeDir = readFlag(args, "before");
    const afterDir = readFlag(args, "after");
    if (!beforeDir || !afterDir) {
        return failJson({
            code: "MISSING_ARGUMENT",
            message: "Both --before <dir> and --after <dir> are required for pixel-diff.",
            suggestions: [
                "Example: `bench pixel-diff --before ./shots-base --after ./shots-head --out ./diff-report`"
            ]
        });
    }
    const [{ compareShotDirectoriesAsync }, { renderDiffViewerHtml }] = await Promise.all([
        import("./pixel-diff.js"),
        import("./diff-viewer-html.js")
    ]);
    const outDir = resolve(rootDir, readFlag(args, "out") ?? join(tmpdir(), "bench-diff-report"));
    const report = await compareShotDirectoriesAsync(resolve(rootDir, beforeDir), resolve(rootDir, afterDir), outDir);
    const htmlPath = join(outDir, "report.html");
    writeFileSync(htmlPath, renderDiffViewerHtml(report), "utf8");
    return okJson({ ...report, reportHtml: htmlPath });
}
async function handleSearch(rootDir, manifest, argv) {
    const query = firstPositional(argv);
    if (!query) {
        return failJson({
            code: "MISSING_ARGUMENT",
            message: "Missing search query for `bench search`.",
            suggestions: ['Example: `bench search "confirm dialog" --md`']
        });
    }
    const { renderSearchMarkdown, searchComponents } = await import("./agent-docs.js");
    const limit = parsePositiveNumber(readFlag(argv, "limit"), 10);
    const matches = searchComponents(rootDir, manifest, query, limit);
    if (hasFlag(argv, "--md", "--plain")) {
        return { exitCode: 0, stdout: renderSearchMarkdown(query, matches), stderr: "" };
    }
    return okJson({ query, total: matches.length, matches });
}
async function handleCheckDocs(rootDir, manifest, argv, requireDocs) {
    const { checkProjectDocs } = await import("./doc-templates.js");
    const report = checkProjectDocs(rootDir, manifest, {
        docsDir: readFlag(argv, "docs-dir") ?? "docs",
        allowMissing: hasFlag(argv, "--allow-missing"),
        requireDocs
    });
    if (hasFlag(argv, "--plain")) {
        const lines = report.issues.map((issue) => `[${issue.code}] ${issue.file}: ${issue.message}\n  Fix: ${issue.fix}`);
        return {
            exitCode: report.ok ? 0 : 1,
            stdout: report.ok ? `All ${report.checkedDocs} component docs passed.\n` : `${lines.join("\n")}\n`,
            stderr: ""
        };
    }
    return {
        exitCode: report.ok ? 0 : 1,
        stdout: `${JSON.stringify({ ok: report.ok, data: report }, null, 2)}\n`,
        stderr: ""
    };
}
async function handleManifestCommand(rootDir, tokensManifest, command, argv) {
    const [{ loadBenchConfig }, { buildManifest }] = await Promise.all([
        import("./config.js"),
        import("./manifest.js")
    ]);
    const config = await loadBenchConfig(rootDir);
    const manifest = buildManifest({
        rootDir,
        storyGlobs: config.stories,
        tokensManifest: tokensManifest ?? config.tokensManifest,
        compose: config.composed
    });
    if (command === "list") {
        return handleList(rootDir, manifest, argv);
    }
    if (command === "search") {
        return handleSearch(rootDir, manifest, argv);
    }
    if (command === "show") {
        return handleShow(rootDir, manifest, argv);
    }
    if (command === "docs") {
        const { generateAgentDocs } = await import("./agent-docs.js");
        const outDir = readFlag(argv, "out") ?? "docs";
        const format = hasFlag(argv, "--mdx") || readFlag(argv, "format") === "mdx" ? "mdx" : "md";
        return okJson(generateAgentDocs(rootDir, manifest, outDir, format));
    }
    if (command === "check-docs") {
        return handleCheckDocs(rootDir, manifest, argv, config.requireDocs);
    }
    if (command === "snapshot") {
        return handleSnapshot(manifest, argv);
    }
    const outPath = readFlag(argv, "out");
    if (outPath) {
        writeFileSync(resolve(rootDir, outPath), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
        return okJson({
            outPath,
            totalComponents: manifest.components.length,
            totalStories: manifest.stories.length
        });
    }
    return okJson(manifest);
}
async function handleNew(ctx) {
    const name = firstPositional(ctx.argv);
    if (!name) {
        return failJson({
            code: "MISSING_ARGUMENT",
            message: "Missing component name for `bench new`.",
            suggestions: ["Example: `bench new Button --dir src/components --with-story`"]
        });
    }
    const format = readFlag(ctx.argv, "format") === "md" || hasFlag(ctx.argv, "--md") ? "md" : "mdx";
    try {
        const { scaffoldComponentDocs } = await import("./doc-templates.js");
        const result = scaffoldComponentDocs(ctx.rootDir, {
            name,
            title: readFlag(ctx.argv, "title"),
            dir: readFlag(ctx.argv, "dir"),
            format,
            withStory: hasFlag(ctx.argv, "--with-story"),
            force: hasFlag(ctx.argv, "--force")
        });
        return okJson(result);
    }
    catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause);
        return failJson({
            code: "SCAFFOLD_FAILED",
            message,
            suggestions: ["Pass --force to overwrite an existing template file."]
        });
    }
}
async function handleChanged(ctx) {
    const { findChangedStoriesAgainstGit } = await import("./changed.js");
    const result = findChangedStoriesAgainstGit(ctx.rootDir, readFlag(ctx.argv, "base") ?? "HEAD");
    if (hasFlag(ctx.argv, "--plain")) {
        const lines = result.affectedStories.map((story) => `${story.id}  (${story.filePath}:${story.line})`);
        return {
            exitCode: 0,
            stdout: lines.length > 0 ? `${lines.join("\n")}\n` : "No affected stories.\n",
            stderr: ""
        };
    }
    return okJson(result);
}
async function handleEval(ctx) {
    const skillArg = readFlag(ctx.argv, "skill");
    const scenariosArg = readFlag(ctx.argv, "scenarios");
    if (skillArg) {
        const validSkills = new Set(["bench", "bench-categorize", "bench-align", "all"]);
        if (!validSkills.has(skillArg)) {
            return failJson({
                code: "INVALID_ARGUMENT",
                message: `Unknown --skill "${skillArg}". Expected one of: bench, bench-categorize, bench-align, all.`,
                suggestions: ["Example: `bench eval --skill all --offline --ab --plain`"]
            });
        }
        try {
            const { loadSkillEvalScenarios, renderSkillEvalMarkdown, runSkillEval } = await import("./skill-eval.js");
            const { DEFAULT_DISCOVERABILITY_MODEL } = await import("./discoverability-eval.js");
            const scenarioPath = scenariosArg
                ? resolve(ctx.rootDir, scenariosArg)
                : resolve(import.meta.dirname, "../evals/skills/bench-skills.json");
            const scenarios = loadSkillEvalScenarios(scenarioPath, skillArg);
            const summary = await runSkillEval({
                rootDir: ctx.rootDir,
                scenarios,
                packageName: readFlag(ctx.argv, "package"),
                model: readFlag(ctx.argv, "model") ?? DEFAULT_DISCOVERABILITY_MODEL,
                gatewayUrl: readFlag(ctx.argv, "gateway-url"),
                apiKey: process.env.AI_GATEWAY_API_KEY ?? process.env.VERCEL_AI_GATEWAY_API_KEY,
                offline: hasFlag(ctx.argv, "--offline"),
                ab: hasFlag(ctx.argv, "--ab")
            });
            const outPath = readFlag(ctx.argv, "out");
            if (outPath) {
                const resolvedOut = resolve(ctx.rootDir, outPath);
                mkdirSync(resolve(resolvedOut, ".."), { recursive: true });
                writeFileSync(resolvedOut, renderSkillEvalMarkdown(summary), "utf8");
            }
            if (hasFlag(ctx.argv, "--plain")) {
                return {
                    exitCode: summary.failed === 0 ? 0 : 1,
                    stdout: renderSkillEvalMarkdown(summary),
                    stderr: ""
                };
            }
            return {
                exitCode: summary.failed === 0 ? 0 : 1,
                stdout: `${JSON.stringify({ ok: summary.failed === 0, data: summary }, null, 2)}\n`,
                stderr: ""
            };
        }
        catch (cause) {
            const message = cause instanceof Error ? cause.message : String(cause);
            return failJson({
                code: "EVAL_FAILED",
                message,
                suggestions: [
                    "Pass --offline to verify skill eval fixtures without calling the API.",
                    "Set AI_GATEWAY_API_KEY for live A/B skill runs."
                ]
            });
        }
    }
    if (!scenariosArg) {
        return failJson({
            code: "MISSING_ARGUMENT",
            message: "Missing --scenarios <file.json> or --skill <bench|bench-categorize|bench-align|all> for `bench eval`.",
            suggestions: [
                "Example: `bench eval --skill all --offline --ab --plain`",
                "Example: `bench eval --scenarios scripts/eval/discoverability.json --package seven-years --plain`"
            ]
        });
    }
    try {
        const { DEFAULT_DISCOVERABILITY_MODEL, loadDiscoverabilityScenarios, renderDiscoverabilityMarkdown, runDiscoverabilityEval } = await import("./discoverability-eval.js");
        const scenarios = loadDiscoverabilityScenarios(resolve(ctx.rootDir, scenariosArg));
        const apiKey = process.env.AI_GATEWAY_API_KEY;
        const summary = await runDiscoverabilityEval({
            rootDir: ctx.rootDir,
            scenarios,
            packageName: readFlag(ctx.argv, "package"),
            model: readFlag(ctx.argv, "model") ?? DEFAULT_DISCOVERABILITY_MODEL,
            gatewayUrl: readFlag(ctx.argv, "gateway-url"),
            apiKey,
            offline: hasFlag(ctx.argv, "--offline"),
            ab: hasFlag(ctx.argv, "--ab")
        });
        const outPath = readFlag(ctx.argv, "out");
        if (outPath) {
            const resolvedOut = resolve(ctx.rootDir, outPath);
            mkdirSync(resolve(resolvedOut, ".."), { recursive: true });
            writeFileSync(resolvedOut, renderDiscoverabilityMarkdown(summary), "utf8");
        }
        if (hasFlag(ctx.argv, "--plain")) {
            return {
                exitCode: summary.failed === 0 ? 0 : 1,
                stdout: renderDiscoverabilityMarkdown(summary),
                stderr: ""
            };
        }
        return {
            exitCode: summary.failed === 0 ? 0 : 1,
            stdout: `${JSON.stringify({ ok: summary.failed === 0, data: summary }, null, 2)}\n`,
            stderr: ""
        };
    }
    catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause);
        return failJson({
            code: "EVAL_FAILED",
            message,
            suggestions: [
                "Set AI_GATEWAY_API_KEY (or VERCEL_AI_GATEWAY_API_KEY) for live runs via Vercel AI Gateway.",
                "Pass --offline to verify scenario fixtures without calling the API."
            ]
        });
    }
}
async function handleDev(ctx) {
    const { startBenchDevServer } = await import("./ephemeral-server.js");
    const portRaw = readFlag(ctx.argv, "port");
    const port = portRaw ? Number(portRaw) : undefined;
    const host = readFlag(ctx.argv, "host");
    const handle = await startBenchDevServer(ctx.rootDir, {
        port: Number.isFinite(port) ? port : undefined,
        host
    });
    await new Promise((resolveDone) => {
        const shutdown = () => {
            void handle.close().finally(resolveDone);
        };
        process.once("SIGINT", shutdown);
        process.once("SIGTERM", shutdown);
    });
    return { exitCode: 0, stdout: "", stderr: "" };
}
async function handleBuild(ctx) {
    const { buildStaticBench } = await import("./ephemeral-server.js");
    const outDir = readFlag(ctx.argv, "out") ?? "dist/bench";
    const builtPath = await buildStaticBench(ctx.rootDir, outDir);
    return okJson({ outDir: builtPath });
}
async function handleAudit(ctx) {
    const [{ loadBenchConfig }, { buildManifest }, { auditDesignSystemUsage, renderAuditPlain }] = await Promise.all([import("./config.js"), import("./manifest.js"), import("./audit.js")]);
    const config = await loadBenchConfig(ctx.rootDir);
    const manifest = buildManifest({
        rootDir: ctx.rootDir,
        storyGlobs: config.stories,
        tokensManifest: ctx.tokensManifest ?? config.tokensManifest,
        compose: config.composed
    });
    const explicitPath = readFlag(ctx.argv, "path");
    const paths = explicitPath ? [explicitPath] : config.auditPaths;
    const report = auditDesignSystemUsage({
        rootDir: ctx.rootDir,
        manifest,
        paths,
        ignore: config.auditIgnore,
        packageName: readFlag(ctx.argv, "package") ?? config.packageName,
        api: config.api
    });
    if (hasFlag(ctx.argv, "--plain")) {
        return {
            exitCode: report.issueCount === 0 ? 0 : 1,
            stdout: renderAuditPlain(report),
            stderr: ""
        };
    }
    return {
        exitCode: report.issueCount === 0 ? 0 : 1,
        stdout: `${JSON.stringify({ ok: report.issueCount === 0, data: report }, null, 2)}\n`,
        stderr: ""
    };
}
async function handleGraph(ctx) {
    const [{ loadBenchConfig }, { buildManifest }, { buildCompositionGraph, formatCompositionGraphPlain }] = await Promise.all([
        import("./config.js"),
        import("./manifest.js"),
        import("./composition-graph.js")
    ]);
    const config = await loadBenchConfig(ctx.rootDir);
    const manifest = buildManifest({
        rootDir: ctx.rootDir,
        storyGlobs: config.stories,
        tokensManifest: ctx.tokensManifest ?? config.tokensManifest,
        compose: config.composed
    });
    const graph = buildCompositionGraph(ctx.rootDir, manifest, {
        rules: config.graph,
        isConsumerApp: config.composed.length > 0
    });
    if (hasFlag(ctx.argv, "--plain")) {
        return { exitCode: 0, stdout: formatCompositionGraphPlain(graph), stderr: "" };
    }
    return okJson(graph);
}
async function handleSimilar(ctx) {
    const [{ loadBenchConfig }, { buildManifest }, { findSimilarComponents, formatSimilarityPlain }] = await Promise.all([import("./config.js"), import("./manifest.js"), import("./similarity.js")]);
    const config = await loadBenchConfig(ctx.rootDir);
    const manifest = buildManifest({
        rootDir: ctx.rootDir,
        storyGlobs: config.stories,
        tokensManifest: ctx.tokensManifest ?? config.tokensManifest,
        compose: config.composed
    });
    const rawLayer = readFlag(ctx.argv, "layer");
    const layer = rawLayer === "Tokens" ||
        rawLayer === "Primitives" ||
        rawLayer === "Components" ||
        rawLayer === "Blocks" ||
        rawLayer === "Examples"
        ? rawLayer
        : undefined;
    const minScoreRaw = readFlag(ctx.argv, "min-score");
    const minScore = minScoreRaw ? Number(minScoreRaw) : undefined;
    const limitRaw = readFlag(ctx.argv, "limit");
    const limit = limitRaw ? parsePositiveNumber(limitRaw, 20) : undefined;
    const report = await findSimilarComponents({
        rootDir: ctx.rootDir,
        manifest,
        layer,
        minScore: minScore !== undefined && Number.isFinite(minScore) ? minScore : undefined,
        limit,
        runtime: hasFlag(ctx.argv, "--runtime"),
        viewerUrl: readFlag(ctx.argv, "url")
    });
    if (hasFlag(ctx.argv, "--plain")) {
        return { exitCode: 0, stdout: formatSimilarityPlain(report), stderr: "" };
    }
    return okJson(report);
}
async function handlePalette(ctx) {
    const [{ loadBenchConfig }, { buildManifest }, { buildCompositionPalette, formatPalettePlain }] = await Promise.all([import("./config.js"), import("./manifest.js"), import("./similarity.js")]);
    const config = await loadBenchConfig(ctx.rootDir);
    const manifest = buildManifest({
        rootDir: ctx.rootDir,
        storyGlobs: config.stories,
        tokensManifest: ctx.tokensManifest ?? config.tokensManifest,
        compose: config.composed
    });
    const query = firstPositional(ctx.argv);
    const palette = buildCompositionPalette({ rootDir: ctx.rootDir, manifest, query });
    if (hasFlag(ctx.argv, "--plain")) {
        return { exitCode: 0, stdout: formatPalettePlain(palette), stderr: "" };
    }
    return okJson(palette);
}
async function handleAnalyze(ctx) {
    const [{ loadBenchConfig }, { buildManifest }, { formatAnalysisMarkdown, runBenchAnalysis }] = await Promise.all([import("./config.js"), import("./manifest.js"), import("./analyze.js")]);
    const config = await loadBenchConfig(ctx.rootDir);
    const manifest = buildManifest({
        rootDir: ctx.rootDir,
        storyGlobs: config.stories,
        tokensManifest: ctx.tokensManifest ?? config.tokensManifest,
        compose: config.composed
    });
    const composeSpec = readFlag(ctx.argv, "compose");
    const mode = composeSpec ? "compose" : hasFlag(ctx.argv, "--align") ? "align" : "full";
    const report = await runBenchAnalysis({
        rootDir: ctx.rootDir,
        manifest,
        mode,
        spec: composeSpec,
        packageName: readFlag(ctx.argv, "package") ?? config.packageName,
        apiRules: config.api,
        runtime: hasFlag(ctx.argv, "--runtime"),
        viewerUrl: readFlag(ctx.argv, "url"),
        offline: hasFlag(ctx.argv, "--offline"),
        model: readFlag(ctx.argv, "model"),
        gatewayUrl: readFlag(ctx.argv, "gateway-url")
    });
    if (hasFlag(ctx.argv, "--plain", "--md")) {
        return { exitCode: 0, stdout: formatAnalysisMarkdown(report), stderr: "" };
    }
    return okJson(report);
}
async function handleInit(ctx) {
    const { formatInitPlain, initBenchProject } = await import("./rails.js");
    const result = initBenchProject({
        rootDir: ctx.rootDir,
        title: readFlag(ctx.argv, "title"),
        packageName: readFlag(ctx.argv, "package"),
        force: hasFlag(ctx.argv, "--force")
    });
    if (hasFlag(ctx.argv, "--plain")) {
        return { exitCode: 0, stdout: formatInitPlain(result), stderr: "" };
    }
    return okJson(result);
}
async function handleCheck(ctx) {
    const [{ loadBenchConfig }, { buildManifest }, { formatBenchCheckPlain, runBenchCheck }] = await Promise.all([import("./config.js"), import("./manifest.js"), import("./rails.js")]);
    const config = await loadBenchConfig(ctx.rootDir);
    const manifest = buildManifest({
        rootDir: ctx.rootDir,
        storyGlobs: config.stories,
        tokensManifest: ctx.tokensManifest ?? config.tokensManifest,
        compose: config.composed
    });
    const thresholdRaw = readFlag(ctx.argv, "duplicate-threshold");
    const duplicateThreshold = thresholdRaw ? Number(thresholdRaw) : undefined;
    const report = await runBenchCheck({
        rootDir: ctx.rootDir,
        config,
        manifest,
        docsDir: readFlag(ctx.argv, "docs-dir") ?? "docs",
        allowMissingDocs: hasFlag(ctx.argv, "--allow-missing"),
        duplicateThreshold: duplicateThreshold !== undefined && Number.isFinite(duplicateThreshold)
            ? duplicateThreshold
            : undefined,
        strictDuplicates: hasFlag(ctx.argv, "--strict-duplicates")
    });
    let verifyResult;
    let verifySummary;
    const plain = hasFlag(ctx.argv, "--plain");
    if (hasFlag(ctx.argv, "--verify", "--verify-all")) {
        const verifyFlag = hasFlag(ctx.argv, "--verify-all") ? "--all" : "--changed";
        const verifyArgs = ctx.argv.slice(1).filter((arg) => arg !== "--plain");
        verifyResult = await handleBrowserCommand("verify", ctx.rootDir, [
            "verify",
            verifyFlag,
            "--responsive",
            ...verifyArgs
        ]);
        try {
            const parsed = JSON.parse(verifyResult.stdout);
            if (parsed.data) {
                verifySummary = parsed.data;
            }
        }
        catch {
            // Leave verifySummary undefined if output was non-JSON
        }
    }
    const ok = report.ok && (verifyResult ? verifyResult.exitCode === 0 : true);
    if (plain) {
        const verifyNote = verifySummary
            ? `\n${formatVerifyBatchPlain(verifySummary, true)}`
            : verifyResult
                ? `\nVerify (${hasFlag(ctx.argv, "--verify-all") ? "all" : "changed"} --responsive): ${verifyResult.exitCode === 0 ? "PASSED" : "FAILED"}\n`
                : "";
        return {
            exitCode: ok ? 0 : 1,
            stdout: `${formatBenchCheckPlain(report)}${verifyNote}`,
            stderr: ""
        };
    }
    return {
        exitCode: ok ? 0 : 1,
        stdout: `${JSON.stringify({
            ok,
            data: {
                ...report,
                ...(verifyResult
                    ? {
                        verifyPassed: verifyResult.exitCode === 0,
                        ...(verifySummary ? { verify: verifySummary } : {})
                    }
                    : {})
            }
        }, null, 2)}\n`,
        stderr: ""
    };
}
const COMMAND_HANDLERS = new Map([
    ["init", handleInit],
    ["check", handleCheck],
    ["dev", handleDev],
    ["build", handleBuild],
    ["audit", handleAudit],
    ["graph", handleGraph],
    ["similar", handleSimilar],
    ["palette", handlePalette],
    ["analyze", handleAnalyze],
    ["agent-init", (ctx) => handleAgentInit(ctx.rootDir, ctx.argv)],
    ["new", handleNew],
    ["eval", handleEval],
    [
        "diff",
        async (ctx) => {
            const { diffAgainstGitBase } = await import("./diff.js");
            return okJson(diffAgainstGitBase(ctx.rootDir, readFlag(ctx.argv, "base") ?? "HEAD"));
        }
    ],
    ["changed", handleChanged],
    ["pixel-diff", (ctx) => handlePixelDiff(ctx.rootDir, ctx.argv)],
    ["batch", (ctx) => handleBatch(ctx.rootDir, ctx.argv)],
    [
        "mcp",
        async (ctx) => {
            const [{ loadBenchConfig }, { startStdioMcpServer }] = await Promise.all([
                import("./config.js"),
                import("./mcp/server.js")
            ]);
            const config = await loadBenchConfig(ctx.rootDir);
            await startStdioMcpServer({
                rootDir: ctx.rootDir,
                viewerUrl: readFlag(ctx.argv, "url"),
                storyGlobs: config.stories,
                tokensManifest: ctx.tokensManifest ?? config.tokensManifest,
                compose: config.composed
            });
            return { exitCode: 0, stdout: "", stderr: "" };
        }
    ],
    ["render", (ctx) => handleBrowserCommand("render", ctx.rootDir, ctx.argv)],
    ["inspect", (ctx) => handleBrowserCommand("inspect", ctx.rootDir, ctx.argv)],
    ["verify", (ctx) => handleBrowserCommand("verify", ctx.rootDir, ctx.argv)],
    ["list", (ctx) => handleManifestCommand(ctx.rootDir, ctx.tokensManifest, "list", ctx.argv)],
    ["search", (ctx) => handleManifestCommand(ctx.rootDir, ctx.tokensManifest, "search", ctx.argv)],
    ["show", (ctx) => handleManifestCommand(ctx.rootDir, ctx.tokensManifest, "show", ctx.argv)],
    ["docs", (ctx) => handleManifestCommand(ctx.rootDir, ctx.tokensManifest, "docs", ctx.argv)],
    ["check-docs", (ctx) => handleManifestCommand(ctx.rootDir, ctx.tokensManifest, "check-docs", ctx.argv)],
    ["snapshot", (ctx) => handleManifestCommand(ctx.rootDir, ctx.tokensManifest, "snapshot", ctx.argv)],
    ["manifest", (ctx) => handleManifestCommand(ctx.rootDir, ctx.tokensManifest, "manifest", ctx.argv)]
]);
export async function runCli(argv) {
    const command = argv[0];
    if (!command || command === "-h" || command === "--help") {
        return { exitCode: 0, stdout: `${ROOT_HELP}\n`, stderr: "" };
    }
    if (hasFlag(argv.slice(1), "-h", "--help")) {
        const help = getCommandHelp(command);
        return help
            ? { exitCode: 0, stdout: `${help}\n`, stderr: "" }
            : failJson({
                code: "UNKNOWN_COMMAND",
                message: `Unknown command: ${command}`,
                suggestions: ["Run `bench --help`."]
            });
    }
    const handler = COMMAND_HANDLERS.get(command);
    if (!handler) {
        return failJson({
            code: "UNKNOWN_COMMAND",
            message: `Unknown command: ${command}`,
            suggestions: ["Run `bench --help` to see all available commands."]
        });
    }
    return handler({
        rootDir: resolve(readFlag(argv, "root") ?? process.cwd()),
        tokensManifest: readFlag(argv, "tokens"),
        argv
    });
}
//# sourceMappingURL=cli-commands.js.map