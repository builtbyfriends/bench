import { parseSync } from "oxc-parser"
import type { JSXAttributeItem, JSXElement, JSXElementName } from "oxc-parser"
import { extractComponentSurface } from "./agent-docs.ts"
import { buildCompositionGraph } from "./composition-graph.ts"
import type { CompositionGraph } from "./composition-graph.ts"
import type { BenchApiRules } from "./config.ts"
import { DEFAULT_AI_GATEWAY_URL, DEFAULT_DISCOVERABILITY_MODEL } from "./discoverability-eval.ts"
import type { ComponentEntry, ComponentManifest } from "./manifest.ts"
import { buildCompositionPalette, findSimilarComponents } from "./similarity.ts"
import type { CompositionPalette, SimilarityReport } from "./similarity.ts"

export type CompositionValidationIssue = {
  code:
    | "PARSE_ERROR"
    | "HALLUCINATED_IMPORT"
    | "MISSING_REQUIRED_PROP"
    | "FORBIDDEN_PROP"
    | "RAW_HTML_CONTROL"
    | "HARDCODED_HEX_COLOR"
  message: string
}

export type CompositionValidationResult = {
  ok: boolean
  importedSymbols: ReadonlyArray<string>
  issues: ReadonlyArray<CompositionValidationIssue>
}

export type AnalyzeMode = "align" | "compose" | "full"

export type RunBenchAnalysisOptions = {
  rootDir: string
  manifest: ComponentManifest
  mode: AnalyzeMode
  spec?: string | undefined
  packageName?: string | undefined
  apiRules?: BenchApiRules | undefined
  runtime?: boolean | undefined
  viewerUrl?: string | undefined
  offline?: boolean | undefined
  model?: string | undefined
  gatewayUrl?: string | undefined
  apiKey?: string | undefined
}

export type BenchAnalysisReport = {
  rootDir: string
  mode: AnalyzeMode
  spec?: string | undefined
  execution: "offline" | "live"
  model?: string | undefined
  graph: CompositionGraph
  similarity: SimilarityReport
  palette: CompositionPalette
  aiRecommendation?: string | undefined
  validation?: CompositionValidationResult | undefined
}

const HEX_COLOR_RE = /(?<![\w-])#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/
const RAW_CONTROL_TAGS = new Map<string, ReadonlyArray<string>>([
  ["button", ["Button"]],
  ["dialog", ["Dialog", "AlertDialog"]],
  ["select", ["Select"]],
  ["input", ["Input", "TextField", "SearchField", "Checkbox", "Switch"]]
])

function extractTsxCode(raw: string): string {
  const blocks = [...raw.matchAll(/```(?:tsx|jsx|ts)\s*\n([\s\S]*?)```/gi)].map((m) => m[1] ?? "")
  return blocks.length > 0 ? blocks.join("\n\n") : raw
}

function formatJsxTag(name: JSXElementName): string {
  if (name.type === "JSXIdentifier") return name.name
  if (name.type === "JSXMemberExpression") {
    const left =
      name.object.type === "JSXIdentifier"
        ? name.object.name
        : name.object.type === "JSXMemberExpression"
          ? formatJsxTag(name.object)
          : "this"
    return `${left}.${name.property.name}`
  }
  return `${name.namespace.name}:${name.name.name}`
}

function collectJsxElements(node: unknown, out: Array<JSXElement>): void {
  if (!node || typeof node !== "object") return
  if (Array.isArray(node)) {
    for (const item of node) collectJsxElements(item, out)
    return
  }
  const rec = node as Record<string, unknown>
  if (rec.type === "JSXElement") {
    out.push(node as JSXElement)
  }
  for (const val of Object.values(rec)) {
    if (val && typeof val === "object") {
      collectJsxElements(val, out)
    }
  }
}

function readAttrNames(attrs: ReadonlyArray<JSXAttributeItem>): { names: Set<string>; hasSpread: boolean } {
  const names = new Set<string>()
  let hasSpread = false
  for (const attr of attrs) {
    if (attr.type === "JSXSpreadAttribute") {
      hasSpread = true
    } else if (attr.type === "JSXAttribute" && attr.name.type === "JSXIdentifier") {
      names.add(attr.name.name)
    }
  }
  return { names, hasSpread }
}

