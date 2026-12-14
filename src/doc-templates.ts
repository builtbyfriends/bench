import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { compileSync, createProcessor } from "@mdx-js/mdx"
import { parseSync } from "oxc-parser"
import type { Expression, ObjectExpression } from "oxc-parser"
import { mdxCheckOptions } from "./mdx-check-options.ts"
import { BENCH_LAYERS, BENCH_LAYER_GUIDE, MDX_DOC_SECTIONS } from "./doc-sections.ts"
import { basename, dirname, extname, join, relative, resolve } from "node:path"
import { extractComponentSurface } from "./agent-docs.ts"
import type { DocFormat } from "./agent-docs.ts"
import { buildManifest, resolveStoryDiskPath, slugify } from "./manifest.ts"
import type { ComponentEntry, ComponentManifest } from "./manifest.ts"

export const REQUIRED_DOC_SECTIONS = ["Purpose", "When Not to Use", "Do / Don't", "Accessibility"] as const

export { BENCH_LAYERS, MDX_DOC_SECTIONS } from "./doc-sections.ts"
export type { BenchLayer } from "./doc-sections.ts"

const VALID_LAYERS = new Set<string>(BENCH_LAYERS)

export function isValidLayerTitle(title: string): boolean {
  const top = title.split("/")[0]?.trim() ?? ""
  return VALID_LAYERS.has(top)
}

export type DocIssueCode =
  | "MISSING_DOC"
  | "MISSING_FRONTMATTER"
  | "MISSING_SECTION"
  | "EMPTY_SECTION"
  | "UNFILLED_PLACEHOLDER"
  | "MISSING_DO_DONT"
  | "REPEATS_PAGE"
  | "SLOP_PHRASE"
  | "CODE_ELLIPSIS_STUB"
  | "UNKNOWN_STORY_REF"
  | "SECTION_ORDER"
  | "UNKNOWN_SECTION"
  | "MDX_COMPILE_ERROR"
  | "MDX_EXTRA_MARKUP"
  | "STORY_PLACEMENT"
  | "MISSING_STORY_ARGS"
  | "INVALID_CATEGORY"

export type DocValidationIssue = {
  file: string
  code: DocIssueCode
  message: string
  fix: string
  section?: string
}

export type DocValidationResult = {
  ok: boolean
  file: string
  issues: ReadonlyArray<DocValidationIssue>
}

export type ProjectDocsCheckResult = {
  ok: boolean
  totalComponents: number
  checkedDocs: number
  failedDocs: number
  issues: ReadonlyArray<DocValidationIssue>
}

export type TemplateOptions = {
  name: string
  title?: string | undefined
  importSpecifier?: string | undefined
  storyIds?: ReadonlyArray<string> | undefined
  format?: DocFormat | undefined
  parts?: ReadonlyArray<string> | undefined
}

export type ScaffoldOptions = {
  name: string
  title?: string | undefined
  dir?: string | undefined
  format?: DocFormat | undefined
  withStory?: boolean | undefined
  force?: boolean | undefined
}

export type ScaffoldResult = {
  docFile: string
  storyFile?: string | undefined
  format: DocFormat
  requiredSections: ReadonlyArray<string>
}

const PLACEHOLDER_PATTERNS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: "TODO marker", pattern: /\bTODO\b/ },
  { label: "TBD marker", pattern: /\bTBD\b/ },
  { label: "FIXME marker", pattern: /\bFIXME\b/ },
  { label: "Lorem ipsum", pattern: /\blorem ipsum\b/i },
  { label: "Bracket placeholder", pattern: /\[(?:describe|fill in|insert|replace)[^\]]*\]/i }
]

const SLOP_PHRASES: ReadonlyArray<string> = [
  "this component is used to",
  "a versatile component",
  "easily customize",
  "seamless experience",
  "enhances user experience",
  "provides a clean and modern",
  "intuitive interface",
  "effortlessly"
]

