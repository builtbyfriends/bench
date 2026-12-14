import { readFileSync } from "node:fs"
import { parseSync } from "oxc-parser"
import { z } from "zod"
import {
  extractComponentSurface,
  renderComponentDoc,
  renderLlmsIndex,
  renderSearchMarkdown,
  searchComponents
} from "./agent-docs.ts"
import { buildManifest } from "./manifest.ts"
import type { ComponentManifest } from "./manifest.ts"

export const DEFAULT_DISCOVERABILITY_MODEL = "deepseek/deepseek-v4-flash"
export const DEFAULT_AI_GATEWAY_URL = "https://ai-gateway.vercel.sh/v1/chat/completions"

export type DiscoverabilityCategory =
  | "exact-match"
  | "synonym-match"
  | "sibling-disambiguation"
  | "compound-composition"
  | "state-contract"
  | "out-of-catalog"

export type DiscoverabilityScenario = {
  id: string
  category: DiscoverabilityCategory
  prompt: string
  expectedImports?: ReadonlyArray<string> | undefined
  anyOfImports?: ReadonlyArray<ReadonlyArray<string>> | undefined
  forbiddenImports?: ReadonlyArray<string> | undefined
  forbiddenHtml?: ReadonlyArray<string> | undefined
  requiredProps?: ReadonlyArray<string> | undefined
  forbiddenProps?: ReadonlyArray<string> | undefined
  forbidHardcodedColors?: boolean | undefined
  fixtureOutput?: string | undefined
  baselineFixtureOutput?: string | undefined
}

export type DiscoverabilityScore = {
  scenarioId: string
  category: DiscoverabilityCategory
  passed: boolean
  importedSymbols: ReadonlyArray<string>
  jsxProps: ReadonlyArray<string>
  missingExpected: ReadonlyArray<string>
  missingAnyOf: ReadonlyArray<ReadonlyArray<string>>
  usedForbiddenImports: ReadonlyArray<string>
  hallucinatedImports: ReadonlyArray<string>
  usedForbiddenHtml: ReadonlyArray<string>
  missingRequiredProps: ReadonlyArray<string>
  usedForbiddenProps: ReadonlyArray<string>
  hardcodedColors: ReadonlyArray<string>
  toolCalls: number
  tokens: number
}

export type DiscoverabilityRunSummary = {
  model: string
  mode: "live" | "offline"
  total: number
  passed: number
  failed: number
  passRate: number
  totalToolCalls: number
  totalTokens: number
  results: ReadonlyArray<DiscoverabilityScore>
  baseline?: {
    passed: number
    failed: number
    passRate: number
    totalTokens: number
    results: ReadonlyArray<DiscoverabilityScore>
  }
}

export type RunDiscoverabilityOptions = {
  rootDir: string
  scenarios: ReadonlyArray<DiscoverabilityScenario>
  packageName?: string | undefined
  model?: string | undefined
  gatewayUrl?: string | undefined
  apiKey?: string | undefined
  offline?: boolean | undefined
  ab?: boolean | undefined
  maxToolTurns?: number | undefined
}

const scenarioSchema = z.object({
  id: z.string().min(1),
  category: z.enum([
    "exact-match",
    "synonym-match",
    "sibling-disambiguation",
    "compound-composition",
    "state-contract",
    "out-of-catalog"
  ]),
  prompt: z.string().min(1),
  expectedImports: z.array(z.string()).optional(),
  anyOfImports: z.array(z.array(z.string())).optional(),
  forbiddenImports: z.array(z.string()).optional(),
  forbiddenHtml: z.array(z.string()).optional(),
  requiredProps: z.array(z.string()).optional(),
  forbiddenProps: z.array(z.string()).optional(),
  forbidHardcodedColors: z.boolean().optional(),
  fixtureOutput: z.string().optional(),
  baselineFixtureOutput: z.string().optional()
})

const scenarioListSchema = z.array(scenarioSchema)