/**
 * Closed-world AST validator: verifies proposed TSX code against the manifest's real exports,
 * required props, forbidden props, raw interactive HTML, and hardcoded hex colors.
 */
export function validateProposedComposition(options: {
  rootDir: string
  manifest: ComponentManifest
  code: string
  packageName?: string | undefined
  apiRules?: BenchApiRules | undefined
}): CompositionValidationResult {
  const tsx = extractTsxCode(options.code)
  const issues: Array<CompositionValidationIssue> = []
  const importedSymbols: Array<string> = []

  const knownSymbols = new Set<string>()
  const componentByName = new Map<string, ComponentEntry>()
  const dsPackages = new Set<string>()
  if (options.packageName) {
    dsPackages.add(options.packageName)
  }
  for (const component of options.manifest.components) {
    componentByName.set(component.name, component)
    knownSymbols.add(component.name)
    const surface = extractComponentSurface(options.rootDir, component)
    for (const part of surface.exportedParts) knownSymbols.add(part)
    for (const helper of surface.exportedHelpers) knownSymbols.add(helper)
    if (surface.packageName) dsPackages.add(surface.packageName)
    if (component.source?.package) dsPackages.add(component.source.package)
  }

  let parsed: ReturnType<typeof parseSync>
  try {
    parsed = parseSync("proposal.tsx", tsx, { sourceType: "module" })
  } catch (cause: unknown) {
    return {
      ok: false,
      importedSymbols: [],
      issues: [
        {
          code: "PARSE_ERROR",
          message: `Proposed TSX failed to parse: ${cause instanceof Error ? cause.message : String(cause)}`
        }
      ]
    }
  }

  if (parsed.errors.length > 0) {
    issues.push({
      code: "PARSE_ERROR",
      message: `Proposed TSX has syntax error(s): ${parsed.errors[0]?.message ?? "parse error"}`
    })
  }

  for (const stmt of parsed.program.body) {
    if (stmt.type !== "ImportDeclaration") continue
    const source = stmt.source.value
    const isDsSource =
      source.startsWith(".") ||
      dsPackages.has(source) ||
      [...dsPackages].some((pkg) => source.startsWith(`${pkg}/`))

    for (const spec of stmt.specifiers) {
      if (spec.type === "ImportSpecifier") {
        const imported =
          spec.imported.type === "Identifier" ? spec.imported.name : String(spec.imported.value)
        importedSymbols.push(imported)
        if (isDsSource && !knownSymbols.has(imported)) {
          issues.push({
            code: "HALLUCINATED_IMPORT",
            message: `Symbol "${imported}" imported from "${source}" does not exist in the Bench component manifest.`
          })
        }
      }
    }
  }

  const forbiddenProps = new Set(options.apiRules?.forbidProps ?? [])
  const elements: Array<JSXElement> = []
  collectJsxElements(parsed.program, elements)

  for (const el of elements) {
    const tag = formatJsxTag(el.openingElement.name)
    const { names, hasSpread } = readAttrNames(el.openingElement.attributes)

    const rawHints = RAW_CONTROL_TAGS.get(tag)
    if (rawHints && rawHints.some((hint) => componentByName.has(hint))) {
      issues.push({
        code: "RAW_HTML_CONTROL",
        message: `Proposed code uses raw <${tag}> instead of design system component (${rawHints.filter((h) => componentByName.has(h)).join(" / ")}).`
      })
    }

    const entry = componentByName.get(tag)
    if (entry) {
      if (!hasSpread) {
        const missing = entry.props
          .filter((p) => p.required && p.name !== "children" && !names.has(p.name))
          .map((p) => p.name)
        if (missing.length > 0) {
          issues.push({
            code: "MISSING_REQUIRED_PROP",
            message: `<${tag}> is missing required prop(s): ${missing.join(", ")}.`
          })
        }
      }
      for (const forbidden of forbiddenProps) {
        if (names.has(forbidden)) {
          issues.push({
            code: "FORBIDDEN_PROP",
            message: `<${tag}> uses forbidden prop "${forbidden}" (disallowed by bench.config api.forbidProps).`
          })
        }
      }
    }
  }

  const hexMatch = HEX_COLOR_RE.exec(tsx)
  if (hexMatch) {
    issues.push({
      code: "HARDCODED_HEX_COLOR",
      message: `Proposed code contains hardcoded hex color ${hexMatch[0]}; use semantic design tokens instead.`
    })
  }

  return {
    ok: issues.length === 0,
    importedSymbols,
    issues
  }
}

