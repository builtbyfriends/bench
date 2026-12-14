import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { auditDesignSystemUsage } from "./audit.ts"
import type { AuditReport } from "./audit.ts"
import { buildCompositionGraph } from "./composition-graph.ts"
import type { CompositionGraph } from "./composition-graph.ts"
import type { ResolvedBenchConfig } from "./config.ts"
import { checkProjectDocs } from "./doc-templates.ts"
import type { ProjectDocsCheckResult } from "./doc-templates.ts"
import type { ComponentManifest } from "./manifest.ts"
import { findSimilarComponents } from "./similarity.ts"
import type { SimilarityReport } from "./similarity.ts"

export type InitBenchOptions = {
  rootDir: string
  title?: string | undefined
  packageName?: string | undefined
  force?: boolean | undefined
}

export type InitBenchResult = {
  rootDir: string
  created: ReadonlyArray<string>
  skipped: ReadonlyArray<string>
}

export type BenchCheckOptions = {
  rootDir: string
  config: ResolvedBenchConfig
  manifest: ComponentManifest
  docsDir?: string | undefined
  allowMissingDocs?: boolean | undefined
  duplicateThreshold?: number | undefined
  strictDuplicates?: boolean | undefined
}

export type BenchCheckReport = {
  ok: boolean
  rootDir: string
  summary: {
    docsOk: boolean
    docIssues: number
    auditOk: boolean
    auditIssues: number
    graphOk: boolean
    layerInversions: number
    cycles: number
    smells: number
    duplicateBlocks: number
  }
  docs: ProjectDocsCheckResult
  audit: AuditReport
  graph: {
    totalComponents: number
    layerInversions: CompositionGraph["layerInversions"]
    cycles: CompositionGraph["cycles"]
    smells: CompositionGraph["smells"]
    repeatedMotifs: CompositionGraph["repeatedMotifs"]
  }
  similar: {
    threshold: number
    duplicateBlocks: SimilarityReport["candidatePairs"]
  }
}

function writeStarterFile(
  rootDir: string,
  relPath: string,
  content: string,
  force: boolean,
  created: Array<string>,
  skipped: Array<string>
): void {
  const abs = resolve(rootDir, relPath)
  if (existsSync(abs) && !force) {
    skipped.push(relPath)
    return
  }
  mkdirSync(dirname(abs), { recursive: true })
  writeFileSync(abs, content, "utf8")
  created.push(relPath)
}