const gatewayToolCallSchema = z.object({
  id: z.string(),
  function: z.object({
    name: z.string(),
    arguments: z.string()
  })
})

const gatewayResponseSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z
          .object({
            content: z.string().nullable().optional(),
            tool_calls: z.array(gatewayToolCallSchema).optional()
          })
          .optional()
      })
    )
    .optional(),
  usage: z
    .object({
      total_tokens: z.number().optional()
    })
    .optional()
})

const getComponentArgsSchema = z.object({
  query: z.string()
})

type ChatMessage =
  | { role: "system" | "user"; content: string }
  | {
      role: "assistant"
      content: string | null
      tool_calls?: ReadonlyArray<{
        id: string
        type: "function"
        function: { name: string; arguments: string }
      }>
    }
  | { role: "tool"; tool_call_id: string; content: string }

export function loadDiscoverabilityScenarios(filePath: string): ReadonlyArray<DiscoverabilityScenario> {
  const raw: unknown = JSON.parse(readFileSync(filePath, "utf8"))
  return scenarioListSchema.parse(raw)
}

function extractTsxCode(output: string): string {
  const blocks: Array<string> = []
  for (const match of output.matchAll(/```(?:tsx|typescript|jsx|ts|js)?\n([\s\S]*?)```/g)) {
    if (match[1]) {
      blocks.push(match[1])
    }
  }
  return blocks.length > 0 ? blocks.join("\n\n") : output
}

export function extractImportedSymbols(output: string, packageName?: string): ReadonlyArray<string> {
  const code = extractTsxCode(output)
  const parsed = parseSync("eval-output.tsx", code, { sourceType: "module" })
  const symbols = new Set<string>()

  for (const statement of parsed.program.body) {
    if (statement.type !== "ImportDeclaration") {
      continue
    }
    const source = statement.source.value
    const matchesPackage =
      !packageName ||
      source === packageName ||
      source.startsWith(`${packageName}/`) ||
      source.startsWith("./") ||
      source.startsWith("../")
    if (!matchesPackage) {
      continue
    }
    if (statement.importKind === "type") {
      continue
    }
    for (const specifier of statement.specifiers) {
      if (
        specifier.type === "ImportSpecifier" &&
        specifier.importKind !== "type" &&
        specifier.imported.type === "Identifier"
      ) {
        symbols.add(specifier.imported.name)
      } else if (specifier.type === "ImportDefaultSpecifier") {
        symbols.add(specifier.local.name)
      }
    }
  }

  return Array.from(symbols).toSorted()
}

export function extractJsxProps(output: string): ReadonlyArray<string> {
  const code = extractTsxCode(output)
  const props = new Set<string>()
  for (const match of code.matchAll(/<[A-Z][A-Za-z0-9.]*\b([^>]*)>/g)) {
    const attrs = match[1] ?? ""
    for (const attrMatch of attrs.matchAll(/\b([a-zA-Z][a-zA-Z0-9-]*)(?=\s*=|\s|\/|$)/g)) {
      const name = attrMatch[1]
      if (name) {
        props.add(name)
      }
    }
  }
  return Array.from(props).toSorted()
}