export function renderComponentDocTemplate(options: TemplateOptions): string {
  const format = options.format ?? "mdx"
  const title = options.title ?? `Components/${options.name}`
  const slug = slugify(options.name)
  const importSpecifier = options.importSpecifier ?? `./${options.name}`
  const storyIds =
    options.storyIds && options.storyIds.length > 0 ? options.storyIds : [`${slugify(title)}--default`]
  const importParts = options.parts && options.parts.length > 0 ? options.parts.join(", ") : options.name
  const lines: Array<string> = []

  if (format === "mdx") {
    lines.push(
      "---",
      `title: ${JSON.stringify(title)}`,
      `component: ${JSON.stringify(options.name)}`,
      `import: ${JSON.stringify(importSpecifier)}`,
      "---",
      ""
    )
  }

  if (format === "mdx") {
    lines.push(`import { ${importParts} } from "${importSpecifier}";`, "")
  }
  lines.push(
    `# ${options.name}`,
    "",
    `TODO: One-line summary of what ${options.name} does.`,
    "",
    `TODO: 1–2 sentences explaining when to use ${options.name} and when a native element or simpler alternative is enough.`,
    ""
  )
  if (format === "mdx") {
    lines.push("<Playground />", "")
  }
  lines.push(
    "## Installation",
    "",
    "```bash",
    `npm install ${importSpecifier}`,
    "```",
    "",
    "## Composition",
    "",
    `TODO: Explain how ${options.name}'s parts fit together. Bench renders the linked component tree above this text, so don't draw an ASCII tree.`,
    "",
    "## Usage",
    "",
    "```tsx",
    `import { ${importParts} } from "${importSpecifier}"`,
    "",
    `function Example() {`,
    `  return <${options.name} />`,
    `}`,
    "```",
    "",
    "## Styling",
    "",
    `TODO: Document how to style ${options.name} with data attributes and CSS custom properties.`,
    "",
    "## Data Attributes",
    "",
    `### ${options.name}`,
    `\`[data-slot="${slug}"]\``,
    "",
    `- \`data-disabled\`: Present when ${options.name} is disabled.`,
    "",
    "## API Reference",
    "",
    `${options.name} accepts the props listed above.`,
    "",
    "## Accessibility",
    "",
    `TODO: Document required accessible name, keyboard keys, focus behavior, and ARIA state for ${options.name}.`,
    "",
    "### Tested Behavior",
    "",
    `- TODO: List key keyboard and assistive-technology behaviors verified for ${options.name}.`,
    ""
  )

  if (format !== "mdx") {
    lines.push(
      "## Stories",
      "",
      ...storyIds.map((storyId) => `- \`${storyId}\` — \`bench verify ${storyId}\``),
      ""
    )
    lines.push(`<!-- Required sections: ${REQUIRED_DOC_SECTIONS.join(", ")} (slug: ${slug}) -->`, "")
  }
  return `${lines.join("\n").trimEnd()}\n`
}

export function renderStoryTemplate(name: string, title: string): string {
  return [
    'import { definePreview } from "@builtbyfriends/bench";',
    `import { ${name} } from "./${name}";`,
    "",
    "const preview = definePreview({});",
    "",
    `const meta = preview.meta({`,
    `  title: ${JSON.stringify(title)},`,
    `  component: ${name},`,
    "});",
    "",
    "export default meta;",
    "",
    "export const Default = meta.story({",
    "  args: {},",
    "});",
    ""
  ].join("\n")
}

function findExistingComponent(rootDir: string, name: string): ComponentEntry | undefined {
  const manifest = buildManifest({ rootDir })
  const needle = name.trim().toLowerCase()
  return manifest.components.find((component) => component.name.toLowerCase() === needle)
}

function writeFileGuarded(
  rootDir: string,
  filePath: string,
  content: string,
  force: boolean | undefined,
  kind: string
): void {
  if (existsSync(filePath) && !force) {
    throw new Error(`${kind} already exists: ${relative(rootDir, filePath)} (pass --force to overwrite)`)
  }
  writeFileSync(filePath, content, "utf8")
}

