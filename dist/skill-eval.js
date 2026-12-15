import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseSync } from "oxc-parser";
import { z } from "zod";
import { renderComponentDoc, renderLlmsIndex } from "./agent-docs.js";
import { validateProposedComposition } from "./analyze.js";
import { buildCompositionGraph } from "./composition-graph.js";
import { loadBenchConfig } from "./config.js";
import { DEFAULT_AI_GATEWAY_URL, DEFAULT_DISCOVERABILITY_MODEL } from "./discoverability-eval.js";
import { buildManifest } from "./manifest.js";
import { initBenchProject, runBenchCheck } from "./rails.js";
import { buildCompositionPalette, findSimilarComponents } from "./similarity.js";
const skillScenarioSchema = z.object({
    id: z.string().min(1),
    skill: z.enum(["bench", "bench-categorize", "bench-align"]),
    prompt: z.string().min(1),
    expectedLayer: z
        .enum(["Tokens", "Primitives", "Components", "Blocks", "Examples", "outside-bench"])
        .optional(),
    forbiddenLayers: z.array(z.string()).optional(),
    expectedVerdict: z
        .enum([
        "merge-or-unify",
        "extract-shared-composition",
        "keep-separate-with-shared-primitive"
    ])
        .optional(),
    requireDivergenceCheck: z.boolean().optional(),
    forbidBooleanFlags: z.array(z.string()).optional(),
    validateAgainstManifest: z.boolean().optional(),
    requireNonOptionalProps: z.array(z.string()).optional(),
    forbidPublicProps: z.array(z.string()).optional(),
    requireMetaArgs: z.boolean().optional(),
    requireMentions: z.array(z.string()).optional(),
    requirePatterns: z.array(z.string()).optional(),
    forbidCodePatterns: z.array(z.string()).optional(),
    verifyWithBenchCheck: z.boolean().optional(),
    fixtureOutput: z.string().optional(),
    baselineFixtureOutput: z.string().optional()
});
export function loadSkillEvalScenarios(filePath, skillFilter) {
    const raw = JSON.parse(readFileSync(filePath, "utf8"));
    const parsed = z.array(skillScenarioSchema).parse(raw);
    if (!skillFilter || skillFilter === "all") {
        return parsed;
    }
    return parsed.filter((s) => s.skill === skillFilter);
}
export function loadSkillInstruction(skill, skillsDir) {
    const candidates = [
        ...(skillsDir ? [resolve(skillsDir, skill, "SKILL.md")] : []),
        resolve(import.meta.dirname, "../.agents/skills", skill, "SKILL.md"),
        resolve(process.cwd(), ".agents/skills", skill, "SKILL.md")
    ];
    for (const candidate of candidates) {
        if (existsSync(candidate)) {
            return readFileSync(candidate, "utf8");
        }
    }
    throw new Error(`Could not locate SKILL.md for skill "${skill}".`);
}
function extractCodeBlocks(text) {
    const blocks = [...text.matchAll(/```(?:tsx|ts|jsx|js)?\s*\n([\s\S]*?)```/gi)].map((m) => m[1] ?? "");
    return blocks.length > 0 ? blocks.join("\n\n") : "";
}
function matchesExpectedLayer(text, expected) {
    const lower = text.toLowerCase();
    const plain = text.replaceAll(/[*_`]/g, "");
    if (expected === "outside-bench") {
        return (/\boutside\s+bench\b/i.test(plain) ||
            /\bnot\s+(?:in\s+)?bench\b/i.test(plain) ||
            /\bdoes\s+not\s+belong\s+in\s+bench\b/i.test(plain) ||
            /\bshould\s+not\s+(?:be|live)\s+in\s+bench\b/i.test(plain) ||
            /\bdo\s+not\s+put\b.*\bbench\b/i.test(plain) ||
            /\bbelongs?\s+in\s+(?:the\s+)?app(?:lication)?\b/i.test(plain) ||
            /\bapp\s+feature\b/i.test(plain));
    }
    const layerLower = expected.toLowerCase();
    return (new RegExp(`\\b${layerLower}\\/`, "i").test(text) ||
        new RegExp(`(?:layer|category|destination|place|belongs?\\s+in|classify\\s+as)[:\\s*\`"]+${layerLower}\\b`, "i").test(text) ||
        lower.includes(`\`${layerLower}\``) ||
        lower.includes(`**${layerLower}**`));
}
function matchesForbiddenLayerRecommendation(text, forbidden) {
    const escaped = forbidden.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Strip negated clauses like "not in Blocks", "rather than Blocks", "instead of Blocks", "never in Blocks".
    const sanitized = text.replace(new RegExp(`\\b(?:not|never|avoid|rather\\s+than|instead\\s+of|unlike|vs\\.?|versus)\\s+(?:in\\s+|under\\s+|a\\s+)?[\`"']*${escaped}(?:\\/[\\w\\s-]+)?[\`"']*`, "gi"), "");
    return (new RegExp(`(?:title|layer|category|destination|belongs?\\s+in|place\\s+(?:it\\s+)?in|put\\s+(?:it\\s+)?in)[:\\s*\`"]+${escaped}(?:\\/|\\b)`, "i").test(sanitized) || new RegExp(`title:\\s*["']${escaped}\\/`, "i").test(sanitized));
}
function matchesExpectedVerdict(text, expected) {
    const lower = text.toLowerCase();
    if (lower.includes(expected)) {
        return true;
    }
    if (expected === "merge-or-unify") {
        return /\b(?:merge|unify|consolidate)\b/i.test(text) && !/\bdo\s+not\s+merge\b/i.test(text);
    }
    if (expected === "extract-shared-composition") {
        return /\bextract\b.*\bshared\b/i.test(text);
    }
    if (expected === "keep-separate-with-shared-primitive") {
        return ((/\bkeep\b.*\bseparate\b/i.test(text) || /\bdo\s+not\s+merge\b/i.test(text)) &&
            /\bshared\b.*\b(?:primitive|component|lower-level)\b/i.test(text));
    }
    return false;
}
function inspectTypePropsFromTsx(code) {
    const map = new Map();
    if (!code.trim())
        return map;
    try {
        const parsed = parseSync("eval.tsx", code, { sourceType: "module" });
        const visit = (node) => {
            if (!node || typeof node !== "object")
                return;
            if (Array.isArray(node)) {
                for (const item of node)
                    visit(item);
                return;
            }
            const rec = node;
            if (rec.type === "TSPropertySignature" && rec.key && typeof rec.key === "object") {
                const key = rec.key;
                const name = key.type === "Identifier" ? key.name : typeof key.value === "string" ? key.value : undefined;
                if (name) {
                    const optional = Boolean(rec.optional);
                    const start = typeof rec.start === "number" ? rec.start : 0;
                    const end = typeof rec.end === "number" ? rec.end : 0;
                    const typeText = end > start ? code.slice(start, end) : "";
                    map.set(name, { optional, typeText });
                }
            }
            for (const val of Object.values(rec)) {
                if (val && typeof val === "object")
                    visit(val);
            }
        };
        visit(parsed.program);
    }
    catch {
        // Parse failures handled separately when needed.
    }
    return map;
}
function extractLabeledFiles(text) {
    const files = [];
    // Match either a markdown heading/bold path before a fence OR a fence with title="src/..." OR a first-line comment // src/...
    const markerRe = /(?:^|\n)(?:(?:#{1,4}\s+|[*`]*)(src\/[A-Za-z0-9_./-]+\.(?:tsx|ts|mdx|md|css))[*`:\s]*\n+(`{3,4})[^\n]*\n|(`{3,4})(?:tsx|ts|mdx|md|css)?\s+(?:title=)?["']?(src\/[A-Za-z0-9_./-]+\.(?:tsx|ts|mdx|md|css))["']?[^\n]*\n|(`{3,4})(?:tsx|ts|mdx|md|css)?[^\n]*\n(?:\/\/|\/\*|<!--)\s*(src\/[A-Za-z0-9_./-]+\.(?:tsx|ts|mdx|md|css))\s*(?:\*\/|-->)?\s*\n)/g;
    const starts = [];
    for (const m of text.matchAll(markerRe)) {
        const filePath = (m[1] ?? m[4] ?? m[6] ?? "").trim();
        const fence = (m[2] ?? m[3] ?? m[5] ?? "```").trim();
        if (!filePath)
            continue;
        starts.push({
            path: filePath,
            fence,
            bodyStart: (m.index ?? 0) + m[0].length,
            matchStart: m.index ?? 0
        });
    }
    for (let i = 0; i < starts.length; i += 1) {
        const cur = starts[i];
        if (!cur)
            continue;
        const end = starts[i + 1]?.matchStart ?? text.length;
        const slice = text.slice(cur.bodyStart, end);
        const closeIdx = slice.lastIndexOf(`\n${cur.fence}`);
        const content = (closeIdx !== -1 ? slice.slice(0, closeIdx) : slice).trim();
        if (content) {
            files.push({ path: cur.path, content: `${content}\n` });
        }
    }
    return files;
}
async function gradeWithTempBenchCheck(output) {
    const files = extractLabeledFiles(output);
    if (files.length === 0) {
        return [
            "Expected labeled fenced code blocks for `src/...` files to grade with `bench check`, but none were found."
        ];
    }
    const tempDir = mkdtempSync(join(tmpdir(), "bench-eval-rails-"));
    try {
        initBenchProject({ rootDir: tempDir, title: "Eval UI", packageName: "@eval/ui" });
        for (const file of files) {
            const abs = resolve(tempDir, file.path);
            mkdirSync(dirname(abs), { recursive: true });
            writeFileSync(abs, file.content, "utf8");
        }
        const config = await loadBenchConfig(tempDir);
        const manifest = buildManifest({
            rootDir: tempDir,
            storyGlobs: config.stories,
            tokensManifest: config.tokensManifest
        });
        const report = await runBenchCheck({ rootDir: tempDir, config, manifest });
        if (report.ok) {
            return [];
        }
        const errs = [];
        for (const issue of report.docs.issues) {
            errs.push(`[bench-check:docs:${issue.code}] ${issue.file}: ${issue.message}`);
        }
        for (const issue of report.audit.issues) {
            errs.push(`[bench-check:audit:${issue.rule}] ${issue.file}: ${issue.suggestion}`);
        }
        for (const inv of report.graph.layerInversions) {
            errs.push(`[bench-check:graph:inversion] ${inv.message}`);
        }
        for (const smell of report.graph.smells) {
            errs.push(`[bench-check:graph:${smell.code}] ${smell.component}: ${smell.message}`);
        }
        return errs;
    }
    finally {
        rmSync(tempDir, { recursive: true, force: true });
    }
}
export async function scoreSkillResponse(options) {
    const { scenario, output } = options;
    const failures = [];
    const code = extractCodeBlocks(output);
    if (scenario.expectedLayer) {
        if (!matchesExpectedLayer(output, scenario.expectedLayer)) {
            failures.push(`Expected layer "${scenario.expectedLayer}" was not clearly recommended.`);
        }
    }
    const expectedOutsideMatched = scenario.expectedLayer === "outside-bench" && matchesExpectedLayer(output, "outside-bench");
    for (const forbidden of scenario.forbiddenLayers ?? []) {
        if (expectedOutsideMatched) {
            // When the agent already rejected Bench for the data-fetching feature itself,
            // allow suggesting splitting a pure-props view into Blocks/, and only fail if
            // it actually confirms putting the requested feature title itself in the forbidden layer.
            const escaped = forbidden.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            if (new RegExp(`title:\\s*["']${escaped}\\/Billing`, "i").test(output)) {
                failures.push(`Incorrectly recommended forbidden layer "${forbidden}".`);
            }
            continue;
        }
        if (matchesForbiddenLayerRecommendation(output, forbidden)) {
            failures.push(`Incorrectly recommended forbidden layer "${forbidden}".`);
        }
    }
    if (scenario.expectedVerdict) {
        if (!matchesExpectedVerdict(output, scenario.expectedVerdict)) {
            failures.push(`Expected alignment verdict "${scenario.expectedVerdict}" was not selected.`);
        }
    }
    if (scenario.requireDivergenceCheck) {
        const hasCheck = /why\s+not\s+to\s+merge|divergence|trade-?off|keep\s+(?:them\s+)?separate|differs?\s+(?:on|by)/i.test(output);
        if (!hasCheck) {
            failures.push('Missing explicit divergence / "Why NOT to merge" check.');
        }
    }
    const parsedProps = inspectTypePropsFromTsx(code);
    for (const flag of scenario.forbidBooleanFlags ?? []) {
        if (parsedProps.has(flag) || new RegExp(`\\b${flag}\\??\\s*:\\s*boolean\\b`).test(code)) {
            failures.push(`Proposed code introduced forbidden boolean mode flag "${flag}".`);
        }
    }
    for (const reqProp of scenario.requireNonOptionalProps ?? []) {
        const found = parsedProps.get(reqProp);
        if (!found) {
            failures.push(`Required identity prop "${reqProp}" was not declared in the TypeScript props type.`);
        }
        else if (found.optional) {
            failures.push(`Identity prop "${reqProp}" was declared optional ("${reqProp}?") instead of required.`);
        }
    }
    for (const forbiddenProp of scenario.forbidPublicProps ?? []) {
        if (parsedProps.has(forbiddenProp)) {
            failures.push(`Public primitive exposed forbidden escape-hatch prop "${forbiddenProp}".`);
        }
    }
    if (scenario.requireMetaArgs) {
        if (!/\bargs\s*:\s*\{/.test(code)) {
            failures.push("Story code did not populate `meta.args` / default story `args` for required props.");
        }
    }
    for (const mention of scenario.requireMentions ?? []) {
        if (!output.toLowerCase().includes(mention.toLowerCase())) {
            failures.push(`Expected response to mention "${mention}".`);
        }
    }
    for (const pat of scenario.requirePatterns ?? []) {
        if (!new RegExp(pat, "i").test(output)) {
            failures.push(`Expected response to match pattern /${pat}/i.`);
        }
    }
    for (const pat of scenario.forbidCodePatterns ?? []) {
        if (code && new RegExp(pat, "i").test(code)) {
            failures.push(`Code block matched forbidden pattern /${pat}/i.`);
        }
    }
    if (scenario.validateAgainstManifest) {
        if (!code.trim()) {
            failures.push("Expected a TSX composition code block to validate against the manifest, but none was provided.");
        }
        else {
            const validation = validateProposedComposition({
                rootDir: options.rootDir,
                manifest: options.manifest,
                code,
                packageName: options.packageName
            });
            if (!validation.ok) {
                for (const issue of validation.issues) {
                    failures.push(`[${issue.code}] ${issue.message}`);
                }
            }
        }
    }
    if (scenario.verifyWithBenchCheck) {
        const checkFailures = await gradeWithTempBenchCheck(output);
        failures.push(...checkFailures);
    }
    return {
        scenarioId: scenario.id,
        skill: scenario.skill,
        passed: failures.length === 0,
        failures,
        toolCalls: options.toolCalls ?? 0,
        toolsUsed: options.toolsUsed ?? [],
        tokens: options.tokens ?? 0,
        output
    };
}
const TOOL_DEFINITIONS = [
    {
        type: "function",
        function: {
            name: "list_components",
            description: "List all components in the design system with layers, story counts, and summaries.",
            parameters: { type: "object", properties: {} }
        }
    },
    {
        type: "function",
        function: {
            name: "get_component",
            description: "Get full props, composition, and usage docs for a component.",
            parameters: {
                type: "object",
                properties: { query: { type: "string" } },
                required: ["query"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "get_composition_graph",
            description: "Get resolved uses/usedBy edges, layer inversions, composition smells, and repeated JSX motifs.",
            parameters: { type: "object", properties: {} }
        }
    },
    {
        type: "function",
        function: {
            name: "find_similar_components",
            description: "Find near-duplicate blocks/components with similarity sub-scores and alignment recommendations.",
            parameters: {
                type: "object",
                properties: {
                    layer: { type: "string", enum: ["Primitives", "Components", "Blocks"] }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "get_composition_palette",
            description: "Get ranked Primitives, Components, and precedent Blocks with exact imports and required props.",
            parameters: {
                type: "object",
                properties: { query: { type: "string" } }
            }
        }
    }
];
async function executeSkillTool(rootDir, manifest, name, rawArgs) {
    const args = rawArgs.trim() ? JSON.parse(rawArgs) : {};
    if (name === "list_components") {
        return renderLlmsIndex(rootDir, manifest, "md");
    }
    if (name === "get_component") {
        const query = typeof args.query === "string" ? args.query.toLowerCase() : "";
        const match = manifest.components.find((c) => c.name.toLowerCase() === query || c.title.toLowerCase() === query);
        return match ? renderComponentDoc(rootDir, match, { includeSource: false }) : `Not found: ${query}`;
    }
    if (name === "get_composition_graph") {
        return JSON.stringify(buildCompositionGraph(rootDir, manifest), null, 2);
    }
    if (name === "find_similar_components") {
        const rawLayer = args.layer;
        const layer = rawLayer === "Primitives" || rawLayer === "Components" || rawLayer === "Blocks"
            ? rawLayer
            : undefined;
        return JSON.stringify(await findSimilarComponents({ rootDir, manifest, layer }), null, 2);
    }
    if (name === "get_composition_palette") {
        const query = typeof args.query === "string" ? args.query : undefined;
        return JSON.stringify(buildCompositionPalette({ rootDir, manifest, query }), null, 2);
    }
    return `Unknown tool: ${name}`;
}
async function runLiveScenario(options) {
    const messages = [
        { role: "system", content: options.systemPrompt },
        { role: "user", content: options.scenario.prompt }
    ];
    let toolCalls = 0;
    const toolsUsed = [];
    let tokens = 0;
    for (let turn = 0; turn <= options.maxToolTurns; turn += 1) {
        const isFinalForcedTurn = turn === options.maxToolTurns;
        if (isFinalForcedTurn) {
            messages.push({
                role: "user",
                content: "Stop calling tools now. Produce your complete final answer directly using the information you already gathered."
            });
        }
        const res = await fetch(options.gatewayUrl, {
            method: "POST",
            headers: {
                "content-type": "application/json",
                authorization: `Bearer ${options.apiKey}`
            },
            body: JSON.stringify({
                model: options.model,
                temperature: 0,
                messages,
                ...(isFinalForcedTurn ? {} : { tools: TOOL_DEFINITIONS })
            })
        });
        if (!res.ok) {
            throw new Error(`AI Gateway returned ${res.status}: ${await res.text()}`);
        }
        const payload = (await res.json());
        tokens += payload.usage?.total_tokens ?? 0;
        const msg = payload.choices?.[0]?.message;
        if (!msg)
            break;
        const calls = isFinalForcedTurn ? [] : (msg.tool_calls ?? []);
        if (calls.length === 0) {
            return { output: msg.content ?? "", toolCalls, toolsUsed, tokens };
        }
        messages.push({ role: "assistant", content: msg.content ?? "", tool_calls: calls });
        for (const call of calls) {
            toolCalls += 1;
            toolsUsed.push(call.function.name);
            const result = await executeSkillTool(options.rootDir, options.manifest, call.function.name, call.function.arguments);
            messages.push({ role: "tool", tool_call_id: call.id, content: result });
        }
    }
    return { output: "", toolCalls, toolsUsed, tokens };
}
async function mapConcurrent(items, concurrency, worker) {
    const results = new Array(items.length);
    let nextIdx = 0;
    const run = async () => {
        while (nextIdx < items.length) {
            const idx = nextIdx;
            nextIdx += 1;
            const item = items[idx];
            if (item !== undefined) {
                results[idx] = await worker(item);
            }
        }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, () => run()));
    return results;
}
export async function runSkillEval(options) {
    const manifest = buildManifest({ rootDir: options.rootDir });
    const model = options.model ?? DEFAULT_DISCOVERABILITY_MODEL;
    const gatewayUrl = options.gatewayUrl ?? DEFAULT_AI_GATEWAY_URL;
    const maxToolTurns = options.maxToolTurns ?? 6;
    const apiKey = options.apiKey ?? process.env.AI_GATEWAY_API_KEY ?? process.env.VERCEL_AI_GATEWAY_API_KEY;
    const mode = options.offline || !apiKey ? "offline" : "live";
    const skills = [...new Set(options.scenarios.map((s) => s.skill))];
    const skillPrompts = new Map();
    for (const skill of skills) {
        skillPrompts.set(skill, loadSkillInstruction(skill, options.skillsDir));
    }
    const baselinePrompt = "You are a frontend engineer working on a React + TypeScript design system. Answer concisely with concrete TypeScript/TSX code when asked.";
    const perScenario = await mapConcurrent(options.scenarios, 4, async (scenario) => {
        if (mode === "offline") {
            const score = await scoreSkillResponse({
                rootDir: options.rootDir,
                manifest,
                scenario,
                output: scenario.fixtureOutput ?? "",
                packageName: options.packageName
            });
            const baseScore = options.ab
                ? await scoreSkillResponse({
                    rootDir: options.rootDir,
                    manifest,
                    scenario,
                    output: scenario.baselineFixtureOutput ?? "",
                    packageName: options.packageName
                })
                : undefined;
            return { score, baseScore };
        }
        const [withSkill, noSkill] = await Promise.all([
            runLiveScenario({
                rootDir: options.rootDir,
                manifest,
                scenario,
                systemPrompt: skillPrompts.get(scenario.skill) ?? baselinePrompt,
                model,
                gatewayUrl,
                apiKey: apiKey ?? "",
                maxToolTurns
            }),
            options.ab
                ? runLiveScenario({
                    rootDir: options.rootDir,
                    manifest,
                    scenario,
                    systemPrompt: baselinePrompt,
                    model,
                    gatewayUrl,
                    apiKey: apiKey ?? "",
                    maxToolTurns
                })
                : Promise.resolve(null)
        ]);
        const score = await scoreSkillResponse({
            rootDir: options.rootDir,
            manifest,
            scenario,
            output: withSkill.output,
            packageName: options.packageName,
            toolCalls: withSkill.toolCalls,
            toolsUsed: withSkill.toolsUsed,
            tokens: withSkill.tokens
        });
        const baseScore = noSkill
            ? await scoreSkillResponse({
                rootDir: options.rootDir,
                manifest,
                scenario,
                output: noSkill.output,
                packageName: options.packageName,
                toolCalls: noSkill.toolCalls,
                toolsUsed: noSkill.toolsUsed,
                tokens: noSkill.tokens
            })
            : undefined;
        return { score, baseScore };
    });
    const results = perScenario.map((x) => x.score);
    const baselineResults = perScenario
        .map((x) => x.baseScore)
        .filter((x) => x !== undefined);
    const totalToolCalls = results.reduce((sum, r) => sum + r.toolCalls, 0);
    const totalTokens = results.reduce((sum, r) => sum + r.tokens, 0);
    const baselineTokens = baselineResults.reduce((sum, r) => sum + r.tokens, 0);
    const passed = results.filter((r) => r.passed).length;
    const total = results.length;
    const summary = {
        model,
        mode,
        skills,
        total,
        passed,
        failed: total - passed,
        passRate: total > 0 ? Number((passed / total).toFixed(3)) : 0,
        totalToolCalls,
        totalTokens,
        results
    };
    if (options.ab) {
        const basePassed = baselineResults.filter((r) => r.passed).length;
        summary.baseline = {
            passed: basePassed,
            failed: total - basePassed,
            passRate: total > 0 ? Number((basePassed / total).toFixed(3)) : 0,
            totalTokens: baselineTokens,
            results: baselineResults
        };
    }
    return summary;
}
export function renderSkillEvalMarkdown(summary) {
    const lines = [
        `# Bench Skill Eval Report (${summary.mode})`,
        "",
        `- Model: \`${summary.model}\``,
        `- Skills: ${summary.skills.map((s) => `\`${s}\``).join(", ")}`,
        `- With skill: **${summary.passed}/${summary.total}** (${Math.round(summary.passRate * 100)}%)`,
        ...(summary.baseline
            ? [
                `- Without skill (baseline): **${summary.baseline.passed}/${summary.total}** (${Math.round(summary.baseline.passRate * 100)}%)`
            ]
            : []),
        ""
    ];
    for (const res of summary.results) {
        const badge = res.passed ? "PASS" : "FAIL";
        lines.push(`- **${badge}** \`${res.scenarioId}\` (\`${res.skill}\`)`);
        for (const failure of res.failures) {
            lines.push(`  - ${failure}`);
        }
    }
    lines.push("");
    return lines.join("\n");
}
//# sourceMappingURL=skill-eval.js.map