import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { parseSync } from "oxc-parser"
import { z } from "zod"
import { BENCH_LAYERS, BENCH_LAYER_DESCRIPTIONS } from "./doc-sections.ts"
import {
  extractComponentProps,
  resolveComponentDiskPath,
  resolveStoryDiskPath,
  slugify
} from "./manifest.ts"
import type { ComponentEntry, ComponentManifest, ComponentPropDoc } from "./manifest.ts"

export type SubPartPropsDoc = {
  part: string
  props: ReadonlyArray<ComponentPropDoc>
}

export type ComponentDocSurface = {
  packageName?: string | undefined
  importSpecifier: string
  exportedParts: ReadonlyArray<string>
  exportedHelpers: ReadonlyArray<string>
  subPartProps: ReadonlyArray<SubPartPropsDoc>
  dataSlots: ReadonlyArray<string>
  dataAttributes: ReadonlyArray<string>
  cssVariables: ReadonlyArray<string>
  uiSdkPrimitive?: string | undefined
  summary?: string | undefined
  inheritedProps: ReadonlyArray<string>
}

export type GeneratedAgentDocs = {
  outDir: string
  indexFile: string
  readmeFile: string
  componentFiles: ReadonlyArray<string>
}

export type DocFormat = "md" | "mdx"

export type RenderComponentDocOptions = {
  includeSource?: boolean | undefined
  format?: DocFormat | undefined
  maxSourceLines?: number | undefined
}

const packageJsonSchema = z.object({
  name: z.string().min(1).optional(),
  exports: z.record(z.string(), z.unknown()).optional()
})

type PackageMeta = {
  name?: string | undefined
  exportKeys: ReadonlySet<string>
}

function readPackageMeta(rootDir: string): PackageMeta {
  const pkgPath = resolve(rootDir, "package.json")
  if (!existsSync(pkgPath)) {
    return { exportKeys: new Set() }
  }
  try {
    const parsed = packageJsonSchema.safeParse(JSON.parse(readFileSync(pkgPath, "utf8")))
    if (!parsed.success) {
      return { exportKeys: new Set() }
    }
    return {
      name: parsed.data.name,
      exportKeys: new Set(Object.keys(parsed.data.exports ?? {}))
    }
  } catch (cause: unknown) {
    void cause
    return { exportKeys: new Set() }
  }
}

function resolveImportSpecifier(pkg: PackageMeta, component: ComponentEntry): string {
  const slug = slugify(component.name)
  if (pkg.name) {
    if (pkg.exportKeys.has(`./${slug}`) || pkg.exportKeys.has("./*")) {
      return `${pkg.name}/${slug}`
    }
    if (pkg.exportKeys.has(".")) {
      return pkg.name
    }
  }
  return `./${(component.componentFile ?? component.storyFile).replace(/^\.\//, "").replace(/\.[jt]sx?$/, "")}`
}

function isPascalCase(name: string): boolean {
  return /^[A-Z][A-Za-z0-9]*$/.test(name)
}

function isRuntimeHelperName(name: string): boolean {
  return /^(?:create|use|open|close|show|dismiss|toast|format)[A-Za-z0-9]*$/.test(name)
}

function classifyExportName(parts: Set<string>, helpers: Set<string>, name: string | undefined): void {
  if (!name) {
    return
  }
  if (isPascalCase(name)) {
    parts.add(name)
  } else if (isRuntimeHelperName(name)) {
    helpers.add(name)
  }
}

type RuntimeExports = {
  parts: Array<string>
  helpers: Array<string>
}

function collectRuntimeExports(filePath: string, source: string, fallbackName: string): RuntimeExports {
  const parts = new Set<string>()
  const helpers = new Set<string>()
  const parsed = parseSync(filePath, source, { sourceType: "module" })

  for (const statement of parsed.program.body) {
    if (statement.type !== "ExportNamedDeclaration" || statement.exportKind === "type") {
      continue
    }
    const decl = statement.declaration
    if (decl?.type === "FunctionDeclaration") {
      classifyExportName(parts, helpers, decl.id?.name)
    } else if (decl?.type === "VariableDeclaration") {
      for (const item of decl.declarations) {
        if (item.id.type === "Identifier") {
          classifyExportName(parts, helpers, item.id.name)
        }
      }
    }
    for (const specifier of statement.specifiers) {
      if (specifier.exportKind !== "type" && specifier.exported.type === "Identifier") {
        classifyExportName(parts, helpers, specifier.exported.name)
      }
    }
  }

  if (parts.size === 0) {
    parts.add(fallbackName)
  }
  return { parts: Array.from(parts), helpers: Array.from(helpers) }
}