export function scaffoldComponentDocs(rootDir: string, options: ScaffoldOptions): ScaffoldResult {
  const format = options.format ?? "mdx"
  const ext = format === "mdx" ? "mdx" : "md"
  const existing = findExistingComponent(rootDir, options.name)
  const surface = existing ? extractComponentSurface(rootDir, existing) : undefined
  const targetDir = resolve(
    rootDir,
    options.dir ?? (existing ? dirname(existing.storyFile) : "src/components")
  )
  mkdirSync(targetDir, { recursive: true })

  const title = options.title ?? existing?.title ?? `Components/${options.name}`
  if (!isValidLayerTitle(title)) {
    throw new Error(`Invalid title "${title}". Choose one of Bench's canonical layers: ${BENCH_LAYER_GUIDE}`)
  }
  const docPath = join(targetDir, `${options.name}.${ext}`)
  writeFileGuarded(
    rootDir,
    docPath,
    renderComponentDocTemplate({
      name: options.name,
      title,
      format,
      importSpecifier: surface?.importSpecifier,
      parts: surface?.exportedParts,
      storyIds: existing?.stories.map((story) => story.id)
    }),
    options.force,
    "Doc file"
  )

  let storyFile: string | undefined
  if (options.withStory) {
    const storyPath = join(targetDir, `${options.name}.stories.tsx`)
    writeFileGuarded(
      rootDir,
      storyPath,
      renderStoryTemplate(options.name, title),
      options.force,
      "Story file"
    )
    storyFile = relative(rootDir, storyPath).replaceAll("\\", "/")
  }

  return {
    docFile: relative(rootDir, docPath).replaceAll("\\", "/"),
    storyFile,
    format,
    requiredSections: REQUIRED_DOC_SECTIONS
  }
}

function parseSections(content: string): Map<string, string> {
  const sections = new Map<string, string>()
  const lines = content.split("\n")
  let currentHeading: string | undefined
  let buffer: Array<string> = []

  for (const line of lines) {
    const headingMatch = /^##\s+(.+?)\s*$/.exec(line)
    if (headingMatch?.[1]) {
      if (currentHeading) {
        sections.set(currentHeading.toLowerCase(), buffer.join("\n").trim())
      }
      currentHeading = headingMatch[1]
      buffer = []
      continue
    }
    if (currentHeading) {
      buffer.push(line)
    }
  }
  if (currentHeading) {
    sections.set(currentHeading.toLowerCase(), buffer.join("\n").trim())
  }
  return sections
}

function sectionFixHint(
  heading: (typeof MDX_DOC_SECTIONS)[number] | (typeof REQUIRED_DOC_SECTIONS)[number]
): string {
  switch (heading) {
    case "Installation":
      return "Show the package install command for this component."
    case "Composition":
      return "Explain in prose how the component's parts fit together. Bench draws the linked component file tree automatically, so don't draw an ASCII tree."
    case "Usage":
      return "Provide a minimal, runnable JSX usage snippet with real imports."
    case "Styling":
      return "Document how to style states with data attributes and CSS custom properties."
    case "Data Attributes":
      return "List the component's `data-slot` and state `data-*` attributes."
    case "API Reference":
      return "Summarize accepted props; Bench renders the extracted Props table automatically."
    case "Purpose":
      return "Add 1–2 direct sentences stating what the component does and the concrete UI problem it solves."
    case "When Not to Use":
      return "Name the specific sibling component(s) to use instead and when to pick each."
    case "Do / Don't":
      return 'Add a <Do caption="..."> and a <Dont caption="..."> holding live JSX of the component.'
    case "Accessibility":
      return "Document the required accessible name (label/aria-label), keyboard interactions (Tab/Enter/Space/Escape/arrows), focus management, and ARIA state attributes."
  }
}