function findHardcodedColors(code: string): ReadonlyArray<string> {
  const found = new Set<string>()
  const cssColorPattern =
    /(?:color|background|backgroundColor|borderColor|border|fill|stroke|outlineColor)\s*:\s*["'`](?:#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|rgba?\([^)]+\)|hsla?\([^)]+\))["'`]/gi
  for (const match of code.matchAll(cssColorPattern)) {
    const valueMatch = /["'`]([^"'`]+)["'`]/.exec(match[0])
    if (valueMatch?.[1]) {
      found.add(valueMatch[1])
    }
  }
  return Array.from(found).toSorted()
}

function collectKnownSymbols(rootDir: string, manifest: ComponentManifest): ReadonlySet<string> {
  const known = new Set<string>()
  for (const component of manifest.components) {
    known.add(component.name)
    const surface = extractComponentSurface(rootDir, component)
    for (const part of surface.exportedParts) {
      known.add(part)
    }
  }
  return known
}

export function scoreDiscoverabilityOutput(
  scenario: DiscoverabilityScenario,
  output: string,
  knownSymbols: ReadonlySet<string>,
  options: { packageName?: string | undefined; toolCalls: number; tokens: number }
): DiscoverabilityScore {
  const importedSymbols = extractImportedSymbols(output, options.packageName)
  const importedSet = new Set(importedSymbols)
  const jsxProps = extractJsxProps(output)
  const propSet = new Set(jsxProps)
  const code = extractTsxCode(output)

  const missingExpected = (scenario.expectedImports ?? []).filter((name) => !importedSet.has(name))
  const missingAnyOf = (scenario.anyOfImports ?? []).filter(
    (group) => !group.some((name) => importedSet.has(name))
  )
  const usedForbiddenImports = (scenario.forbiddenImports ?? []).filter((name) => importedSet.has(name))
  const hallucinatedImports =
    knownSymbols.size > 0
      ? importedSymbols.filter((name) => /^[A-Z]/.test(name) && !knownSymbols.has(name))
      : []
  const usedForbiddenHtml = (scenario.forbiddenHtml ?? []).filter((snippet) => code.includes(snippet))
  const missingRequiredProps = (scenario.requiredProps ?? []).filter((prop) => !propSet.has(prop))
  const usedForbiddenProps = (scenario.forbiddenProps ?? []).filter((prop) => propSet.has(prop))
  const hardcodedColors = scenario.forbidHardcodedColors ? findHardcodedColors(code) : []

  const passed = [
    missingExpected,
    missingAnyOf,
    usedForbiddenImports,
    hallucinatedImports,
    usedForbiddenHtml,
    missingRequiredProps,
    usedForbiddenProps,
    hardcodedColors
  ].every((list) => list.length === 0)

  return {
    scenarioId: scenario.id,
    category: scenario.category,
    passed,
    importedSymbols,
    jsxProps,
    missingExpected,
    missingAnyOf,
    usedForbiddenImports,
    hallucinatedImports,
    usedForbiddenHtml,
    missingRequiredProps,
    usedForbiddenProps,
    hardcodedColors,
    toolCalls: options.toolCalls,
    tokens: options.tokens
  }
}

const BENCH_TOOLS = [
  {
    type: "function",
    function: {
      name: "list_components",
      description: "Return the compact llms.txt index of all available UI components in this project.",
      parameters: { type: "object", properties: {}, additionalProperties: false }
    }
  },
  {
    type: "function",
    function: {
      name: "search_components",
      description:
        "Search components by keyword across names, categories, exported sub-parts, props, and descriptions.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Search keywords (e.g. 'confirm dialog', 'slide over drawer', 'toast notification')"
          }
        },
        required: ["query"],
        additionalProperties: false
      }
    }
  },
  {
    type: "function",
    function: {
      name: "get_component",
      description:
        "Get the ui-sdk-style Markdown doc (imports, composition tree, props, data attributes, stories) for one component.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Component name, title, or story ID" }
        },
        required: ["query"],
        additionalProperties: false
      }
    }
  }
] as const

function executeBenchTool(
  rootDir: string,
  manifest: ComponentManifest,
  name: string,
  rawArgs: string
): string {
  if (name === "list_components") {
    return renderLlmsIndex(rootDir, manifest, "md")
  }
  if (name === "search_components") {
    try {
      const parsed = getComponentArgsSchema.safeParse(JSON.parse(rawArgs))
      if (!parsed.success) {
        return "Invalid arguments: expected { query: string }."
      }
      const matches = searchComponents(rootDir, manifest, parsed.data.query, 10)
      return renderSearchMarkdown(parsed.data.query, matches)
    } catch (cause: unknown) {
      return `Tool error: ${cause instanceof Error ? cause.message : String(cause)}`
    }
  }
  if (name === "get_component") {
    try {
      const parsed = getComponentArgsSchema.safeParse(JSON.parse(rawArgs))
      if (!parsed.success) {
        return "Invalid arguments: expected { query: string }."
      }
      const needle = parsed.data.query.trim().toLowerCase()
      const match = manifest.components.find(
        (component) =>
          component.name.toLowerCase() === needle ||
          component.title.toLowerCase() === needle ||
          component.stories.some((story) => story.id.toLowerCase() === needle)
      )
      if (!match) {
        return `Component not found: ${parsed.data.query}. Call search_components or list_components to inspect available names.`
      }
      return renderComponentDoc(rootDir, match, { includeSource: true, format: "md", maxSourceLines: 60 })
    } catch (cause: unknown) {
      return `Tool error: ${cause instanceof Error ? cause.message : String(cause)}`
    }
  }
  return `Unknown tool: ${name}`
}

class GatewayHttpError extends Error {
  readonly status: number
  constructor(status: number, body: string) {
    super(`AI Gateway returned HTTP ${status}: ${body}`)
    this.name = "GatewayHttpError"
    this.status = status
  }
}

function isRetryableGatewayError(cause: unknown): boolean {
  if (cause instanceof GatewayHttpError) {
    return cause.status === 429 || cause.status === 408 || cause.status >= 500
  }
  if (cause instanceof z.ZodError) {
    return false
  }
  return true
}

async function requestGatewayTurn(
  messages: ReadonlyArray<ChatMessage>,
  options: { apiKey: string; model: string; gatewayUrl: string; enableTools: boolean }
) {
  const body = options.enableTools
    ? { model: options.model, temperature: 0, max_tokens: 4096, messages, tools: BENCH_TOOLS }
    : { model: options.model, temperature: 0, max_tokens: 4096, messages }

  const maxAttempts = 3
  let lastError: unknown
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const response = await fetch(options.gatewayUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${options.apiKey}`
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(90_000)
      })

      if (!response.ok) {
        throw new GatewayHttpError(response.status, await response.text())
      }

      return gatewayResponseSchema.parse(await response.json())
    } catch (cause: unknown) {
      lastError = cause
      if (!isRetryableGatewayError(cause) || attempt + 1 >= maxAttempts) {
        break
      }
      await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)))
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError))
}