function collectMatches(source: string, pattern: RegExp): Array<string> {
  const found = new Set<string>()
  for (const match of source.matchAll(pattern)) {
    const value = match[1]
    if (value) {
      found.add(value)
    }
  }
  return Array.from(found).toSorted()
}

function detectUiSdkPrimitive(source: string, componentName: string): string | undefined {
  const slug = slugify(componentName)
  for (const match of source.matchAll(/from\s+["']@ui-sdk\/react\/([a-z0-9-]+)["']/g)) {
    const primitive = match[1]
    if (!primitive) {
      continue
    }
    if (primitive === slug || slug.endsWith(`-${primitive}`) || primitive.endsWith(`-${slug}`)) {
      return primitive
    }
  }
  return undefined
}

function findUiSdkDocFile(rootDir: string, primitive: string): string | undefined {
  let cursor = resolve(rootDir)
  for (let depth = 0; depth < 5; depth += 1) {
    const candidate = join(
      cursor,
      "node_modules",
      "@ui-sdk",
      "react",
      "docs",
      "components",
      `${primitive}.md`
    )
    if (existsSync(candidate)) {
      return candidate
    }
    const parent = dirname(cursor)
    if (parent === cursor) {
      break
    }
    cursor = parent
  }
  return undefined
}

type UiSdkDocInfo = {
  summary?: string | undefined
  props: Array<string>
}

function readUiSdkDocInfo(rootDir: string, primitive: string | undefined): UiSdkDocInfo {
  if (!primitive) {
    return { props: [] }
  }
  const docPath = findUiSdkDocFile(rootDir, primitive)
  if (!docPath) {
    return { props: [] }
  }
  const text = readFileSync(docPath, "utf8")
  const lines = text.split("\n")
  const summary = lines
    .find((line, idx) => idx > 0 && line.trim().length > 0 && !line.startsWith("#"))
    ?.trim()

  const props: Array<string> = []
  const apiStart = text.indexOf("## API Reference")
  if (apiStart !== -1) {
    const apiSlice = text.slice(apiStart, apiStart + 3500)
    for (const line of apiSlice.split("\n")) {
      if (line.startsWith("## ") && !line.startsWith("## API Reference")) {
        break
      }
      if (/^###\s+(?:State|Events|Methods|Data Attributes)\b/i.test(line)) {
        break
      }
      if (line.startsWith("- `") && props.length < 12) {
        props.push(line)
      }
    }
  }
  return { summary, props }
}

function readColocatedDocSummary(rootDir: string, component: ComponentEntry): string | undefined {
  const storyAbs = resolveStoryDiskPath(rootDir, component.storyFile, component.source)
  const storyDir = dirname(storyAbs)
  const base = basename(storyAbs).replace(/\.stories\.[jt]sx?$/, "")
  const candidates = [
    join(storyDir, `${component.name}.mdx`),
    join(storyDir, `${component.name}.md`),
    join(storyDir, `${base}.mdx`),
    join(storyDir, `${base}.md`)
  ]

  for (const candidate of candidates) {
    if (!existsSync(candidate)) {
      continue
    }
    const content = readFileSync(candidate, "utf8")
    const purposeMatch = /##\s+Purpose\s*\n+([^\n#]+)/i.exec(content)
    const line = purposeMatch?.[1]?.trim()
    if (line && !line.startsWith("TODO")) {
      return line
    }
  }
  return undefined
}

function readStoryOrJsDocSummary(
  rootDir: string,
  component: ComponentEntry,
  componentSource: string
): string | undefined {
  const jsdocMatch = /\/\*\*\s*\n?\s*\*?\s*([^\n*@/][^\n*]{8,160})/.exec(componentSource)
  if (jsdocMatch?.[1]) {
    return jsdocMatch[1].replace(/\*\/\s*$/, "").trim()
  }
  const storyAbs = resolveStoryDiskPath(rootDir, component.storyFile, component.source)
  if (!existsSync(storyAbs)) {
    return undefined
  }
  const storySource = readFileSync(storyAbs, "utf8")
  const descMatch = /description\s*:\s*\{\s*component\s*:\s*["'`]([^"'`\n]{8,200})["'`]/.exec(storySource)
  return descMatch?.[1]?.trim()
}

function collectSubPartProps(
  componentAbs: string | undefined,
  rootName: string,
  parts: ReadonlyArray<string>
): Array<SubPartPropsDoc> {
  if (!componentAbs) {
    return []
  }
  const result: Array<SubPartPropsDoc> = []
  for (const part of parts) {
    if (part === rootName) {
      continue
    }
    const props = extractComponentProps(componentAbs, part)
    if (props.length > 0) {
      result.push({ part, props })
    }
  }
  return result
}

export function extractComponentSurface(rootDir: string, component: ComponentEntry): ComponentDocSurface {
  const effectiveRoot = component.source?.rootDir ?? rootDir
  const pkg = readPackageMeta(effectiveRoot)
  const componentAbs = resolveComponentDiskPath(rootDir, component)
  const source = componentAbs && existsSync(componentAbs) ? readFileSync(componentAbs, "utf8") : ""

  const runtimeExports =
    componentAbs && source
      ? collectRuntimeExports(componentAbs, source, component.name)
      : { parts: [component.name], helpers: [] }
  const subPartProps = collectSubPartProps(componentAbs, component.name, runtimeExports.parts)
  const dataSlots = source ? collectMatches(source, /data-slot=["']([a-zA-Z0-9_-]+)["']/g) : []
  const dataAttributes = source
    ? collectMatches(source, /\b(data-[a-z][a-z0-9-]*)\b/g).filter(
        (attr) => attr !== "data-slot" && attr !== "data-testid"
      )
    : []
  const cssVariables = source ? collectMatches(source, /(--[a-z][a-z0-9-]*)/g) : []
  const uiSdkPrimitive = source ? detectUiSdkPrimitive(source, component.name) : undefined
  const uiSdkInfo = readUiSdkDocInfo(rootDir, uiSdkPrimitive)
  const summary =
    readColocatedDocSummary(rootDir, component) ??
    uiSdkInfo.summary ??
    readStoryOrJsDocSummary(rootDir, component, source)
  const importSpecifier = resolveImportSpecifier(pkg, component)

  return {
    packageName: pkg.name,
    importSpecifier,
    exportedParts: runtimeExports.parts,
    exportedHelpers: runtimeExports.helpers,
    subPartProps,
    dataSlots,
    dataAttributes,
    cssVariables,
    uiSdkPrimitive,
    summary,
    inheritedProps: uiSdkInfo.props
  }
}

function buildCompositionTree(rootName: string, parts: ReadonlyArray<string>): string | undefined {
  const children = parts.filter((part) => part !== rootName)
  if (children.length === 0) {
    return undefined
  }
  const lines = [rootName]
  for (let index = 0; index < children.length; index += 1) {
    const branch = index === children.length - 1 ? "└──" : "├──"
    lines.push(`${branch} ${children[index]}`)
  }
  return lines.join("\n")
}

function formatImportBlock(parts: ReadonlyArray<string>, specifier: string): string {
  if (parts.length <= 3) {
    return `import { ${parts.join(", ")} } from "${specifier}";`
  }
  const indented = parts.map((part) => `  ${part},`).join("\n")
  return `import {\n${indented}\n} from "${specifier}";`
}

function appendApiSection(
  lines: Array<string>,
  component: ComponentEntry,
  surface: ComponentDocSurface
): void {
  lines.push("## API Reference", "")
  if (
    component.props.length === 0 &&
    surface.inheritedProps.length === 0 &&
    surface.subPartProps.length === 0
  ) {
    lines.push("- No explicit TypeScript props interface detected.", "")
    return
  }
  for (const prop of component.props) {
    const marker = prop.required ? "" : "?"
    lines.push(`- \`${prop.name}${marker}\` (\`${prop.type}\`)`)
  }
  if (surface.inheritedProps.length > 0) {
    lines.push(
      "",
      `Additional supported props (always import \`${component.name}\` from \`"${surface.importSpecifier}"\`):`,
      "",
      ...surface.inheritedProps
    )
  }
  for (const sub of surface.subPartProps) {
    lines.push("", `### ${sub.part}`, "")
    for (const prop of sub.props) {
      const marker = prop.required ? "" : "?"
      lines.push(`- \`${prop.name}${marker}\` (\`${prop.type}\`)`)
    }
  }
  lines.push("")
}

function appendStylingSection(lines: Array<string>, surface: ComponentDocSurface): void {
  if (
    surface.dataSlots.length === 0 &&
    surface.dataAttributes.length === 0 &&
    surface.cssVariables.length === 0
  ) {
    return
  }
  lines.push("## Styling", "")
  if (surface.dataSlots.length > 0) {
    lines.push(`Slots: ${surface.dataSlots.map((slot) => `\`[data-slot="${slot}"]\``).join(", ")}`, "")
  }
  if (surface.dataAttributes.length > 0) {
    lines.push("Data attributes:", "", ...surface.dataAttributes.map((attr) => `- \`${attr}\``), "")
  }
  if (surface.cssVariables.length > 0) {
    lines.push("CSS variables:", "", ...surface.cssVariables.map((cssVar) => `- \`${cssVar}\``), "")
  }
}