function checkFrontmatter(file: string, content: string, issues: Array<DocValidationIssue>): void {
  if (extname(file).toLowerCase() !== ".mdx") {
    return
  }
  const match = /^---\n([\s\S]*?)\n---/.exec(content)
  if (!match?.[1]) {
    issues.push({
      file,
      code: "MISSING_FRONTMATTER",
      message: "MDX component doc is missing a YAML frontmatter block at the top of the file.",
      fix: 'Prepend YAML frontmatter at line 1 with `title` and `component`, e.g.:\n---\ntitle: "Components/MyComponent"\ncomponent: "MyComponent"\n---'
    })
    return
  }
  const fm = match[1]
  if (!/^title:\s*\S+/m.test(fm) || !/^component:\s*\S+/m.test(fm)) {
    issues.push({
      file,
      code: "MISSING_FRONTMATTER",
      message: "MDX YAML frontmatter is missing required `title` and/or `component` keys.",
      fix: 'Add both `title: "<Tokens|Primitives|Components|Blocks|Examples>/<Name>"` and `component: "<ComponentName>"` inside the opening `---` frontmatter block.'
    })
    return
  }
  const titleMatch = /^title:\s*["']?([^"'\n]+?)["']?\s*$/m.exec(fm)
  const rawTitle = titleMatch?.[1]?.trim()
  if (rawTitle && !isValidLayerTitle(rawTitle)) {
    const top = rawTitle.split("/")[0]?.trim() || rawTitle
    issues.push({
      file,
      code: "INVALID_CATEGORY",
      message: `Frontmatter title "${rawTitle}" uses category "${top}". Bench enforces the Tokens / Primitives / Components / Blocks (+ optional Examples) design split.`,
      fix: `Change frontmatter \`title\` to start with a canonical layer: ${BENCH_LAYER_GUIDE}`
    })
  }
}