function buildSystemPrompt(packageName: string | undefined, enableTools: boolean): string {
  const pkgInstruction = packageName
    ? `Always import discovered components from "${packageName}" (never import underlying @ui-sdk/* primitives directly).`
    : "Use the exact import paths shown by get_component."
  const toolInstruction = enableTools
    ? "Use search_components or list_components first to find the exact components in this library, then call get_component only on the components you will use (aim for 2-4 tool calls total)."
    : "Use components from the installed UI library without hand-rolling raw HTML."

  return [
    "You are building a single React TSX screen using this project's UI component library.",
    toolInstruction,
    "Never invent component names or props, and avoid hardcoded hex/rgb colors.",
    pkgInstruction,
    "Return a single fenced ```tsx code block with the final component."
  ].join(" ")
}

async function finalizeWithoutTools(
  messages: Array<ChatMessage>,
  options: { apiKey: string; model: string; gatewayUrl: string }
): Promise<{ output: string; tokens: number }> {
  messages.push({
    role: "user",
    content:
      "You have gathered the component docs. Now output the final single fenced ```tsx code block with no further tool calls."
  })
  const finalParsed = await requestGatewayTurn(messages, { ...options, enableTools: false })
  return {
    output: finalParsed.choices?.[0]?.message?.content ?? "",
    tokens: finalParsed.usage?.total_tokens ?? 0
  }
}