function appendMdxFrontmatter(
  lines: Array<string>,
  component: ComponentEntry,
  surface: ComponentDocSurface
): void {
  lines.push(
    "---",
    `title: ${JSON.stringify(component.title)}`,
    `component: ${JSON.stringify(component.name)}`,
    `import: ${JSON.stringify(surface.importSpecifier)}`,
    `storyFile: ${JSON.stringify(component.storyFile)}`,
    "---",
    ""
  )
}

function appendMdxStories(lines: Array<string>, component: ComponentEntry): void {
  for (const story of component.stories) {
    lines.push(`<Story id="${story.id}" />`, "")
  }
}

function readStorySource(
  rootDir: string,
  component: ComponentEntry,
  maxSourceLines?: number
): string | undefined {
  const storyAbs = resolveStoryDiskPath(rootDir, component.storyFile, component.source)
  if (!existsSync(storyAbs)) {
    return undefined
  }
  const source = readFileSync(storyAbs, "utf8").trimEnd()
  if (!maxSourceLines) {
    return source
  }
  const lines = source.split("\n")
  if (lines.length <= maxSourceLines) {
    return source
  }
  return `${lines.slice(0, maxSourceLines).join("\n")}\n// ... (${lines.length - maxSourceLines} more lines)`
}

export function renderComponentDoc(
  rootDir: string,
  component: ComponentEntry,
  options: RenderComponentDocOptions = {}
): string {
  const format = options.format ?? "md"
  const includeSource = options.includeSource ?? true
  const surface = extractComponentSurface(rootDir, component)
  const lines: Array<string> = []

  if (format === "mdx") {
    appendMdxFrontmatter(lines, component, surface)
  }

  const subtitle = surface.summary
    ? `${surface.summary} (${component.title} — \`${component.componentFile ?? component.storyFile}\`)`
    : `${component.title} — defined in \`${component.componentFile ?? component.storyFile}\`.`

  lines.push(`# ${component.name}`, "")
  if (format === "mdx") {
    appendMdxStories(lines, component)
  }
  lines.push(
    subtitle,
    "",
    "## Import",
    "",
    "```tsx",
    formatImportBlock([...surface.exportedParts, ...surface.exportedHelpers], surface.importSpecifier),
    "```",
    ""
  )

  const tree = buildCompositionTree(component.name, surface.exportedParts)
  if (tree) {
    lines.push("## Composition", "", "```text", tree, "```", "")
  }

  appendApiSection(lines, component, surface)
  appendStylingSection(lines, surface)

  lines.push(
    "## Stories",
    "",
    ...component.stories.map(
      (story) =>
        `- \`${story.id}\` (\`${story.exportName}\`, line ${story.line}) — \`bench verify ${story.id}\``
    ),
    ""
  )

  if (includeSource) {
    const source = readStorySource(rootDir, component, options.maxSourceLines)
    if (source) {
      lines.push(
        "## Usage (CSF 4 Stories)",
        "",
        `\`\`\`tsx title="${component.storyFile}"`,
        source,
        "```",
        ""
      )
    }
  }

  return `${lines.join("\n").trimEnd()}\n`
}