function sectionHeadings(content: string): Array<string> {
  return [...content.matchAll(/^##\s+(.+?)\s*$/gm)].map((match) => match[1] ?? "")
}

function checkMdxStructure(file: string, content: string, issues: Array<DocValidationIssue>): void {
  const headings = sectionHeadings(content)
  const known = new Set<string>(MDX_DOC_SECTIONS.map((heading) => heading.toLowerCase()))
  const usageIndex = headings.findIndex((heading) => heading.toLowerCase() === "usage")
  const stylingIndex = headings.findIndex((heading) => heading.toLowerCase() === "styling")
  const lastRequiredIndex = headings.reduce(
    (last, heading, index) => (known.has(heading.toLowerCase()) ? index : last),
    -1
  )
  for (let index = 0; index < headings.length; index += 1) {
    const heading = headings[index]
    const inFeatureSlot =
      usageIndex !== -1 && index > usageIndex && (stylingIndex === -1 || index < stylingIndex)
    if (heading && !known.has(heading.toLowerCase()) && !inFeatureSlot && index < lastRequiredIndex) {
      issues.push({
        file,
        code: "UNKNOWN_SECTION",
        section: heading,
        message: `Section \`## ${heading}\` appears outside the allowed feature-section slot (between \`## Usage\` and \`## Styling\`) or after \`## Accessibility\`.`,
        fix: `Move \`## ${heading}\` between \`## Usage\` and \`## Styling\`, or after \`## ${MDX_DOC_SECTIONS.at(-1)}\`.`
      })
    }
  }
  const order = headings
    .filter((heading) => known.has(heading.toLowerCase()))
    .map((heading) => heading.toLowerCase())
  const expected = MDX_DOC_SECTIONS.map((heading) => heading.toLowerCase()).filter((heading) =>
    order.includes(heading)
  )
  if (order.join("|") !== expected.join("|")) {
    issues.push({
      file,
      code: "SECTION_ORDER",
      message: `Sections are out of order: ${order.join(", ")}.`,
      fix: `Put the sections in this order: ${MDX_DOC_SECTIONS.join(", ")}.`
    })
  }
  if (!/^#\s+\S/m.test(content)) {
    issues.push({
      file,
      code: "MISSING_SECTION",
      message: "The doc has no `# Title` heading.",
      fix: "Start the body with `# <Component name>` right after the frontmatter."
    })
  }
  try {
    type Node = {
      type: string
      name?: string | null
      value?: string
      children?: Array<Node>
      position?: { start: { line: number } }
    }
    const tree = createProcessor(mdxCheckOptions).parse(content) as Node
    const extras: Array<string> = []
    const visit = (node: Node): void => {
      const isJsx = node.type === "mdxJsxFlowElement" || node.type === "mdxJsxTextElement"
      // Do, Dont, and Playground hold live JSX of the component, so anything inside one is allowed.
      if (isJsx && (node.name === "Do" || node.name === "Dont" || node.name === "Playground")) {
        return
      }
      const isImport =
        node.type === "mdxjsEsm" &&
        /^\s*import\s/.test(node.value ?? "") &&
        !/^\s*export\s/m.test(node.value ?? "")
      if (
        (isJsx && node.name !== "Story") ||
        (node.type === "mdxjsEsm" && !isImport) ||
        node.type === "mdxFlowExpression" ||
        node.type === "mdxTextExpression"
      ) {
        extras.push(
          `${isJsx ? `<${node.name ?? ""}>` : node.type} on line ${node.position?.start.line ?? "?"}`
        )
      }
      node.children?.forEach(visit)
    }
    visit(tree)
    for (const extra of extras) {
      issues.push({
        file,
        code: "MDX_EXTRA_MARKUP",
        message: `The doc adds its own markup or code: ${extra}. A doc is Markdown, imports, <Playground>, <Story> embeds and <Do>/<Dont> examples only.`,
        fix: 'Write it as Markdown under the template\'s sections, and show stories with <Story id="..." />.'
      })
    }
  } catch {
    // A doc that doesn't parse is reported by the compile step below.
  }
  try {
    compileSync(content, mdxCheckOptions)
  } catch (cause: unknown) {
    issues.push({
      file,
      code: "MDX_COMPILE_ERROR",
      message: `The doc doesn't compile as MDX: ${cause instanceof Error ? cause.message : String(cause)}`,
      fix: "Fix the MDX so bench can render it as the component's page (close every tag, escape `{` and `<` in prose)."
    })
  }
}

function checkStoryEmbeds(file: string, content: string, issues: Array<DocValidationIssue>): void {
  const firstSection = content.search(/^##\s/m)
  const playgrounds = [...content.matchAll(/<Playground(?:\s|\/|>)/g)]
  for (const match of playgrounds) {
    if (firstSection !== -1 && (match.index ?? 0) > firstSection) {
      issues.push({
        file,
        code: "STORY_PLACEMENT",
        message: "<Playground> comes after the first section. The props playground belongs at the top of the doc.",
        fix: "Move <Playground /> right under the `# Title` and intro, before `## Installation`."
      })
    }
  }
}

function checkRequiredSections(
  file: string,
  sections: Map<string, string>,
  issues: Array<DocValidationIssue>
): void {
  const required = extname(file).toLowerCase() === ".mdx" ? MDX_DOC_SECTIONS : REQUIRED_DOC_SECTIONS
  for (const heading of required) {
    const body = sections.get(heading.toLowerCase())
    if (body === undefined) {
      issues.push({
        file,
        code: "MISSING_SECTION",
        section: heading,
        message: `Missing required heading \`## ${heading}\`.`,
        fix: `Add a \`## ${heading}\` section. ${sectionFixHint(heading)}`
      })
      continue
    }
    if (body.replaceAll(/\s+/g, " ").trim().length < 20) {
      issues.push({
        file,
        code: "EMPTY_SECTION",
        section: heading,
        message: `Section \`## ${heading}\` is empty or under 20 characters.`,
        fix: `Expand \`## ${heading}\` with concrete, component-specific details. ${sectionFixHint(heading)}`
      })
    }
  }
}

function checkDoDontExamples(
  file: string,
  sections: Map<string, string>,
  issues: Array<DocValidationIssue>
): void {
  const body = sections.get("do / don't")
  if (!body) {
    return
  }
  const hasDo = /<Do\s+caption=["'][^"']{8,}["']/.test(body)
  const hasDont = /<Dont\s+caption=["'][^"']{8,}["']/.test(body)
  if (!hasDo || !hasDont) {
    issues.push({
      file,
      code: "MISSING_DO_DONT",
      section: "Do / Don't",
      message: 'Section `## Do / Don\'t` needs at least one <Do caption="..."> and one <Dont caption="...">.',
      fix: sectionFixHint("Do / Don't")
    })
  }
  if (/^```/m.test(body)) {
    issues.push({
      file,
      code: "REPEATS_PAGE",
      section: "Do / Don't",
      message: "Section `## Do / Don't` has a code block. Bench shows each example's code under it already.",
      fix: "Put the example's JSX inside a <Do> or <Dont> instead of a code block."
    })
  }
  if (/\/\/\s*\.\.\./.test(body)) {
    issues.push({
      file,
      code: "CODE_ELLIPSIS_STUB",
      section: "Do / Don't",
      message: "Section `## Do / Don't` contains a `// ...` ellipsis stub inside a code example.",
      fix: "Replace every `// ...` stub with complete, minimal, runnable JSX and real imports so agents can copy the pattern verbatim."
    })
  }
}

// Bench already draws the anatomy above Composition, so Composition mustn't draw an ASCII/code tree again.
function checkRepeats(file: string, sections: Map<string, string>, issues: Array<DocValidationIssue>): void {
  const composition = sections.get("composition")
  if (composition && /^```/m.test(composition)) {
    issues.push({
      file,
      code: "REPEATS_PAGE",
      section: "Composition",
      message:
        "Section `## Composition` draws the parts as a code block. Bench draws the anatomy above it already.",
      fix: sectionFixHint("Composition")
    })
  }
}