async function runLiveScenario(
  rootDir: string,
  manifest: ComponentManifest,
  scenario: DiscoverabilityScenario,
  options: {
    apiKey: string
    model: string
    gatewayUrl: string
    packageName?: string | undefined
    maxToolTurns: number
    enableTools: boolean
  }
): Promise<{ output: string; toolCalls: number; tokens: number }> {
  const messages: Array<ChatMessage> = [
    { role: "system", content: buildSystemPrompt(options.packageName, options.enableTools) },
    { role: "user", content: scenario.prompt }
  ]

  let toolCalls = 0
  let tokens = 0

  for (let turn = 0; turn < options.maxToolTurns; turn += 1) {
    const parsed = await requestGatewayTurn(messages, options)
    tokens += parsed.usage?.total_tokens ?? 0
    const message = parsed.choices?.[0]?.message
    const calls = message?.tool_calls ?? []

    if (calls.length === 0) {
      return { output: message?.content ?? "", toolCalls, tokens }
    }

    messages.push({
      role: "assistant",
      content: message?.content ?? null,
      tool_calls: calls.map((call) => ({ id: call.id, type: "function", function: call.function }))
    })

    for (const call of calls) {
      toolCalls += 1
      const result = executeBenchTool(rootDir, manifest, call.function.name, call.function.arguments)
      messages.push({ role: "tool", tool_call_id: call.id, content: result })
    }
  }

  const finalTurn = await finalizeWithoutTools(messages, options)
  return { output: finalTurn.output, toolCalls, tokens: tokens + finalTurn.tokens }
}

async function runSingleScenario(
  rootDir: string,
  manifest: ComponentManifest,
  knownSymbols: ReadonlySet<string>,
  scenario: DiscoverabilityScenario,
  options: RunDiscoverabilityOptions & {
    model: string
    gatewayUrl: string
    maxToolTurns: number
    enableTools: boolean
  }
): Promise<DiscoverabilityScore> {
  if (options.offline) {
    const output = options.enableTools
      ? (scenario.fixtureOutput ?? "")
      : (scenario.baselineFixtureOutput ?? "")
    return scoreDiscoverabilityOutput(scenario, output, knownSymbols, {
      packageName: options.packageName,
      toolCalls: options.enableTools ? 2 : 0,
      tokens: Math.max(1, Math.ceil(output.length / 4))
    })
  }
  if (!options.apiKey) {
    throw new Error(
      "AI_GATEWAY_API_KEY (or VERCEL_AI_GATEWAY_API_KEY) is required for live mode; pass --offline to run deterministic fixture checks."
    )
  }
  const run = await runLiveScenario(rootDir, manifest, scenario, {
    apiKey: options.apiKey,
    model: options.model,
    gatewayUrl: options.gatewayUrl,
    packageName: options.packageName,
    maxToolTurns: options.maxToolTurns,
    enableTools: options.enableTools
  })
  return scoreDiscoverabilityOutput(scenario, run.output, knownSymbols, {
    packageName: options.packageName,
    toolCalls: run.toolCalls,
    tokens: run.tokens
  })
}

async function runArm(
  rootDir: string,
  manifest: ComponentManifest,
  knownSymbols: ReadonlySet<string>,
  options: RunDiscoverabilityOptions & {
    model: string
    gatewayUrl: string
    maxToolTurns: number
    enableTools: boolean
  }
): Promise<Array<DiscoverabilityScore>> {
  const results: Array<DiscoverabilityScore> = Array.from({ length: options.scenarios.length })
  const concurrency = Math.max(1, Math.min(6, options.scenarios.length))
  let nextIndex = 0

  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (nextIndex < options.scenarios.length) {
        const index = nextIndex
        nextIndex += 1
        const scenario = options.scenarios[index]
        if (scenario) {
          results[index] = await runSingleScenario(rootDir, manifest, knownSymbols, scenario, options)
        }
      }
    })
  )

  return results
}