export function initBenchProject(options: InitBenchOptions): InitBenchResult {
  const rootDir = resolve(options.rootDir)
  const title = options.title ?? "Design System"
  const pkg = options.packageName ?? "@design-system/ui"
  const force = options.force ?? false
  const created: Array<string> = []
  const skipped: Array<string> = []

  writeStarterFile(
    rootDir,
    "bench.config.json",
    `${JSON.stringify(
      {
        title,
        packageName: pkg,
        stories: ["src/**/*.stories.tsx"],
        api: {
          requireProps: ["variant", "size", "tone"],
          forbidProps: ["className", "style"]
        }
      },
      null,
      2
    )}\n`,
    force,
    created,
    skipped
  )

  writeStarterFile(
    rootDir,
    "bench.setup.tsx",
    ['import "./src/tokens/tokens.css"', "", "export const decorators = []", ""].join("\n"),
    force,
    created,
    skipped
  )

  writeStarterFile(
    rootDir,
    "src/tokens/tokens.css",
    [
      ":root {",
      "  color-scheme: light dark;",
      "  --ds-surface: light-dark(oklch(1 0 0), oklch(0.17 0 0));",
      "  --ds-fg: light-dark(oklch(0.16 0 0), oklch(0.96 0 0));",
      "  --ds-solid-bg: light-dark(oklch(0.2 0 0), oklch(0.95 0 0));",
      "  --ds-solid-fg: light-dark(oklch(0.99 0 0), oklch(0.15 0 0));",
      "  --ds-destructive-bg: light-dark(oklch(0.53 0.21 27), oklch(0.5 0.21 27));",
      "  --ds-destructive-fg: oklch(0.99 0 0);",
      "  --ds-border: light-dark(oklch(0.88 0 0), oklch(0.28 0 0));",
      "  --ds-radius-sm: 6px;",
      "  --ds-radius-md: 8px;",
      "  --ds-space-2: 8px;",
      "  --ds-space-3: 12px;",
      "}",
      ""
    ].join("\n"),
    force,
    created,
    skipped
  )

  writeStarterFile(
    rootDir,
    "src/primitives/Spinner.tsx",
    [
      'export type SpinnerSize = "sm" | "md"',
      "",
      "export type SpinnerProps = {",
      "  size: SpinnerSize",
      "}",
      "",
      "export function Spinner({ size }: SpinnerProps) {",
      '  const px = size === "sm" ? 14 : 18',
      "  return (",
      '    <span',
      '      role="status"',
      '      aria-label="Loading"',
      '      data-slot="spinner"',
      "      data-size={size}",
      "      style={{",
      '        display: "inline-block",',
      "        width: px,",
      "        height: px,",
      '        border: "2px solid currentColor",',
      '        borderTopColor: "transparent",',
      '        borderRadius: "9999px"',
      "      }}",
      "    />",
      "  )",
      "}",
      ""
    ].join("\n"),
    force,
    created,
    skipped
  )

  writeStarterFile(
    rootDir,
    "src/primitives/Spinner.stories.tsx",
    [
      'import { definePreview } from "@builtbyfriends/bench"',
      'import { Spinner } from "./Spinner"',
      "",
      "const preview = definePreview({})",
      "",
      "const meta = preview.meta({",
      '  title: "Primitives/Spinner",',
      "  component: Spinner,",
      '  args: { size: "md" }',
      "})",
      "",
      "export default meta",
      "",
      "export const Default = meta.story({})",
      ""
    ].join("\n"),
    force,
    created,
    skipped
  )

  writeStarterFile(
    rootDir,
    "src/primitives/Spinner.mdx",
    [
      "---",
      'title: "Primitives/Spinner"',
      'component: "Spinner"',
      `import: ${JSON.stringify(pkg)}`,
      "---",
      "",
      "# Spinner",
      "",
      "Indicate indeterminate in-flight activity inline inside controls or compact surfaces.",
      "",
      "<Playground />",
      "",
      "## Installation",
      "",
      "```bash",
      `bun add ${pkg}`,
      "```",
      "",
      "## Composition",
      "",
      "Spinner renders a single semantic `span[role=\"status\"]` with `data-slot=\"spinner\"` and no child components.",
      "",
      "## Usage",
      "",
      "```tsx",
      `import { Spinner } from ${JSON.stringify(pkg)}`,
      "",
      "export function LoadingIndicator() {",
      '  return <Spinner size="sm" />',
      "}",
      "```",
      "",
      "## Styling",
      "",
      "Spinner inherits `currentColor` from its parent control and scales strictly via the required `size` prop.",
      "",
      "## Data Attributes",
      "",
      "### Spinner",
      '`[data-slot="spinner"]`',
      "",
      '- `data-size`: Active diameter token (`"sm"` | `"md"`).',
      "",
      "## API Reference",
      "",
      "Spinner requires an explicit `size` prop and does not accept raw `className` or `style` overrides.",
      "",
      "## Accessibility",
      "",
      'Spinner sets `role="status"` and `aria-label="Loading"` so assistive technology announces pending work without stealing focus.',
      ""
    ].join("\n"),
    force,
    created,
    skipped
  )

  writeStarterFile(
    rootDir,
    "src/components/Button.tsx",
    [
      'import type { ReactNode } from "react"',
      'import { Spinner } from "../primitives/Spinner"',
      "",
      'export type ButtonVariant = "solid" | "secondary" | "destructive"',
      'export type ButtonSize = "sm" | "md"',
      "",
      "export type ButtonProps = {",
      "  variant: ButtonVariant",
      "  size: ButtonSize",
      "  loading?: boolean",
      "  disabled?: boolean",
      "  onClick?: () => void",
      "  children: ReactNode",
      "}",
      "",
      "export function Button({ variant, size, loading, disabled, onClick, children }: ButtonProps) {",
      "  const background =",
      '    variant === "solid"',
      '      ? "var(--ds-solid-bg)"',
      '      : variant === "destructive"',
      '        ? "var(--ds-destructive-bg)"',
      '        : "var(--ds-surface)"',
      "  const color =",
      '    variant === "solid"',
      '      ? "var(--ds-solid-fg)"',
      '      : variant === "destructive"',
      '        ? "var(--ds-destructive-fg)"',
      '        : "var(--ds-fg)"',
      "  return (",
      "    <button",
      '      type="button"',
      '      data-slot="button"',
      "      data-variant={variant}",
      "      data-size={size}",
      "      aria-busy={loading || undefined}",
      "      disabled={disabled || loading}",
      "      onClick={onClick}",
      "      style={{",
      '        display: "inline-flex",',
      '        alignItems: "center",',
      '        gap: "var(--ds-space-2)",',
      '        height: size === "sm" ? 28 : 34,',
      '        padding: "0 var(--ds-space-3)",',
      '        borderRadius: "var(--ds-radius-sm)",',
      '        border: "1px solid var(--ds-border)",',
      "        background,",
      "        color,",
      '        cursor: disabled || loading ? "not-allowed" : "pointer"',
      "      }}",
      "    >",
      '      {loading ? <Spinner size="sm" /> : null}',
      '      <span data-slot="button-label">{children}</span>',
      "    </button>",
      "  )",
      "}",
      ""
    ].join("\n"),
    force,
    created,
    skipped
  )

  writeStarterFile(
    rootDir,
    "src/components/Button.stories.tsx",
    [
      'import { definePreview } from "@builtbyfriends/bench"',
      'import { Button } from "./Button"',
      "",
      "const preview = definePreview({})",
      "",
      "const meta = preview.meta({",
      '  title: "Components/Button",',
      "  component: Button,",
      '  args: { variant: "solid", size: "md", children: "Save changes" }',
      "})",
      "",
      "export default meta",
      "",
      "export const Default = meta.story({})",
      ""
    ].join("\n"),
    force,
    created,
    skipped
  )

  writeStarterFile(
    rootDir,
    "src/components/Button.mdx",
    [
      "---",
      'title: "Components/Button"',
      'component: "Button"',
      `import: ${JSON.stringify(pkg)}`,
      "---",
      "",
      "# Button",
      "",
      "Trigger a primary, secondary, or destructive action with explicit visual weight and loading feedback.",
      "",
      "<Playground />",
      "",
      "## Installation",
      "",
      "```bash",
      `bun add ${pkg}`,
      "```",
      "",
      "## Composition",
      "",
      "Button composes a native `<button>` with a `button-label` span and an optional leading `Spinner` primitive when `loading` is true.",
      "",
      "## Usage",
      "",
      "```tsx",
      `import { Button } from ${JSON.stringify(pkg)}`,
      "",
      "export function SaveAction() {",
      '  return <Button variant="solid" size="md">Save changes</Button>',
      "}",
      "```",
      "",
      "## Styling",
      "",
      "Button reads semantic `--ds-*` tokens from `src/tokens/tokens.css` and switches automatically across light and dark modes.",
      "",
      "## Data Attributes",
      "",
      "### Button",
      '`[data-slot="button"]`',
      "",
      '- `data-variant`: Active visual weight (`"solid"` | `"secondary"` | `"destructive"`).',
      '- `data-size`: Active control height (`"sm"` | `"md"`).',
      "",
      "## API Reference",
      "",
      "Button requires explicit `variant` and `size` props so callers never rely on hidden defaults.",
      "",
      "## Accessibility",
      "",
      'Native `<button type="button">` provides keyboard focus, Enter/Space activation, `disabled`, and `aria-busy="true"` while loading.',
      ""
    ].join("\n"),
    force,
    created,
    skipped
  )

  writeStarterFile(
    rootDir,
    "src/blocks/ActionBar.tsx",
    [
      'import { Button } from "../components/Button"',
      "",
      "export type ActionBarProps = {",
      "  primaryLabel: string",
      "  secondaryLabel: string",
      "  onPrimary?: () => void",
      "  onSecondary?: () => void",
      "}",
      "",
      "export function ActionBar({ primaryLabel, secondaryLabel, onPrimary, onSecondary }: ActionBarProps) {",
      "  return (",
      '    <div data-slot="action-bar" style={{ display: "flex", gap: "var(--ds-space-2)" }}>',
      '      <Button variant="secondary" size="md" onClick={onSecondary}>{secondaryLabel}</Button>',
      '      <Button variant="solid" size="md" onClick={onPrimary}>{primaryLabel}</Button>',
      "    </div>",
      "  )",
      "}",
      ""
    ].join("\n"),
    force,
    created,
    skipped
  )

  writeStarterFile(
    rootDir,
    "src/blocks/ActionBar.stories.tsx",
    [
      'import { definePreview } from "@builtbyfriends/bench"',
      'import { ActionBar } from "./ActionBar"',
      "",
      "const preview = definePreview({})",
      "",
      "const meta = preview.meta({",
      '  title: "Blocks/Action Bar",',
      "  component: ActionBar,",
      '  args: { primaryLabel: "Save changes", secondaryLabel: "Cancel" }',
      "})",
      "",
      "export default meta",
      "",
      "export const Default = meta.story({})",
      ""
    ].join("\n"),
    force,
    created,
    skipped
  )

  writeStarterFile(
    rootDir,
    "src/blocks/ActionBar.mdx",
    [
      "---",
      'title: "Blocks/Action Bar"',
      'component: "ActionBar"',
      `import: ${JSON.stringify(pkg)}`,
      "---",
      "",
      "# ActionBar",
      "",
      "Pair a secondary cancel button with one primary confirmation button in forms and dialogs.",
      "",
      "<Playground />",
      "",
      "## Installation",
      "",
      "```bash",
      `bun add ${pkg}`,
      "```",
      "",
      "## Composition",
      "",
      "ActionBar composes two `Button` components (one `secondary`, one `solid`) inside a tokenized horizontal container.",
      "",
      "## Usage",
      "",
      "```tsx",
      `import { ActionBar } from ${JSON.stringify(pkg)}`,
      "",
      "export function FormFooter() {",
      '  return <ActionBar secondaryLabel="Cancel" primaryLabel="Save changes" />',
      "}",
      "```",
      "",
      "## Styling",
      "",
      "ActionBar spaces its actions with `--ds-space-2` and exposes `[data-slot=\"action-bar\"]`.",
      "",
      "## Data Attributes",
      "",
      "### ActionBar",
      '`[data-slot="action-bar"]`',
      "",
      "## API Reference",
      "",
      "ActionBar requires explicit `primaryLabel` and `secondaryLabel` strings.",
      "",
      "## Accessibility",
      "",
      "Both actions inherit native button keyboard focus and activation semantics from `Button`.",
      ""
    ].join("\n"),
    force,
    created,
    skipped
  )

  writeStarterFile(
    rootDir,
    "src/examples/SettingsExample.stories.tsx",
    [
      'import { definePreview } from "@builtbyfriends/bench"',
      'import { ActionBar } from "../blocks/ActionBar"',
      "",
      "const preview = definePreview({})",
      "",
      "const meta = preview.meta({",
      '  title: "Examples/Settings Footer"',
      "})",
      "",
      "export default meta",
      "",
      "export const Default = meta.story({",
      '  render: () => <ActionBar secondaryLabel="Discard" primaryLabel="Publish" />',
      "})",
      ""
    ].join("\n"),
    force,
    created,
    skipped
  )

  return {
    rootDir,
    created,
    skipped
  }
}