export function renderLlmsIndex(
  rootDir: string,
  manifest: ComponentManifest,
  format: DocFormat = "md"
): string {
  const pkgName = readPackageMeta(rootDir).name ?? "Components"
  const ext = format === "mdx" ? "mdx" : "md"
  const lines: Array<string> = [
    `# ${pkgName}`,
    "",
    "> Agent-first component reference generated from TypeScript props and stories. Read this index first, then open only the component pages you need. Do not read compiled dist files; these docs and TypeScript types are the API.",
    "",
    "## Commands",
    "",
    `- \`bench list --${ext}\` — Print this component index without starting a dev server.`,
    `- \`bench show <Component> --${ext}\` — Print a single component page (imports, composition, props, data attributes, stories).`,
    "- `bench check-docs` — Validate required component docs and block placeholder/slop text.",
    "- `bench render <storyId> --theme both` — Capture 2x screenshots in light and dark mode.",
    "- `bench verify --all` — Check runtime errors, empty renders, layout overflow, and axe-core accessibility across all stories.",
    "",
    "## Layers",
    "",
    ...BENCH_LAYERS.map((layer) => `- **${layer}/** — ${BENCH_LAYER_DESCRIPTIONS[layer]}`),
    "- Data-fetching features belong in the application, not in Bench.",
    "",
    "## Components",
    ""
  ]

  for (const component of manifest.components) {
    const slug = slugify(component.name)
    const surface = extractComponentSurface(rootDir, component)
    const storyLabel = component.stories.length === 1 ? "1 story" : `${component.stories.length} stories`
    const partsNote = surface.exportedParts.length > 1 ? `, ${surface.exportedParts.length} parts` : ""
    const sourceNote = component.source ? ` [${component.source.label}]` : ""
    const summaryText = surface.summary ? ` — ${surface.summary}` : ""
    lines.push(
      `- [${component.name}](./components/${slug}.${ext})${sourceNote}: ${component.title}${summaryText} (${storyLabel}${partsNote}).`
    )
  }
  lines.push("")
  return `${lines.join("\n").trimEnd()}\n`
}