function checkPlaceholdersAndSlop(file: string, content: string, issues: Array<DocValidationIssue>): void {
  for (const { label, pattern } of PLACEHOLDER_PATTERNS) {
    if (pattern.test(content)) {
      issues.push({
        file,
        code: "UNFILLED_PLACEHOLDER",
        message: `Document still contains an unfilled template placeholder (${label}).`,
        fix: `Remove the ${label} and write real documentation derived from the component's TypeScript props, data attributes, and CSF 4 stories (run \`bench show <Component> --md\` to inspect them).`
      })
    }
  }

  const lower = content.toLowerCase()
  for (const phrase of SLOP_PHRASES) {
    if (lower.includes(phrase)) {
      issues.push({
        file,
        code: "SLOP_PHRASE",
        message: `Document contains generic AI filler phrase "${phrase}".`,
        fix: `Delete "${phrase}" and state the exact DOM element, interaction behavior, or constraint instead (e.g., what happens on Escape, focus, disabled, or pending state).`
      })
    }
  }
}

function checkStoryRefs(
  file: string,
  content: string,
  knownStoryIds: ReadonlySet<string> | undefined,
  issues: Array<DocValidationIssue>
): void {
  if (!knownStoryIds) {
    return
  }
  const sampleIds = Array.from(knownStoryIds).slice(0, 5)
  const validHint =
    sampleIds.length > 0
      ? `Valid story IDs include: ${sampleIds.map((id) => `\`${id}\``).join(", ")}.`
      : "Run `bench list` to see available story IDs."
  for (const match of content.matchAll(/<Story\s+[^>]*id=["']([^"']+)["']/g)) {
    const storyId = match[1]
    if (storyId && !knownStoryIds.has(storyId)) {
      issues.push({
        file,
        code: "UNKNOWN_STORY_REF",
        message: `<Story id="${storyId}" /> does not match any CSF 4 story exported in the project.`,
        fix: `Replace \`id="${storyId}"\` with a real story ID from \`bench list\` (or export the missing story in the component's \`.stories.tsx\`). ${validHint}`
      })
    }
  }
}

export function validateComponentDoc(
  file: string,
  content: string,
  knownStoryIds?: ReadonlySet<string>,
  _componentStoryIds: ReadonlyArray<string> = []
): DocValidationResult {
  const issues: Array<DocValidationIssue> = []
  const sections = parseSections(content)
  if (extname(file).toLowerCase() === ".mdx") {
    checkMdxStructure(file, content, issues)
    checkStoryEmbeds(file, content, issues)
  }

  checkFrontmatter(file, content, issues)
  checkRequiredSections(file, sections, issues)
  checkDoDontExamples(file, sections, issues)
  checkRepeats(file, sections, issues)
  checkPlaceholdersAndSlop(file, content, issues)
  checkStoryRefs(file, content, knownStoryIds, issues)

  return {
    ok: issues.length === 0,
    file,
    issues
  }
}