export async function runBenchCheck(options: BenchCheckOptions): Promise<BenchCheckReport> {
  const duplicateThreshold = options.duplicateThreshold ?? 0.78
  const docs = checkProjectDocs(options.rootDir, options.manifest, {
    docsDir: options.docsDir ?? "docs",
    allowMissing: options.allowMissingDocs,
    requireDocs: options.config.requireDocs
  })
  const audit = auditDesignSystemUsage({
    rootDir: options.rootDir,
    manifest: options.manifest,
    paths: options.config.auditPaths,
    ignore: options.config.auditIgnore,
    packageName: options.config.packageName,
    api: options.config.api
  })
  const graph = buildCompositionGraph(options.rootDir, options.manifest, {
    rules: options.config.graph,
    isConsumerApp: options.config.composed.length > 0
  })
  const similar = await findSimilarComponents({
    rootDir: options.rootDir,
    manifest: options.manifest,
    graph,
    layer: "Blocks",
    minScore: duplicateThreshold
  })

  const actionableDuplicates = similar.candidatePairs.filter(
    (pair) => pair.recommendation !== "already-aligned"
  )
  const graphOk =
    graph.layerInversions.length === 0 && graph.cycles.length === 0 && graph.smells.length === 0
  const duplicatesOk = options.strictDuplicates ? actionableDuplicates.length === 0 : true
  const ok = docs.ok && audit.issueCount === 0 && graphOk && duplicatesOk

  return {
    ok,
    rootDir: options.rootDir,
    summary: {
      docsOk: docs.ok,
      docIssues: docs.issues.length,
      auditOk: audit.issueCount === 0,
      auditIssues: audit.issueCount,
      graphOk,
      layerInversions: graph.layerInversions.length,
      cycles: graph.cycles.length,
      smells: graph.smells.length,
      duplicateBlocks: actionableDuplicates.length
    },
    docs,
    audit,
    graph: {
      totalComponents: graph.totalComponents,
      layerInversions: graph.layerInversions,
      cycles: graph.cycles,
      smells: graph.smells,
      repeatedMotifs: graph.repeatedMotifs
    },
    similar: {
      threshold: duplicateThreshold,
      duplicateBlocks: actionableDuplicates
    }
  }
}