export function generateAgentDocs(
  rootDir: string,
  manifest: ComponentManifest,
  outDir: string,
  format: DocFormat = "md"
): GeneratedAgentDocs {
  const resolvedOut = resolve(rootDir, outDir)
  const componentsDir = join(resolvedOut, "components")
  mkdirSync(componentsDir, { recursive: true })

  const ext = format === "mdx" ? "mdx" : "md"
  const indexContent = renderLlmsIndex(rootDir, manifest, format)
  const indexFile = join(resolvedOut, "llms.txt")
  const readmeFile = join(resolvedOut, "README.md")
  writeFileSync(indexFile, indexContent, "utf8")
  writeFileSync(readmeFile, indexContent, "utf8")

  const componentFiles: Array<string> = []
  for (const component of manifest.components) {
    const filePath = join(componentsDir, `${slugify(component.name)}.${ext}`)
    writeFileSync(filePath, renderComponentDoc(rootDir, component, { includeSource: true, format }), "utf8")
    componentFiles.push(filePath)
  }

  return {
    outDir: resolvedOut,
    indexFile,
    readmeFile,
    componentFiles
  }
}

export type ComponentSearchMatch = {
  name: string
  title: string
  importSpecifier: string
  exportedParts: ReadonlyArray<string>
  summary?: string | undefined
  score: number
}

function tokenizeQuery(query: string): Array<string> {
  return query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 2)
}

function scoreComponentMatch(
  component: ComponentEntry,
  surface: ComponentDocSurface,
  tokens: ReadonlyArray<string>
): number {
  const nameLower = component.name.toLowerCase()
  const titleLower = component.title.toLowerCase()
  const partsLower = surface.exportedParts.map((part) => part.toLowerCase()).join(" ")
  const propsLower = component.props.map((prop) => `${prop.name} ${prop.type}`.toLowerCase()).join(" ")
  const summaryLower = (surface.summary ?? "").toLowerCase()
  const storiesLower = component.stories.map((story) => story.name.toLowerCase()).join(" ")

  let score = 0
  for (const token of tokens) {
    if (nameLower === token) {
      score += 12
    } else if (nameLower.includes(token)) {
      score += 6
    }
    if (partsLower.includes(token)) {
      score += 4
    }
    if (titleLower.includes(token)) {
      score += 3
    }
    if (summaryLower.includes(token)) {
      score += 3
    }
    if (propsLower.includes(token) || storiesLower.includes(token)) {
      score += 2
    }
  }
  return score
}

export function searchComponents(
  rootDir: string,
  manifest: ComponentManifest,
  query: string,
  limit = 10
): ReadonlyArray<ComponentSearchMatch> {
  const tokens = tokenizeQuery(query)
  if (tokens.length === 0) {
    return []
  }

  const scored: Array<ComponentSearchMatch> = []
  for (const component of manifest.components) {
    const surface = extractComponentSurface(rootDir, component)
    const score = scoreComponentMatch(component, surface, tokens)
    if (score > 0) {
      scored.push({
        name: component.name,
        title: component.title,
        importSpecifier: surface.importSpecifier,
        exportedParts: surface.exportedParts,
        summary: surface.summary,
        score
      })
    }
  }

  return scored.toSorted((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, limit)
}

export function renderSearchMarkdown(query: string, matches: ReadonlyArray<ComponentSearchMatch>): string {
  if (matches.length === 0) {
    return `No components matched "${query}". Call list_components to inspect the full catalog.\n`
  }
  const lines: Array<string> = [`# Search results for "${query}"`, ""]
  for (const match of matches) {
    const summaryText = match.summary ? ` — ${match.summary}` : ""
    const parts = match.exportedParts.length > 1 ? ` (parts: ${match.exportedParts.join(", ")})` : ""
    lines.push(`- **${match.name}** (\`${match.importSpecifier}\`, ${match.title})${summaryText}${parts}`)
  }
  lines.push("")
  return lines.join("\n")
}