export function resolveDocForComponent(
  rootDir: string,
  component: ComponentEntry,
  docsDir = "docs"
): string | undefined {
  const effectiveRoot = component.source?.rootDir ?? rootDir
  const storyAbs = resolveStoryDiskPath(rootDir, component.storyFile, component.source)
  const storyDir = dirname(storyAbs)
  const base = basename(storyAbs).replace(/\.stories\.[jt]sx?$/, "")
  const slug = slugify(component.name)

  const candidates = [
    join(storyDir, `${component.name}.mdx`),
    join(storyDir, `${component.name}.md`),
    join(storyDir, `${base}.mdx`),
    join(storyDir, `${base}.md`),
    resolve(effectiveRoot, docsDir, "components", `${slug}.mdx`),
    resolve(effectiveRoot, docsDir, "components", `${slug}.md`)
  ]

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate
    }
  }
  return undefined
}

export type CheckProjectDocsOptions = {
  docsDir?: string | undefined
  allowMissing?: boolean | undefined
  requireDocs?: boolean | ReadonlyArray<string> | undefined
}

function unwrapExpr(expr: Expression | null | undefined): Expression | null {
  if (!expr) {
    return null
  }
  if (
    expr.type === "ParenthesizedExpression" ||
    expr.type === "TSAsExpression" ||
    expr.type === "TSSatisfiesExpression"
  ) {
    return unwrapExpr(expr.expression)
  }
  return expr
}

function getObjProp(obj: ObjectExpression, name: string): Expression | undefined {
  for (const prop of obj.properties) {
    if (prop.type !== "Property") {
      continue
    }
    const key =
      prop.key.type === "Identifier"
        ? prop.key.name
        : prop.key.type === "Literal" && typeof prop.key.value === "string"
          ? prop.key.value
          : undefined
    if (key === name) {
      return prop.value
    }
  }
  return undefined
}

function collectObjectKeys(expr: Expression | null | undefined, out: Set<string>): void {
  const unwrapped = unwrapExpr(expr)
  if (unwrapped?.type !== "ObjectExpression") {
    return
  }
  for (const prop of unwrapped.properties) {
    if (prop.type !== "Property") {
      continue
    }
    if (prop.key.type === "Identifier") {
      out.add(prop.key.name)
    } else if (prop.key.type === "Literal" && typeof prop.key.value === "string") {
      out.add(prop.key.value)
    }
  }
}

function extractStoryArgsObject(expr: Expression | null | undefined): ObjectExpression | null {
  const unwrapped = unwrapExpr(expr)
  if (!unwrapped) {
    return null
  }
  if (unwrapped.type === "ObjectExpression") {
    return unwrapped
  }
  if (unwrapped.type === "CallExpression") {
    const first = unwrapped.arguments[0]
    if (first && first.type !== "SpreadElement") {
      const arg = unwrapExpr(first)
      if (arg?.type === "ObjectExpression") {
        return arg
      }
    }
  }
  return null
}

function checkRequiredStoryArgs(
  rootDir: string,
  component: ComponentEntry,
  issues: Array<DocValidationIssue>
): void {
  const requiredProps = component.props.filter((prop) => prop.required).map((prop) => prop.name)
  if (requiredProps.length === 0) {
    return
  }
  const absStoryFile = resolve(rootDir, component.storyFile)
  if (!existsSync(absStoryFile)) {
    return
  }
  const source = readFileSync(absStoryFile, "utf8")
  const parsed = parseSync(absStoryFile, source)
  let metaObj: ObjectExpression | null = null
  const storyObjs: Array<{ name: string; obj: ObjectExpression }> = []

  for (const stmt of parsed.program.body) {
    if (stmt.type === "VariableDeclaration") {
      for (const decl of stmt.declarations) {
        if (decl.id.type === "Identifier" && decl.id.name === "meta") {
          metaObj = extractStoryArgsObject(decl.init)
        }
      }
    } else if (stmt.type === "ExportDefaultDeclaration" && stmt.declaration.type !== "FunctionDeclaration" && stmt.declaration.type !== "ClassDeclaration" && stmt.declaration.type !== "TSInterfaceDeclaration") {
      const candidate = extractStoryArgsObject(stmt.declaration as Expression)
      if (candidate) {
        metaObj = candidate
      }
    } else if (stmt.type === "ExportNamedDeclaration" && stmt.declaration?.type === "VariableDeclaration") {
      for (const decl of stmt.declaration.declarations) {
        if (decl.id.type === "Identifier") {
          const obj = extractStoryArgsObject(decl.init)
          if (obj) {
            storyObjs.push({ name: decl.id.name, obj })
          }
        }
      }
    }
  }

  if (!metaObj || !getObjProp(metaObj, "component")) {
    return
  }

  const defaultStory =
    storyObjs.find((entry) => /^(?:default|overview)$/i.test(entry.name)) ?? storyObjs[0]
  if (defaultStory && getObjProp(defaultStory.obj, "render")) {
    return
  }

  const suppliedArgs = new Set<string>()
  collectObjectKeys(getObjProp(metaObj, "args"), suppliedArgs)
  if (defaultStory) {
    collectObjectKeys(getObjProp(defaultStory.obj, "args"), suppliedArgs)
  }

  const missing = requiredProps.filter((name) => !suppliedArgs.has(name))
  if (missing.length > 0) {
    issues.push({
      file: component.storyFile,
      code: "MISSING_STORY_ARGS",
      message: `Component \`${component.name}\` has required prop(s) missing from \`meta.args\` / default story \`args\`: ${missing.map((n) => `\`${n}\``).join(", ")}.`,
      fix: `Add realistic values for ${missing.map((n) => `\`${n}\``).join(", ")} in \`meta.args\` or the default story's \`args\` in \`${component.storyFile}\` so Bench's <Playground /> mounts a valid component.`
    })
  }
}