export function formatBenchCheckPlain(report: BenchCheckReport): string {
  const mark = (pass: boolean): string => (pass ? "✓" : "✗")
  const lines: Array<string> = [
    `Bench Rails Check: ${report.ok ? "PASSED" : "FAILED"}`,
    `  ${mark(report.summary.docsOk)} docs         ${report.summary.docIssues} issue(s) (${report.docs.checkedDocs}/${report.docs.totalComponents} checked)`,
    `  ${mark(report.summary.auditOk)} audit        ${report.summary.auditIssues} issue(s) (${report.audit.filesScanned} files)`,
    `  ${mark(report.summary.graphOk)} graph        ${report.summary.layerInversions} layer inversion(s), ${report.summary.cycles} cycle(s), ${report.summary.smells} smell(s)`,
    `  ${report.summary.duplicateBlocks === 0 ? "✓" : "!"} duplicates   ${report.summary.duplicateBlocks} high-similarity block pair(s) (>= ${report.similar.threshold})`
  ]

  if (report.docs.issues.length > 0) {
    lines.push("", "Doc issues:")
    for (const issue of report.docs.issues) {
      lines.push(`  ✗ [${issue.code}] ${issue.file}: ${issue.message}`)
    }
  }
  if (report.audit.issues.length > 0) {
    lines.push("", "Audit issues:")
    for (const issue of report.audit.issues) {
      lines.push(`  ✗ [${issue.rule}] ${issue.file}:${issue.line} — ${issue.suggestion}`)
    }
  }
  if (report.graph.layerInversions.length > 0) {
    lines.push("", "Layer inversions:")
    for (const inv of report.graph.layerInversions) {
      lines.push(`  ✗ ${inv.message}`)
    }
  }
  if (report.graph.cycles.length > 0) {
    lines.push("", "Circular dependencies:")
    for (const cycle of report.graph.cycles) {
      lines.push(`  ✗ ${cycle.join(" ↔ ")}`)
    }
  }
  if (report.graph.smells.length > 0) {
    lines.push("", "Composition smells:")
    for (const smell of report.graph.smells) {
      lines.push(`  ✗ [${smell.code}] ${smell.component}: ${smell.message}`)
    }
  }
  if (report.similar.duplicateBlocks.length > 0) {
    lines.push("", "Duplicate block candidates:")
    for (const pair of report.similar.duplicateBlocks) {
      lines.push(
        `  ! ${pair.a.title} ↔ ${pair.b.title} (score=${pair.combinedScore}, ${pair.recommendation})`
      )
    }
  }

  return `${lines.join("\n")}\n`
}

export function formatInitPlain(result: InitBenchResult): string {
  const relRoot = relative(process.cwd(), result.rootDir) || "."
  const lines: Array<string> = [`Initialized Bench design system in ${relRoot}`]
  if (result.created.length > 0) {
    lines.push("", "Created:")
    for (const file of result.created) {
      lines.push(`  + ${join(file)}`)
    }
  }
  if (result.skipped.length > 0) {
    lines.push("", "Skipped (already exist; pass --force to overwrite):")
    for (const file of result.skipped) {
      lines.push(`  • ${file}`)
    }
  }
  lines.push("", "Next steps:", "  1. Run `bench check --plain`", "  2. Run `bench dev`")
  return `${lines.join("\n")}\n`
}
