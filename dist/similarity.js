import { extractComponentSurface } from "./agent-docs.js";
import { fastHash64 } from "./bun-native.js";
import { buildCompositionGraph } from "./composition-graph.js";
import { slugify } from "./manifest.js";
const UNIVERSAL_PROPS = new Set([
    "className",
    "style",
    "id",
    "key",
    "ref",
    "children",
    "tabIndex",
    "role",
    "slot"
]);
const PROP_SYNONYM_MAP = {
    heading: "title",
    header: "title",
    label: "title",
    caption: "description",
    subtitle: "description",
    subtext: "description",
    isopen: "open",
    isdisabled: "disabled",
    isloading: "loading",
    isactive: "active",
    isselected: "selected",
    ondismiss: "onclose",
    oncancel: "onclose",
    onpress: "onclick",
    onaction: "onclick"
};
function normalizePropName(name) {
    const lower = name.toLowerCase();
    return PROP_SYNONYM_MAP[lower] ?? lower;
}
function propKindFor(prop) {
    const type = prop.type.trim();
    if (/^on[A-Z]/.test(prop.name) || /=>/.test(type)) {
        return "callback";
    }
    if (/\b(?:ReactNode|ReactElement)\b/.test(type)) {
        return "slot";
    }
    if (/\bboolean\b/.test(type)) {
        return "boolean";
    }
    if (type.includes("|") && /["']/.test(type)) {
        return "union";
    }
    return "primitive";
}
function extractPropFeatures(props) {
    const features = new Set();
    for (const prop of props) {
        if (UNIVERSAL_PROPS.has(prop.name) || prop.name.startsWith("aria-") || prop.name.startsWith("data-")) {
            continue;
        }
        const norm = normalizePropName(prop.name);
        const kind = propKindFor(prop);
        features.add(`p:${norm}`);
        features.add(`pk:${norm}:${kind}`);
    }
    return features;
}
function fnv1a(input) {
    return fastHash64(input);
}
/**
 * Weisfeiler-Lehman (h = 2) subtree label histogram over a component's normalized JSX skeleton.
 */
function computeWlHistogram(roots, rounds = 2) {
    const counts = new Map();
    const bump = (label) => {
        counts.set(label, (counts.get(label) ?? 0) + 1);
    };
    const allNodes = [];
    const collect = (node) => {
        allNodes.push(node);
        for (const child of node.children) {
            collect(child);
        }
    };
    for (const root of roots) {
        collect(root);
    }
    if (allNodes.length === 0) {
        return counts;
    }
    let labels = new Map();
    for (const node of allNodes) {
        const base = `${node.canonical}${node.slot ? `#${node.slot}` : ""}${node.role ? `@${node.role}` : ""}`;
        labels.set(node, base);
        bump(`w0:${base}`);
    }
    for (let round = 1; round <= rounds; round += 1) {
        const nextLabels = new Map();
        for (const node of allNodes) {
            const selfLabel = labels.get(node) ?? node.canonical;
            const childLabels = node.children
                .map((c) => labels.get(c) ?? c.canonical)
                .toSorted()
                .join(",");
            const combined = fnv1a(`${selfLabel}|[${childLabels}]`);
            nextLabels.set(node, combined);
            bump(`w${round}:${combined}`);
        }
        labels = nextLabels;
    }
    return counts;
}
function computeIdfWeights(docs) {
    const df = new Map();
    for (const doc of docs) {
        for (const key of doc.keys()) {
            df.set(key, (df.get(key) ?? 0) + 1);
        }
    }
    const n = Math.max(1, docs.length);
    const idf = new Map();
    for (const [key, freq] of df.entries()) {
        idf.set(key, Math.log((n + 1) / (freq + 1)) + 1);
    }
    return idf;
}
function weightedCosine(a, b, idf) {
    if (a.size === 0 || b.size === 0) {
        return 0;
    }
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (const [key, valA] of a.entries()) {
        const w = idf.get(key) ?? 1;
        const wa = valA * w;
        normA += wa * wa;
        const valB = b.get(key);
        if (valB !== undefined) {
            dot += wa * (valB * w);
        }
    }
    for (const [key, valB] of b.entries()) {
        const w = idf.get(key) ?? 1;
        const wb = valB * w;
        normB += wb * wb;
    }
    const denom = Math.sqrt(normA) * Math.sqrt(normB);
    return denom > 0 ? Number((dot / denom).toFixed(3)) : 0;
}
function setToUnitMap(set) {
    const map = new Map();
    for (const item of set) {
        map.set(item, 1);
    }
    return map;
}
function tverskySubsumption(a, b) {
    if (a.size === 0 || b.size === 0) {
        return 0;
    }
    let inter = 0;
    for (const item of a) {
        if (b.has(item))
            inter += 1;
    }
    const onlyA = a.size - inter;
    const onlyB = b.size - inter;
    const tAB = inter / (inter + 0.8 * onlyA + 0.2 * onlyB);
    const tBA = inter / (inter + 0.2 * onlyA + 0.8 * onlyB);
    return Number(Math.max(tAB, tBA).toFixed(3));
}
function buildStyleFeatureSet(node) {
    const set = new Set();
    for (const v of node.style.cssVariables)
        set.add(`var:${v}`);
    for (const s of node.style.dataSlots)
        set.add(`slot:${s}`);
    for (const d of node.style.dataAttributes)
        set.add(`attr:${d}`);
    for (const c of node.style.classTokens)
        set.add(`cls:${c}`);
    for (const u of node.style.uiSdkPrimitives)
        set.add(`uisdk:${u}`);
    return set;
}
function minePropClusters(nodes, entryById) {
    const propOwners = new Map();
    for (const node of nodes) {
        if (node.layer === "Tokens" || node.layer === "Examples")
            continue;
        const entry = entryById.get(node.id);
        if (!entry)
            continue;
        const seen = new Set();
        for (const prop of entry.props) {
            if (UNIVERSAL_PROPS.has(prop.name) || prop.name.startsWith("aria-") || prop.name.startsWith("data-")) {
                continue;
            }
            const norm = normalizePropName(prop.name);
            if (!seen.has(norm)) {
                seen.add(norm);
                const list = propOwners.get(norm) ?? [];
                list.push(node);
                propOwners.set(norm, list);
            }
        }
    }
    // Group props by identical or strongly overlapping component owner sets (support >= 2, size >= 3).
    const byOwnerKey = new Map();
    for (const [prop, owners] of propOwners.entries()) {
        if (owners.length < 2)
            continue;
        // Ignore boilerplate props present on > 60% of all components.
        if (nodes.length >= 5 && owners.length / nodes.length > 0.6)
            continue;
        const key = owners.map((o) => o.id).toSorted().join("|");
        const bucket = byOwnerKey.get(key) ?? { props: [], owners };
        bucket.props.push(prop);
        byOwnerKey.set(key, bucket);
    }
    const clusters = [];
    for (const { props, owners } of byOwnerKey.values()) {
        if (props.length < 3)
            continue;
        clusters.push({
            props: props.toSorted(),
            components: owners.map((o) => ({ id: o.id, name: o.name, title: o.title, layer: o.layer }))
        });
    }
    return clusters.toSorted((a, b) => b.components.length - a.components.length || b.props.length - a.props.length);
}
function normalizeAriaSnapshot(aria) {
    const lines = aria
        .split(/\r?\n/)
        .map((line) => {
        const indent = /^(\s*)/.exec(line)?.[1]?.length ?? 0;
        // Strip quoted accessible names & literal text, keep structural ARIA roles and states.
        const cleaned = line
            .trim()
            .replace(/"[^"]*"/g, "")
            .replace(/:\s*[^[\]]+$/, "")
            .replace(/\s+/g, " ")
            .trim();
        return cleaned ? `${Math.floor(indent / 2)}:${cleaned}` : "";
    })
        .filter(Boolean);
    // Collapse consecutive repeated sibling lines (e.g., listitem x 7 -> listitem+).
    const collapsed = [];
    for (const line of lines) {
        if (collapsed.at(-1) === line || collapsed.at(-1) === `${line}+`) {
            collapsed[collapsed.length - 1] = `${line}+`;
        }
        else {
            collapsed.push(line);
        }
    }
    return collapsed;
}
function ariaTreeSimilarity(aLines, bLines) {
    if (aLines.length === 0 || bLines.length === 0)
        return 0;
    const setA = new Set(aLines);
    const setB = new Set(bLines);
    let inter = 0;
    for (const item of setA) {
        if (setB.has(item))
            inter += 1;
    }
    const union = setA.size + setB.size - inter;
    return union > 0 ? Number((inter / union).toFixed(3)) : 0;
}
async function computeDHashFromBase64(base64Png) {
    const { default: sharp } = await import("sharp");
    const raw = await sharp(Buffer.from(base64Png, "base64"))
        .greyscale()
        .resize(9, 8, { fit: "fill" })
        .raw()
        .toBuffer();
    let bits = 0n;
    let bitIdx = 0n;
    for (let y = 0; y < 8; y += 1) {
        for (let x = 0; x < 8; x += 1) {
            const left = raw[y * 9 + x] ?? 0;
            const right = raw[y * 9 + x + 1] ?? 0;
            if (left > right) {
                bits |= 1n << bitIdx;
            }
            bitIdx += 1n;
        }
    }
    return bits;
}
function dHashSimilarity(a, b) {
    let xor = a ^ b;
    let dist = 0;
    while (xor > 0n) {
        dist += Number(xor & 1n);
        xor >>= 1n;
    }
    return Number(((64 - dist) / 64).toFixed(3));
}
const GENERIC_LAYOUT_AND_ATOM_TAGS = new Set([
    "Box",
    "Stack",
    "VStack",
    "HStack",
    "Inline",
    "Flex",
    "Grid",
    "Surface",
    "Container",
    "Section",
    "Spacer",
    "Divider",
    "Text",
    "Heading",
    "Label",
    "Icon",
    "Button",
    "IconButton",
    "Link",
    "Badge",
    "Chip",
    "Avatar",
    "Spinner",
    "Fragment",
    "Cond",
    "Map"
]);
function collectOuterShellTags(nodes, depth = 0, out = new Set()) {
    if (depth > 1)
        return out;
    for (const node of nodes) {
        if (/^[A-Z]/.test(node.tag) && !GENERIC_LAYOUT_AND_ATOM_TAGS.has(node.tag)) {
            out.add(node.tag);
        }
        collectOuterShellTags(node.children, depth + 1, out);
    }
    return out;
}
function findSharedShellTags(nodeA, nodeB) {
    const shellsA = collectOuterShellTags(nodeA.skeleton);
    const shellsB = collectOuterShellTags(nodeB.skeleton);
    return [...shellsA].filter((tag) => shellsB.has(tag)).toSorted();
}
function classifyRecommendation(nodeA, nodeB, onlyInAProps, onlyInBProps, combinedScore, sharedShells) {
    const divergingPropCount = onlyInAProps.length + onlyInBProps.length;
    if (sharedShells.length > 0 && divergingPropCount >= 2) {
        return {
            recommendation: "already-aligned",
            rationale: `${nodeA.name} and ${nodeB.name} already compose the shared shell ${sharedShells.map((s) => `<${s}>`).join(", ")} while keeping distinct domain contracts (${divergingPropCount} differing props). No further extraction needed.`
        };
    }
    if (combinedScore >= 0.8 && divergingPropCount <= 3) {
        return {
            recommendation: "merge-or-unify",
            rationale: `${nodeA.name} and ${nodeB.name} share nearly identical structure and prop contracts (${divergingPropCount} differing props). Unifying them or aliasing one onto the other avoids duplicate maintenance without adding mode-flag bloat.`
        };
    }
    if (divergingPropCount >= 5) {
        return {
            recommendation: "keep-separate-with-shared-primitive",
            rationale: `${nodeA.name} and ${nodeB.name} share structural layout but diverge on ${divergingPropCount} props. Merging them directly would create boolean/mode-flag bloat; keep both blocks separate and extract their shared inner composition as a lower-level Component/Primitive.`
        };
    }
    return {
        recommendation: "extract-shared-composition",
        rationale: `${nodeA.name} and ${nodeB.name} share significant JSX/token overlap with a small set of diverging props (${divergingPropCount}). Extract a composable base component with explicit slots/children and compose both blocks on top of it.`
    };
}
export async function findSimilarComponents(options) {
    const graph = options.graph ?? buildCompositionGraph(options.rootDir, options.manifest);
    const entryById = new Map(options.manifest.components.map((c) => [slugify(c.title), c]));
    const minScore = options.minScore ?? 0.45;
    const limit = options.limit ?? 20;
    const eligible = graph.nodes.filter((node) => {
        if (node.layer === "Tokens" || node.layer === "Examples")
            return false;
        if (options.layer && node.layer !== options.layer)
            return false;
        return true;
    });
    const wlMaps = eligible.map((node) => computeWlHistogram(node.skeleton, 2));
    const wlIdf = computeIdfWeights(wlMaps);
    const propSets = eligible.map((node) => {
        const entry = entryById.get(node.id);
        return extractPropFeatures(entry?.props ?? []);
    });
    const propMaps = propSets.map(setToUnitMap);
    const propIdf = computeIdfWeights(propMaps);
    const styleSets = eligible.map(buildStyleFeatureSet);
    const styleMaps = styleSets.map(setToUnitMap);
    const styleIdf = computeIdfWeights(styleMaps);
    // Optional runtime ARIA + visual dHash capture for canonical stories.
    const runtimeSignals = new Map();
    let runtimeEvaluated = false;
    if (options.runtime && eligible.length >= 2) {
        const [{ startEphemeralViewerServer }, { ViewerBrowserPool }] = await Promise.all([
            import("./ephemeral-server.js"),
            import("./mcp/browser.js")
        ]);
        const ephemeral = options.viewerUrl ? null : await startEphemeralViewerServer(options.rootDir);
        const viewerUrl = options.viewerUrl ?? ephemeral?.url ?? "";
        const pool = new ViewerBrowserPool();
        try {
            for (const node of eligible) {
                const entry = entryById.get(node.id);
                const firstStory = entry?.stories[0];
                if (!firstStory)
                    continue;
                const rendered = await pool.renderStory({
                    viewerUrl,
                    storyId: firstStory.id,
                    theme: "light",
                    includeAria: true,
                    includeScreenshot: true,
                    crop: "component",
                    scale: 1
                });
                const aria = rendered.ariaSnapshot ? normalizeAriaSnapshot(rendered.ariaSnapshot) : [];
                const dHash = rendered.screenshotBase64
                    ? await computeDHashFromBase64(rendered.screenshotBase64)
                    : undefined;
                runtimeSignals.set(node.id, { aria, dHash });
            }
            runtimeEvaluated = true;
        }
        finally {
            await pool.close();
            if (ephemeral) {
                await ephemeral.close();
            }
        }
    }
    const pairs = [];
    for (let i = 0; i < eligible.length; i += 1) {
        const nodeA = eligible[i];
        const wlA = wlMaps[i];
        const propSetA = propSets[i];
        const propMapA = propMaps[i];
        const styleSetA = styleSets[i];
        const styleMapA = styleMaps[i];
        if (!nodeA || !wlA || !propSetA || !propMapA || !styleSetA || !styleMapA)
            continue;
        for (let j = i + 1; j < eligible.length; j += 1) {
            const nodeB = eligible[j];
            const wlB = wlMaps[j];
            const propSetB = propSets[j];
            const propMapB = propMaps[j];
            const styleSetB = styleSets[j];
            const styleMapB = styleMaps[j];
            if (!nodeB || !wlB || !propSetB || !propMapB || !styleSetB || !styleMapB)
                continue;
            const wlJsx = weightedCosine(wlA, wlB, wlIdf);
            const props = weightedCosine(propMapA, propMapB, propIdf);
            const styleTokens = weightedCosine(styleMapA, styleMapB, styleIdf);
            const subsumption = tverskySubsumption(propSetA, propSetB);
            const rtA = runtimeSignals.get(nodeA.id);
            const rtB = runtimeSignals.get(nodeB.id);
            const aria = rtA && rtB ? ariaTreeSimilarity(rtA.aria, rtB.aria) : undefined;
            const visual = rtA?.dHash !== undefined && rtB?.dHash !== undefined
                ? dHashSimilarity(rtA.dHash, rtB.dHash)
                : undefined;
            const staticScore = 0.5 * wlJsx + 0.25 * props + 0.25 * styleTokens;
            const combinedScore = aria !== undefined && visual !== undefined
                ? Number((0.45 * staticScore + 0.3 * aria + 0.25 * visual).toFixed(3))
                : Number(staticScore.toFixed(3));
            // Rank-fusion: keep pairs with strong static OR strong runtime/visual similarity.
            const passesRuntimeFusion = (aria !== undefined && aria >= 0.7) || (visual !== undefined && visual >= 0.85);
            if (combinedScore < minScore && !passesRuntimeFusion) {
                continue;
            }
            const entryA = entryById.get(nodeA.id);
            const entryB = entryById.get(nodeB.id);
            const namesA = new Set((entryA?.props ?? []).map((p) => p.name).filter((n) => !UNIVERSAL_PROPS.has(n)));
            const namesB = new Set((entryB?.props ?? []).map((p) => p.name).filter((n) => !UNIVERSAL_PROPS.has(n)));
            const sharedProps = [...namesA].filter((n) => namesB.has(n)).toSorted();
            const onlyInAProps = [...namesA].filter((n) => !namesB.has(n)).toSorted();
            const onlyInBProps = [...namesB].filter((n) => !namesA.has(n)).toSorted();
            const usesB = new Set(nodeB.uses);
            const sharedDependencies = nodeA.uses.filter((dep) => usesB.has(dep));
            const tokensB = new Set(nodeB.style.cssVariables);
            const sharedTokens = nodeA.style.cssVariables.filter((tok) => tokensB.has(tok));
            const sharedShells = findSharedShellTags(nodeA, nodeB);
            const { recommendation, rationale } = classifyRecommendation(nodeA, nodeB, onlyInAProps, onlyInBProps, combinedScore, sharedShells);
            pairs.push({
                a: {
                    id: nodeA.id,
                    name: nodeA.name,
                    title: nodeA.title,
                    layer: nodeA.layer,
                    file: nodeA.componentFile ?? nodeA.storyFile
                },
                b: {
                    id: nodeB.id,
                    name: nodeB.name,
                    title: nodeB.title,
                    layer: nodeB.layer,
                    file: nodeB.componentFile ?? nodeB.storyFile
                },
                combinedScore,
                scores: {
                    wlJsx,
                    props,
                    styleTokens,
                    subsumption,
                    ...(aria !== undefined ? { aria } : {}),
                    ...(visual !== undefined ? { visual } : {})
                },
                sharedDependencies,
                sharedProps,
                onlyInAProps,
                onlyInBProps,
                sharedTokens,
                ...(sharedShells.length > 0 ? { sharedShells } : {}),
                recommendation,
                rationale
            });
        }
    }
    pairs.sort((x, y) => y.combinedScore - x.combinedScore);
    return {
        rootDir: options.rootDir,
        totalComponents: eligible.length,
        candidatePairs: pairs.slice(0, limit),
        propClusters: minePropClusters(eligible, entryById),
        runtimeEvaluated
    };
}
export function buildCompositionPalette(options) {
    const graph = options.graph ?? buildCompositionGraph(options.rootDir, options.manifest);
    const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
    const queryTokens = (options.query ?? "")
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 2);
    const toItem = (entry) => {
        const id = slugify(entry.title);
        const node = nodeById.get(id);
        if (!node || node.layer === "Tokens" || node.layer === "Examples") {
            return null;
        }
        const surface = extractComponentSurface(options.rootDir, entry);
        const requiredProps = entry.props.filter((p) => p.required).map((p) => ({ name: p.name, type: p.type }));
        const optionalProps = entry.props.filter((p) => !p.required).map((p) => ({ name: p.name, type: p.type }));
        const acceptsChildren = entry.props.some((p) => p.name === "children");
        const slotProps = entry.props
            .filter((p) => p.name !== "children" && /\b(?:ReactNode|ReactElement)\b/.test(p.type))
            .map((p) => p.name);
        return {
            id,
            name: entry.name,
            title: entry.title,
            layer: node.layer,
            importSpecifier: entry.source?.package ?? surface.importSpecifier,
            exportedParts: surface.exportedParts,
            requiredProps,
            optionalProps,
            acceptsChildren,
            slotProps,
            usedByCount: node.fanIn,
            ...(entry.source ? { sourceLabel: entry.source.label } : {}),
            ...(surface.summary ? { summary: surface.summary } : {})
        };
    };
    const scoreItem = (item) => {
        if (queryTokens.length === 0)
            return item.usedByCount;
        const hay = `${item.name} ${item.title} ${item.summary ?? ""} ${item.exportedParts.join(" ")} ${item.requiredProps.map((p) => p.name).join(" ")}`.toLowerCase();
        let hits = 0;
        for (const token of queryTokens) {
            if (hay.includes(token))
                hits += 3;
        }
        return hits + item.usedByCount * 0.25;
    };
    const allItems = options.manifest.components.map(toItem).filter((x) => x !== null);
    const primitives = allItems
        .filter((i) => i.layer === "Primitives")
        .toSorted((a, b) => scoreItem(b) - scoreItem(a) || a.name.localeCompare(b.name));
    const components = allItems
        .filter((i) => i.layer === "Components")
        .toSorted((a, b) => scoreItem(b) - scoreItem(a) || a.name.localeCompare(b.name));
    const precedentBlocks = allItems
        .filter((i) => i.layer === "Blocks")
        .toSorted((a, b) => scoreItem(b) - scoreItem(a) || a.name.localeCompare(b.name));
    return {
        rootDir: options.rootDir,
        ...(options.query ? { query: options.query } : {}),
        primitives,
        components,
        precedentBlocks
    };
}
export function formatSimilarityPlain(report) {
    const lines = [
        `Similarity & Alignment Report (${report.totalComponents} components${report.runtimeEvaluated ? ", with runtime ARIA + visual dHash" : ""})`,
        ""
    ];
    if (report.candidatePairs.length === 0) {
        lines.push("No high-similarity duplicate pairs detected.");
    }
    else {
        lines.push("Candidate alignment pairs:");
        for (const pair of report.candidatePairs) {
            const rt = pair.scores.aria !== undefined && pair.scores.visual !== undefined
                ? `, aria=${pair.scores.aria}, visual=${pair.scores.visual}`
                : "";
            lines.push(`• ${pair.a.title} ↔ ${pair.b.title}  score=${pair.combinedScore} (jsx=${pair.scores.wlJsx}, props=${pair.scores.props}, tokens=${pair.scores.styleTokens}${rt}) [${pair.recommendation}]`);
            lines.push(`  ${pair.rationale}`);
        }
    }
    if (report.propClusters.length > 0) {
        lines.push("", "Shared prop clusters:");
        for (const cluster of report.propClusters) {
            lines.push(`  • {${cluster.props.join(", ")}} shared across ${cluster.components.map((c) => c.name).join(", ")}`);
        }
    }
    return `${lines.join("\n")}\n`;
}
export function formatPalettePlain(palette) {
    const lines = [
        `Composition Palette${palette.query ? ` (query: ${palette.query})` : ""}`,
        ""
    ];
    const renderGroup = (heading, items) => {
        lines.push(`${heading} (${items.length}):`);
        if (items.length === 0) {
            lines.push("  (none)");
            return;
        }
        for (const item of items) {
            const src = item.sourceLabel ? ` [${item.sourceLabel}]` : "";
            const req = item.requiredProps.length > 0 ? ` required: ${item.requiredProps.map((p) => p.name).join(", ")}` : "";
            const summary = item.summary ? ` — ${item.summary}` : "";
            lines.push(`  • ${item.name}${src} from "${item.importSpecifier}" (usedBy=${item.usedByCount}${req})${summary}`);
        }
    };
    renderGroup("Primitives", palette.primitives);
    lines.push("");
    renderGroup("Components", palette.components);
    lines.push("");
    renderGroup("Precedent Blocks", palette.precedentBlocks);
    return `${lines.join("\n")}\n`;
}
//# sourceMappingURL=similarity.js.map