export async function runDiscoverabilityEval(
  options: RunDiscoverabilityOptions
): Promise<DiscoverabilityRunSummary> {
  const model = options.model ?? DEFAULT_DISCOVERABILITY_MODEL
  const gatewayUrl = options.gatewayUrl ?? DEFAULT_AI_GATEWAY_URL
  const maxToolTurns = options.maxToolTurns ?? 8
  const manifest = buildManifest({ rootDir: options.rootDir })
  const knownSymbols = collectKnownSymbols(options.rootDir, manifest)

  const results = await runArm(options.rootDir, manifest, knownSymbols, {
    ...options,
    model,
    gatewayUrl,
    maxToolTurns,
    enableTools: true
  })

  const passed = results.filter((item) => item.passed).length
  const total = results.length
  const summary: DiscoverabilityRunSummary = {
    model,
    mode: options.offline ? "offline" : "live",
    total,
    passed,
    failed: total - passed,
    passRate: total === 0 ? 1 : Number((passed / total).toFixed(3)),
    totalToolCalls: results.reduce((sum, item) => sum + item.toolCalls, 0),
    totalTokens: results.reduce((sum, item) => sum + item.tokens, 0),
    results
  }

  if (options.ab) {
    const baselineResults = await runArm(options.rootDir, manifest, knownSymbols, {
      ...options,
      model,
      gatewayUrl,
      maxToolTurns: 1,
      enableTools: false
    })
    const basePassed = baselineResults.filter((item) => item.passed).length
    summary.baseline = {
      passed: basePassed,
      failed: total - basePassed,
      passRate: total === 0 ? 1 : Number((basePassed / total).toFixed(3)),
      totalTokens: baselineResults.reduce((sum, item) => sum + item.tokens, 0),
      results: baselineResults
    }
  }

  return summary
}

function formatIssueNotes(item: DiscoverabilityScore): string {
  const notes: Array<string> = []
  if (item.missingExpected.length > 0) {
    notes.push(`missing: ${item.missingExpected.join(", ")}`)
  }
  if (item.missingAnyOf.length > 0) {
    notes.push(`missing one-of: ${item.missingAnyOf.map((g) => g.join("|")).join("; ")}`)
  }
  if (item.usedForbiddenImports.length > 0) {
    notes.push(`forbidden: ${item.usedForbiddenImports.join(", ")}`)
  }
  if (item.hallucinatedImports.length > 0) {
    notes.push(`hallucinated: ${item.hallucinatedImports.join(", ")}`)
  }
  if (item.usedForbiddenHtml.length > 0) {
    notes.push(`raw-html: ${item.usedForbiddenHtml.join(", ")}`)
  }
  if (item.missingRequiredProps.length > 0) {
    notes.push(`missing-props: ${item.missingRequiredProps.join(", ")}`)
  }
  if (item.usedForbiddenProps.length > 0) {
    notes.push(`forbidden-props: ${item.usedForbiddenProps.join(", ")}`)
  }
  if (item.hardcodedColors.length > 0) {
    notes.push(`hardcoded-colors: ${item.hardcodedColors.join(", ")}`)
  }
  return notes.join("; ") || "—"
}

export function renderDiscoverabilityMarkdown(summary: DiscoverabilityRunSummary): string {
  const lines: Array<string> = [
    `# Component Discoverability Eval (${summary.model}, ${summary.mode})`,
    "",
    `- With \`bench\` tools: **${summary.passed}/${summary.total}** (${Math.round(summary.passRate * 100)}%) — ${summary.totalToolCalls} tool calls, ${summary.totalTokens} tokens`
  ]

  if (summary.baseline) {
    const lift = Math.round((summary.passRate - summary.baseline.passRate) * 100)
    lines.push(
      `- No-tools baseline: **${summary.baseline.passed}/${summary.total}** (${Math.round(summary.baseline.passRate * 100)}%) — ${summary.baseline.totalTokens} tokens`,
      `- Discovery lift: **${lift >= 0 ? `+${lift}` : lift} pts**`
    )
  }

  lines.push("", "| Scenario | Category | Pass | Tool Calls | Issues |", "| --- | --- | --- | --- | --- |")

  for (const item of summary.results) {
    lines.push(
      `| \`${item.scenarioId}\` | ${item.category} | ${item.passed ? "PASS" : "FAIL"} | ${item.toolCalls} | ${formatIssueNotes(item)} |`
    )
  }
  lines.push("")
  return lines.join("\n")
}