async function callGatewaySynthesis(options: {
  gatewayUrl: string
  apiKey: string
  model: string
  systemPrompt: string
  userPrompt: string
}): Promise<string> {
  const response = await fetch(options.gatewayUrl, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${options.apiKey}`
    },
    body: JSON.stringify({
      model: options.model,
      temperature: 0.2,
      messages: [
        { role: "system", content: options.systemPrompt },
        { role: "user", content: options.userPrompt }
      ]
    })
  })
  if (!response.ok) {
    throw new Error(`AI Gateway returned ${response.status}: ${await response.text()}`)
  }
  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>
  }
  return payload.choices?.[0]?.message?.content?.trim() ?? ""
}

export async function runBenchAnalysis(options: RunBenchAnalysisOptions): Promise<BenchAnalysisReport> {
  const graph = buildCompositionGraph(options.rootDir, options.manifest)
  const similarity = await findSimilarComponents({
    rootDir: options.rootDir,
    manifest: options.manifest,
    graph,
    runtime: options.runtime,
    viewerUrl: options.viewerUrl
  })
  const palette = buildCompositionPalette({
    rootDir: options.rootDir,
    manifest: options.manifest,
    graph,
    query: options.spec
  })

  const apiKey = options.apiKey ?? process.env.AI_GATEWAY_API_KEY ?? process.env.VERCEL_AI_GATEWAY_API_KEY
  if (options.offline || !apiKey) {
    return {
      rootDir: options.rootDir,
      mode: options.mode,
      ...(options.spec ? { spec: options.spec } : {}),
      execution: "offline",
      graph,
      similarity,
      palette
    }
  }

  const model = options.model ?? DEFAULT_DISCOVERABILITY_MODEL
  const gatewayUrl = options.gatewayUrl ?? DEFAULT_AI_GATEWAY_URL

  const systemPrompt = [
    "You are a senior design-system architect analyzing a real component library via Bench.",
    "STRICT RULES:",
    "1. Only import components and parts listed in the provided Composition Palette. Never invent components or props.",
    "2. Respect the 5-layer taxonomy: Tokens → Primitives → Components → Blocks → Examples.",
    "3. Prefer composable compound APIs + children + slots over boolean-prop soup.",
    "4. Never recommend merging two blocks if it would require adding mode booleans (isCompact/hideFooter/isInvoice). Instead recommend keeping them separate and extracting a shared lower-level Component/Primitive.",
    "5. Always include an explicit 'Why NOT to merge' / divergence check for alignment suggestions.",
    "6. When providing TSX code, include exact imports and all required props."
  ].join("\n")

  const compactEvidence = {
    mode: options.mode,
    spec: options.spec,
    palette: {
      primitives: palette.primitives.slice(0, 25),
      components: palette.components.slice(0, 35),
      precedentBlocks: palette.precedentBlocks.slice(0, 15)
    },
    candidatePairs: similarity.candidatePairs.slice(0, 10),
    propClusters: similarity.propClusters.slice(0, 8),
    repeatedMotifs: graph.repeatedMotifs.slice(0, 10),
    layerInversions: graph.layerInversions,
    smells: graph.smells.slice(0, 15)
  }

  const userPrompt =
    options.mode === "compose"
      ? `Design the optimal composition for: "${options.spec ?? ""}".\n\nPropose 1-2 clean compositions built strictly from the palette below, with a runnable TSX snippet and rationale.\n\nEvidence JSON:\n${JSON.stringify(compactEvidence, null, 2)}`
      : `Analyze this design system for optimal compositions and block alignment opportunities.\n\nFor each high-value duplicate/drift candidate, recommend either merge-or-unify, extract-shared-composition, or keep-separate-with-shared-primitive (with a 'Why NOT to merge' check and concrete TSX snippet).\n\nEvidence JSON:\n${JSON.stringify(compactEvidence, null, 2)}`

  let aiRecommendation = await callGatewaySynthesis({
    gatewayUrl,
    apiKey,
    model,
    systemPrompt,
    userPrompt
  })

  let validation = validateProposedComposition({
    rootDir: options.rootDir,
    manifest: options.manifest,
    code: aiRecommendation,
    packageName: options.packageName,
    apiRules: options.apiRules
  })

  // One self-healing retry if closed-world AST validation finds a hallucinated import or missing required prop.
  if (!validation.ok) {
    const repairPrompt = [
      userPrompt,
      "",
      "Your previous proposal failed Bench's closed-world AST validator with these exact errors:",
      ...validation.issues.map((issue) => `- [${issue.code}] ${issue.message}`),
      "",
      "Fix every error above using ONLY real symbols and props from the Composition Palette."
    ].join("\n")
    aiRecommendation = await callGatewaySynthesis({
      gatewayUrl,
      apiKey,
      model,
      systemPrompt,
      userPrompt: repairPrompt
    })
    validation = validateProposedComposition({
      rootDir: options.rootDir,
      manifest: options.manifest,
      code: aiRecommendation,
      packageName: options.packageName,
      apiRules: options.apiRules
    })
  }

  return {
    rootDir: options.rootDir,
    mode: options.mode,
    ...(options.spec ? { spec: options.spec } : {}),
    execution: "live",
    model,
    graph,
    similarity,
    palette,
    aiRecommendation,
    validation
  }
}

export function formatAnalysisMarkdown(report: BenchAnalysisReport): string {
  const lines: Array<string> = [
    `# Bench Composition & Alignment Analysis (${report.mode}, ${report.execution})`,
    "",
    `- Components scanned: ${report.graph.totalComponents}`,
    `- Layer inversions: ${report.graph.layerInversions.length}`,
    `- Circular dependencies: ${report.graph.cycles.length}`,
    `- Composition smells: ${report.graph.smells.length}`,
    `- Repeated JSX motifs: ${report.graph.repeatedMotifs.length}`,
    `- Candidate alignment pairs: ${report.similarity.candidatePairs.length}`,
    `- Shared prop clusters: ${report.similarity.propClusters.length}`,
    ""
  ]

  if (report.aiRecommendation) {
    lines.push("## AI Synthesis", "", report.aiRecommendation, "")
    if (report.validation) {
      lines.push(
        `> Closed-world AST validation: **${report.validation.ok ? "PASSED" : "FAILED"}**` +
          (report.validation.issues.length > 0
            ? ` (${report.validation.issues.map((i) => i.code).join(", ")})`
            : ""),
        ""
      )
    }
  }

  if (report.similarity.candidatePairs.length > 0) {
    lines.push("## Candidate Alignment Pairs", "")
    for (const pair of report.similarity.candidatePairs) {
      lines.push(
        `- **${pair.a.title} ↔ ${pair.b.title}** (score \`${pair.combinedScore}\`, recommendation: \`${pair.recommendation}\`) — ${pair.rationale}`
      )
    }
    lines.push("")
  }

  if (report.graph.repeatedMotifs.length > 0) {
    lines.push("## Repeated JSX Motifs", "")
    for (const motif of report.graph.repeatedMotifs.slice(0, 10)) {
      lines.push(
        `- \`${motif.signature}\` (${motif.nodeCount} nodes) in ${motif.occurrences.map((o) => o.component).join(", ")}`
      )
    }
    lines.push("")
  }

  if (report.graph.smells.length > 0) {
    lines.push("## Composition Smells", "")
    for (const smell of report.graph.smells) {
      lines.push(`- **[${smell.code}] ${smell.component}**: ${smell.message} *Fix:* ${smell.suggestion}`)
    }
    lines.push("")
  }

  return `${lines.join("\n").trimEnd()}\n`
}