export function checkProjectDocs(
  rootDir: string,
  manifest: ComponentManifest,
  options: CheckProjectDocsOptions = {}
): ProjectDocsCheckResult {
  const docsDir = options.docsDir ?? "docs"
  const allowMissing = options.allowMissing ?? options.requireDocs === false
  const requiredLayers = Array.isArray(options.requireDocs) ? new Set(options.requireDocs) : null
  const knownStoryIds = new Set(manifest.stories.map((story) => story.id))
  const issues: Array<DocValidationIssue> = []
  let checkedDocs = 0
  let failedDocs = 0

  const localComponents = manifest.components.filter((component) => !component.source)
  for (const component of localComponents) {
    const isExample = component.title.split("/")[0]?.trim() === "Examples"
    const storyIssues: Array<DocValidationIssue> = []
    if (!isValidLayerTitle(component.title)) {
      const top = component.title.split("/")[0]?.trim() || component.title
      storyIssues.push({
        file: component.storyFile,
        code: "INVALID_CATEGORY",
        message: `Story title "${component.title}" uses category "${top}". Bench enforces the Tokens / Primitives / Components / Blocks (+ optional Examples) design split.`,
        fix: `Change the story \`title\` in \`${component.storyFile}\` to start with a canonical layer: ${BENCH_LAYER_GUIDE}`
      })
    }
    if (!isExample) {
      checkRequiredStoryArgs(rootDir, component, storyIssues)
    }
    issues.push(...storyIssues)

    const docAbs = resolveDocForComponent(rootDir, component, docsDir)
    if (!docAbs) {
      const topLayer = component.title.split("/")[0]?.trim() ?? ""
      const layerRequiresDoc = requiredLayers ? requiredLayers.has(topLayer) : !isExample
      if (!allowMissing && layerRequiresDoc) {
        failedDocs += 1
        issues.push({
          file: component.storyFile,
          code: "MISSING_DOC",
          message: `Component \`${component.name}\` has stories in \`${component.storyFile}\` but no required \`.mdx\`/\`.md\` doc.`,
          fix: `Run \`bench new ${component.name} --dir ${dirname(component.storyFile)} --title ${JSON.stringify(component.title)} --format mdx\`, fill every \`TODO\` section using \`bench show ${component.name} --md\`, then re-run \`bench check-docs\`.`
        })
      }
      continue
    }

    checkedDocs += 1
    const relPath = relative(rootDir, docAbs).replaceAll("\\", "/")
    const result = validateComponentDoc(
      relPath,
      readFileSync(docAbs, "utf8"),
      knownStoryIds,
      component.stories.map((story) => story.id)
    )
    if (!result.ok || storyIssues.length > 0) {
      failedDocs += 1
      issues.push(...result.issues)
    }
  }

  return {
    ok: issues.length === 0,
    totalComponents: localComponents.length,
    checkedDocs,
    failedDocs,
    issues
  }
}
