import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "bun:test"
import { runBenchAnalysis, validateProposedComposition } from "../src/analyze.ts"
import { runCli } from "../src/cli-commands.ts"
import { buildCompositionGraph } from "../src/composition-graph.ts"
import { buildManifest } from "../src/manifest.ts"
import { buildCompositionPalette, findSimilarComponents } from "../src/similarity.ts"

const tempDirs: Array<string> = []

function createFixtureDesignSystem(): string {
  const dir = mkdtempSync(join(tmpdir(), "bench-analysis-"))
  tempDirs.push(dir)
  mkdirSync(join(dir, "src"), { recursive: true })

  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ name: "@acme/ui", exports: { ".": "./src/index.ts" } }, null, 2),
    "utf8"
  )

  // Primitive: Spinner
  writeFileSync(
    join(dir, "src/Spinner.tsx"),
    `export type SpinnerProps = { size: "sm" | "md" };\nexport function Spinner({ size }: SpinnerProps) { return <span data-slot="spinner" data-size={size} />; }\n`,
    "utf8"
  )
  writeFileSync(
    join(dir, "src/Spinner.stories.tsx"),
    `import { Spinner } from "./Spinner";\nexport default { title: "Primitives/Spinner", component: Spinner, args: { size: "sm" } };\nexport const Default = {};\n`,
    "utf8"
  )

  // Component: Button (uses Spinner)
  writeFileSync(
    join(dir, "src/Button.tsx"),
    [
      'import { Spinner } from "./Spinner";',
      'export type ButtonProps = { variant: "solid" | "ghost"; label: string; loading?: boolean };',
      'export function Button({ variant, label, loading }: ButtonProps) {',
      '  return <button type="button" data-slot="button" data-variant={variant} style={{ color: "var(--ds-fg)" }}>{loading ? <Spinner size="sm" /> : null}<span>{label}</span></button>;',
      "}"
    ].join("\n"),
    "utf8"
  )
  writeFileSync(
    join(dir, "src/Button.stories.tsx"),
    `import { Button } from "./Button";\nexport default { title: "Components/Button", component: Button, args: { variant: "solid", label: "Save" } };\nexport const Default = {};\n`,
    "utf8"
  )

  // Block 1: InviteBanner (near-duplicate of UpgradeBanner)
  writeFileSync(
    join(dir, "src/InviteBanner.tsx"),
    [
      'import { Button } from "./Button";',
      "export type InviteBannerProps = { title: string; description: string; ctaLabel: string; onAction: () => void };",
      "export function InviteBanner({ title, description, ctaLabel, onAction }: InviteBannerProps) {",
      '  return <section data-slot="banner" style={{ background: "var(--ds-surface)", borderRadius: "var(--ds-radius-md)" }}><header><h2>{title}</h2><p>{description}</p></header><Button variant="solid" label={ctaLabel} /></section>;',
      "}"
    ].join("\n"),
    "utf8"
  )
  writeFileSync(
    join(dir, "src/InviteBanner.stories.tsx"),
    `import { InviteBanner } from "./InviteBanner";\nexport default { title: "Blocks/Invite Banner", component: InviteBanner, args: { title: "Invite", description: "Add teammates", ctaLabel: "Send", onAction: () => {} } };\nexport const Default = {};\n`,
    "utf8"
  )

  // Block 2: UpgradeBanner (nearly identical structure, props, and tokens to InviteBanner)
  writeFileSync(
    join(dir, "src/UpgradeBanner.tsx"),
    [
      'import { Button } from "./Button";',
      "export type UpgradeBannerProps = { heading: string; subtitle: string; ctaLabel: string; onAction: () => void };",
      "export function UpgradeBanner({ heading, subtitle, ctaLabel, onAction }: UpgradeBannerProps) {",
      '  return <section data-slot="banner" style={{ background: "var(--ds-surface)", borderRadius: "var(--ds-radius-md)" }}><header><h2>{heading}</h2><p>{subtitle}</p></header><Button variant="solid" label={ctaLabel} /></section>;',
      "}"
    ].join("\n"),
    "utf8"
  )
  writeFileSync(
    join(dir, "src/UpgradeBanner.stories.tsx"),
    `import { UpgradeBanner } from "./UpgradeBanner";\nexport default { title: "Blocks/Upgrade Banner", component: UpgradeBanner, args: { heading: "Upgrade", subtitle: "Unlock more", ctaLabel: "Upgrade", onAction: () => {} } };\nexport const Default = {};\n`,
    "utf8"
  )

  // Smelly Block: BooleanSoupCard (3+ custom booleans + raw <button>)
  writeFileSync(
    join(dir, "src/BooleanSoupCard.tsx"),
    [
      "export type BooleanSoupCardProps = { showHeader?: boolean; hideFooter?: boolean; isCompact?: boolean; hasBorder?: boolean };",
      "export function BooleanSoupCard({ showHeader, hideFooter, isCompact }: BooleanSoupCardProps) {",
      '  return <div data-compact={isCompact}>{showHeader ? <header>Hi</header> : null}<button type="button">Raw</button>{!hideFooter ? <footer>Bye</footer> : null}</div>;',
      "}"
    ].join("\n"),
    "utf8"
  )
  writeFileSync(
    join(dir, "src/BooleanSoupCard.stories.tsx"),
    `import { BooleanSoupCard } from "./BooleanSoupCard";\nexport default { title: "Blocks/Boolean Soup Card", component: BooleanSoupCard, args: {} };\nexport const Default = {};\n`,
    "utf8"
  )

  // Layer-inverting Primitive: BadPrimitive imports a Block!
  writeFileSync(
    join(dir, "src/BadPrimitive.tsx"),
    [
      'import { InviteBanner } from "./InviteBanner";',
      "export function BadPrimitive() { return <InviteBanner title=\"x\" description=\"y\" ctaLabel=\"z\" onAction={() => {}} />; }"
    ].join("\n"),
    "utf8"
  )
  writeFileSync(
    join(dir, "src/BadPrimitive.stories.tsx"),
    `import { BadPrimitive } from "./BadPrimitive";\nexport default { title: "Primitives/Bad Primitive", component: BadPrimitive, args: {} };\nexport const Default = {};\n`,
    "utf8"
  )

  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

describe("Composition graph, similarity engine, palette, and closed-world validator", () => {
  it("builds resolved dependency edges, detects layer inversions, smells, and repeated motifs", () => {
    const dir = createFixtureDesignSystem()
    const manifest = buildManifest({ rootDir: dir })
    const graph = buildCompositionGraph(dir, manifest)

    const button = graph.nodes.find((n) => n.name === "Button")
    const spinner = graph.nodes.find((n) => n.name === "Spinner")
    expect(button?.uses).toContain("primitives-spinner")
    expect(spinner?.usedBy).toContain("components-button")

    // Detects Primitive -> Block layer inversion.
    expect(graph.layerInversions).toHaveLength(1)
    expect(graph.layerInversions[0]?.from).toBe("Primitives/Bad Primitive")
    expect(graph.layerInversions[0]?.to).toBe("Blocks/Invite Banner")

    // Detects boolean-prop-soup and raw-html-reimplementation smells.
    const smellCodes = new Set(graph.smells.map((s) => s.code))
    expect(smellCodes.has("boolean-prop-soup")).toBe(true)
    expect(smellCodes.has("raw-html-reimplementation")).toBe(true)

    // Mines the repeated <section><header><h2><p></header><Button /></section> motif across both banners.
    expect(graph.repeatedMotifs.length).toBeGreaterThan(0)
    const bannerMotif = graph.repeatedMotifs.find((m) =>
      m.occurrences.some((o) => o.component === "InviteBanner") &&
      m.occurrences.some((o) => o.component === "UpgradeBanner")
    )
    expect(bannerMotif).toBeDefined()
  })

  it("detects near-duplicate blocks with high multi-signal similarity and builds a ranked palette", async () => {
    const dir = createFixtureDesignSystem()
    const manifest = buildManifest({ rootDir: dir })
    const report = await findSimilarComponents({ rootDir: dir, manifest, layer: "Blocks" })

    const bannerPair = report.candidatePairs.find(
      (p) =>
        (p.a.name === "InviteBanner" && p.b.name === "UpgradeBanner") ||
        (p.a.name === "UpgradeBanner" && p.b.name === "InviteBanner")
    )
    expect(bannerPair).toBeDefined()
    expect(bannerPair!.combinedScore).toBeGreaterThanOrEqual(0.8)
    expect(bannerPair!.scores.wlJsx).toBeGreaterThanOrEqual(0.9)
    expect(bannerPair!.scores.props).toBeGreaterThanOrEqual(0.9)
    expect(bannerPair!.scores.styleTokens).toBeGreaterThanOrEqual(0.9)
    expect(bannerPair!.sharedDependencies).toContain("components-button")
    expect(bannerPair!.sharedTokens).toContain("--ds-surface")

    const palette = buildCompositionPalette({ rootDir: dir, manifest, query: "button action" })
    expect(palette.primitives.some((p) => p.name === "Spinner")).toBe(true)
    expect(palette.components[0]?.name).toBe("Button")
    expect(palette.components[0]?.importSpecifier).toBe("@acme/ui")
    expect(palette.components[0]?.usedByCount).toBe(2)
  })

  it("validates proposed TSX compositions against the manifest (closed-world anti-hallucination)", () => {
    const dir = createFixtureDesignSystem()
    const manifest = buildManifest({ rootDir: dir })

    const valid = validateProposedComposition({
      rootDir: dir,
      manifest,
      packageName: "@acme/ui",
      code: [
        "```tsx",
        'import { Button } from "@acme/ui";',
        'export function ConfirmBar() { return <Button variant="solid" label="Confirm" />; }',
        "```"
      ].join("\n")
    })
    expect(valid.ok).toBe(true)

    const invalid = validateProposedComposition({
      rootDir: dir,
      manifest,
      packageName: "@acme/ui",
      apiRules: { forbidProps: ["className"] },
      code: [
        'import { Button, FakeCard } from "@acme/ui";',
        'export function Bad() { return <FakeCard><Button className="x" /><button style={{ color: "#ff0000" }}>No</button></FakeCard>; }'
      ].join("\n")
    })
    expect(invalid.ok).toBe(false)
    const codes = new Set(invalid.issues.map((i) => i.code))
    expect(codes.has("HALLUCINATED_IMPORT")).toBe(true)
    expect(codes.has("MISSING_REQUIRED_PROP")).toBe(true)
    expect(codes.has("FORBIDDEN_PROP")).toBe(true)
    expect(codes.has("RAW_HTML_CONTROL")).toBe(true)
    expect(codes.has("HARDCODED_HEX_COLOR")).toBe(true)
  })

  it("runs bench graph, similar, palette, and analyze --offline via CLI", async () => {
    const dir = createFixtureDesignSystem()
    const graphRes = await runCli(["graph", "--plain", "--root", dir])
    expect(graphRes.exitCode).toBe(0)
    expect(graphRes.stdout).toContain("Layer inversions:")

    const similarRes = await runCli(["similar", "--layer", "Blocks", "--plain", "--root", dir])
    expect(similarRes.exitCode).toBe(0)
    expect(similarRes.stdout).toContain("Invite Banner")
    expect(similarRes.stdout).toContain("Upgrade Banner")

    const paletteRes = await runCli(["palette", "--plain", "--root", dir])
    expect(paletteRes.exitCode).toBe(0)
    expect(paletteRes.stdout).toContain("Button")

    const analyzeRes = await runCli(["analyze", "--align", "--offline", "--md", "--root", dir])
    expect(analyzeRes.exitCode).toBe(0)
    expect(analyzeRes.stdout).toContain("# Bench Composition & Alignment Analysis (align, offline)")
    expect(analyzeRes.stdout).toContain("Candidate Alignment Pairs")

    const manifest = buildManifest({ rootDir: dir })
    const analysis = await runBenchAnalysis({ rootDir: dir, manifest, mode: "align", offline: true })
    expect(analysis.execution).toBe("offline")
    expect(analysis.similarity.candidatePairs.length).toBeGreaterThan(0)
  })

  it("avoids false positives on boolean callbacks, multi-export files, Primitives dsCoverage, and slotted Components", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bench-fp-"))
    tempDirs.push(dir)
    mkdirSync(join(dir, "src"), { recursive: true })

    // Primitive: Icon (dsCoverage should be null, not 0)
    writeFileSync(
      join(dir, "src/Icon.tsx"),
      `export type IconProps = { size: "sm" | "md" };\nexport function Icon({ size }: IconProps) { return <svg data-slot="icon" data-size={size} />; }\n`,
      "utf8"
    )
    writeFileSync(
      join(dir, "src/Icon.stories.tsx"),
      `import { Icon } from "./Icon";\nexport default { title: "Primitives/Icon", component: Icon, args: { size: "sm" } };\nexport const Default = {};\n`,
      "utf8"
    )

    // Component with its own data-slot on <button> (should NOT trigger raw-html-reimplementation)
    writeFileSync(
      join(dir, "src/ImageCard.tsx"),
      `export type ImageCardProps = { src: string };\nexport function ImageCard({ src }: ImageCardProps) { return <button type="button" data-slot="image-card"><img src={src} alt="" /></button>; }\n`,
      "utf8"
    )
    writeFileSync(
      join(dir, "src/ImageCard.stories.tsx"),
      `import { ImageCard } from "./ImageCard";\nexport default { title: "Components/Image Card", component: ImageCard, args: { src: "/a.png" } };\nexport const Default = {};\n`,
      "utf8"
    )

    // Block with 4 callbacks returning Promise<boolean> / taking boolean (should NOT trigger boolean-prop-soup)
    writeFileSync(
      join(dir, "src/BoardView.tsx"),
      [
        "export type BoardViewProps = {",
        "  onCreate: () => Promise<boolean>;",
        "  onUpdate: (ok: boolean) => void;",
        "  onDelete: () => Promise<boolean>;",
        "  onToggle: (next: boolean) => Promise<boolean>;",
        "};",
        "export function BoardView(_props: BoardViewProps) { return <section data-slot=\"board\" />; }"
      ].join("\n"),
      "utf8"
    )
    writeFileSync(
      join(dir, "src/BoardView.stories.tsx"),
      `import { BoardView } from "./BoardView";\nexport default { title: "Blocks/Board View", component: BoardView, args: { onCreate: async () => true, onUpdate: () => {}, onDelete: async () => true, onToggle: async () => true } };\nexport const Default = {};\n`,
      "utf8"
    )

    // Multi-export file: TopBar and WindowControls live in the same file but have completely different JSX/tokens
    writeFileSync(
      join(dir, "src/AppLayout.tsx"),
      [
        "export type TopBarProps = { title: string };",
        'export function TopBar({ title }: TopBarProps) { return <header data-slot="top-bar" style={{ background: "var(--ds-bar)" }}><h1>{title}</h1><nav><a href="/">Home</a></nav></header>; }',
        "export type WindowControlsProps = { onClose: () => void };",
        'export function WindowControls({ onClose }: WindowControlsProps) { return <div data-slot="window-controls" style={{ gap: "var(--ds-dot-gap)" }}><span /><span /><span onClick={onClose} /></div>; }'
      ].join("\n"),
      "utf8"
    )
    writeFileSync(
      join(dir, "src/TopBar.stories.tsx"),
      `import { TopBar } from "./AppLayout";\nexport default { title: "Blocks/Top Bar", component: TopBar, args: { title: "App" } };\nexport const Default = {};\n`,
      "utf8"
    )
    writeFileSync(
      join(dir, "src/WindowControls.stories.tsx"),
      `import { WindowControls } from "./AppLayout";\nexport default { title: "Blocks/Window Controls", component: WindowControls, args: { onClose: () => {} } };\nexport const Default = {};\n`,
      "utf8"
    )

    const manifest = buildManifest({ rootDir: dir })
    const graph = buildCompositionGraph(dir, manifest)

    // 1. Primitive dsCoverage is null (n/a)
    expect(graph.nodes.find((n) => n.name === "Icon")?.dsCoverageRatio).toBeNull()

    // 2. Callback props with Promise<boolean> / (ok: boolean) => void do NOT trigger boolean-prop-soup
    expect(graph.smells.filter((s) => s.component === "BoardView" && s.code === "boolean-prop-soup")).toHaveLength(0)

    // 3. Slotted <button data-slot="image-card"> in Components/ does NOT trigger raw-html-reimplementation
    expect(graph.smells.filter((s) => s.component === "ImageCard" && s.code === "raw-html-reimplementation")).toHaveLength(0)

    // 4. Multi-export siblings TopBar and WindowControls are NOT scored as jsx=1, tokens=1 duplicates
    const sim = await findSimilarComponents({ rootDir: dir, manifest, graph, layer: "Blocks", minScore: 0.7 })
    const bogusPair = sim.candidatePairs.find(
      (p) =>
        (p.a.name === "TopBar" && p.b.name === "WindowControls") ||
        (p.a.name === "WindowControls" && p.b.name === "TopBar")
    )
    expect(bogusPair).toBeUndefined()
  })

  it("follows same-file helper components (BotSetup -> BotSetupDraft) and avoids prop-bloat/slot/display-boolean noise", () => {
    const dir = mkdtempSync(join(tmpdir(), "bench-helpers-"))
    tempDirs.push(dir)
    mkdirSync(join(dir, "src"), { recursive: true })

    writeFileSync(
      join(dir, "src/Button.tsx"),
      [
        'import type { ReactNode } from "react";',
        'export type ButtonProps = { variant: "solid" | "ghost"; size: "sm" | "md"; leadingIcon?: ReactNode; trailingIcon?: ReactNode; disabled?: boolean; loading?: boolean; children: ReactNode };',
        'export function Button({ children }: ButtonProps) { return <button type="button" data-slot="button">{children}</button>; }'
      ].join("\n"),
      "utf8"
    )
    writeFileSync(
      join(dir, "src/Button.stories.tsx"),
      `import { Button } from "./Button";\nexport default { title: "Components/Button", component: Button, args: { variant: "solid", size: "md", children: "Ok" } };\nexport const Default = {};\n`,
      "utf8"
    )

    // Standard TextField with 13 total props (mostly standard form props) + TableCell with display booleans
    writeFileSync(
      join(dir, "src/TextField.tsx"),
      [
        "export type TextFieldProps = { label: string; name?: string; value?: string; defaultValue?: string; placeholder?: string; description?: string; error?: string; required?: boolean; disabled?: boolean; readOnly?: boolean; onValueChange?: (v: string) => void; size: 'sm' | 'md'; clearable?: boolean };",
        'export function TextField(_p: TextFieldProps) { return <input data-slot="text-field" />; }'
      ].join("\n"),
      "utf8"
    )
    writeFileSync(
      join(dir, "src/TextField.stories.tsx"),
      `import { TextField } from "./TextField";\nexport default { title: "Components/TextField", component: TextField, args: { label: "Email", size: "md" } };\nexport const Default = {};\n`,
      "utf8"
    )

    writeFileSync(
      join(dir, "src/TableCell.tsx"),
      [
        "export type TableCellProps = { muted?: boolean; mono?: boolean; truncate?: boolean; strong?: boolean };",
        'export function TableCell(_p: TableCellProps) { return <td data-slot="table-cell" />; }'
      ].join("\n"),
      "utf8"
    )
    writeFileSync(
      join(dir, "src/TableCell.stories.tsx"),
      `import { TableCell } from "./TableCell";\nexport default { title: "Components/TableCell", component: TableCell, args: {} };\nexport const Default = {};\n`,
      "utf8"
    )

    // BotSetup delegates to same-file helper BotSetupDraft which composes Button + TextField
    writeFileSync(
      join(dir, "src/BotSetup.tsx"),
      [
        'import { Button } from "./Button";',
        'import { TextField } from "./TextField";',
        'function BotSetupDraft() { return <div><TextField label="Name" size="md" /><Button variant="solid" size="md">Create</Button></div>; }',
        "export function BotSetup() { return <BotSetupDraft />; }"
      ].join("\n"),
      "utf8"
    )
    writeFileSync(
      join(dir, "src/BotSetup.stories.tsx"),
      `import { BotSetup } from "./BotSetup";\nexport default { title: "Blocks/Bot Setup", component: BotSetup, args: {} };\nexport const Default = {};\n`,
      "utf8"
    )

    const manifest = buildManifest({ rootDir: dir })
    const graph = buildCompositionGraph(dir, manifest)

    // BotSetup follows BotSetupDraft and picks up Button + TextField
    const botSetup = graph.nodes.find((n) => n.name === "BotSetup")
    expect(botSetup?.fanOut).toBe(2)
    expect(botSetup?.uses).toContain("components-button")
    expect(botSetup?.uses).toContain("components-text-field")
    expect(botSetup?.dsCoverageRatio).toBeGreaterThan(0)

    // No false smells on Button (2 slots), TextField (standard form props), or TableCell (display booleans)
    expect(graph.smells.filter((s) => s.component === "Button" && s.code === "slot-escape-hatch-sprawl")).toHaveLength(0)
    expect(graph.smells.filter((s) => s.component === "TextField" && s.code === "prop-bloat")).toHaveLength(0)
    expect(graph.smells.filter((s) => s.component === "TableCell" && s.code === "boolean-prop-soup")).toHaveLength(0)
  })

  it("ignores optional-field guards in conditional-jsx-branching while catching true two-way branching, and marks blocks sharing an extracted local shell as already-aligned", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bench-refine-"))
    tempDirs.push(dir)
    mkdirSync(join(dir, "src"), { recursive: true })

    // ContactCard: 6 optional-field presence guards (x ? <span/> : null and x && <span/>) -> NOT multi-mode branching
    writeFileSync(
      join(dir, "src/ContactCard.tsx"),
      `export type ContactCardProps = { name: string; phone?: string; email?: string; subtitle?: string; badge?: string; address?: string; notes?: string };
export function ContactCard({ name, phone, email, subtitle, badge, address, notes }: ContactCardProps) {
  return (
    <div data-slot="contact-card">
      <strong>{name}</strong>
      {phone ? <span>{phone}</span> : null}
      {email ? <span>{email}</span> : null}
      {subtitle ? <span>{subtitle}</span> : undefined}
      {badge && <span>{badge}</span>}
      {address && <span>{address}</span>}
      {notes && <p>{notes}</p>}
    </div>
  );
}
`,
      "utf8"
    )
    writeFileSync(
      join(dir, "src/ContactCard.stories.tsx"),
      `import { ContactCard } from "./ContactCard";\nexport default { title: "Blocks/Contact Card", component: ContactCard, args: { name: "Ada" } };\nexport const Default = {};\n`,
      "utf8"
    )

    // ModeSwitcher: 4 genuine two-way structural branches (cond ? <A/> : <B/>) -> MUST trigger conditional-jsx-branching
    writeFileSync(
      join(dir, "src/ModeSwitcher.tsx"),
      `export type ModeSwitcherProps = { mode: "a" | "b"; compact: boolean; editable: boolean; dense: boolean };
export function ModeSwitcher({ mode, compact, editable, dense }: ModeSwitcherProps) {
  return (
    <div data-slot="mode-switcher">
      {mode === "a" ? <section>A</section> : <article>B</article>}
      {compact ? <span>Compact</span> : <div>Full</div>}
      {editable ? <form>Edit</form> : <p>Read</p>}
      {dense ? <ul><li>Dense</li></ul> : <ol><li>Roomy</li></ol>}
    </div>
  );
}
`,
      "utf8"
    )
    writeFileSync(
      join(dir, "src/ModeSwitcher.stories.tsx"),
      `import { ModeSwitcher } from "./ModeSwitcher";\nexport default { title: "Blocks/Mode Switcher", component: ModeSwitcher, args: { mode: "a", compact: false, editable: false, dense: false } };\nexport const Default = {};\n`,
      "utf8"
    )

    // EmailCell + PropertyCell both already wrap extracted local helper <CellPopoverShell> with distinct domain props
    writeFileSync(
      join(dir, "src/domain-cells.tsx"),
      `import type { ReactNode } from "react";
function CellPopoverShell({ trigger, preview }: { trigger: ReactNode; preview: ReactNode }) {
  return <div data-slot="cell-popover">{trigger}<div>{preview}</div></div>;
}
export type EmailCellProps = { email: string; verified: boolean; onSendEmail?: () => void };
export function EmailCell({ email, verified }: EmailCellProps) {
  return <CellPopoverShell trigger={<span>{email}</span>} preview={<span>{verified ? "Verified" : "Unverified"}</span>} />;
}
export type PropertyCellProps = { address: string; unitCount: number; onOpenProperty?: () => void };
export function PropertyCell({ address, unitCount }: PropertyCellProps) {
  return <CellPopoverShell trigger={<span>{address}</span>} preview={<span>{unitCount}</span>} />;
}
`,
      "utf8"
    )
    writeFileSync(
      join(dir, "src/EmailCell.stories.tsx"),
      `import { EmailCell } from "./domain-cells";\nexport default { title: "Blocks/Email Cell", component: EmailCell, args: { email: "a@b.co", verified: true } };\nexport const Default = {};\n`,
      "utf8"
    )
    writeFileSync(
      join(dir, "src/PropertyCell.stories.tsx"),
      `import { PropertyCell } from "./domain-cells";\nexport default { title: "Blocks/Property Cell", component: PropertyCell, args: { address: "101 Main", unitCount: 4 } };\nexport const Default = {};\n`,
      "utf8"
    )

    const manifest = buildManifest({ rootDir: dir })
    const graph = buildCompositionGraph(dir, manifest)

    // ContactCard has 0 multi-mode branches (optional guards ignored)
    const contactNode = graph.nodes.find((n) => n.name === "ContactCard")
    expect(contactNode?.conditionalBranches).toBe(0)
    expect(graph.smells.filter((s) => s.component === "ContactCard" && s.code === "conditional-jsx-branching")).toHaveLength(0)

    // ModeSwitcher has 4 true two-way branches -> flagged
    const modeNode = graph.nodes.find((n) => n.name === "ModeSwitcher")
    expect(modeNode?.conditionalBranches).toBe(4)
    expect(graph.smells.filter((s) => s.component === "ModeSwitcher" && s.code === "conditional-jsx-branching")).toHaveLength(1)

    // EmailCell <-> PropertyCell recognized as already-aligned via <CellPopoverShell>
    const sim = await findSimilarComponents({ rootDir: dir, manifest, graph, layer: "Blocks", minScore: 0.3 })
    const pair = sim.candidatePairs.find(
      (p) =>
        (p.a.name === "EmailCell" && p.b.name === "PropertyCell") ||
        (p.a.name === "PropertyCell" && p.b.name === "EmailCell")
    )
    expect(pair).toBeDefined()
    expect(pair?.sharedShells).toEqual(["CellPopoverShell"])
    expect(pair?.recommendation).toBe("already-aligned")
  })

  it("ignores SVG/icon geometry switches and supports per-layer graph thresholds + consumer app-screen defaults", () => {
    const dir = mkdtempSync(join(tmpdir(), "bench-svg-screen-"))
    tempDirs.push(dir)
    mkdirSync(join(dir, "src"), { recursive: true })

    // BotAvatar: 4 SVG child switches -> must NOT trigger conditional-jsx-branching
    writeFileSync(
      join(dir, "src/BotAvatar.tsx"),
      `export type BotAvatarProps = { status: "active" | "idle" | "pulse" | "ring"; mood: "happy" | "idle" };
export function BotAvatar({ status, mood }: BotAvatarProps) {
  return (
    <svg viewBox="0 0 24 24">
      {status === "active" ? <circle cx="12" cy="12" r="10" /> : <rect x="2" y="2" width="20" height="20" />}
      {mood === "happy" ? <path d="M8 14s1.5 2 4 2" /> : <line x1="8" y1="15" x2="16" y2="15" />}
      {status === "pulse" ? <animate attributeName="opacity" from="0.4" to="1" /> : <circle cx="12" cy="12" r="2" />}
      {status === "ring" ? <circle cx="12" cy="12" r="11" /> : <g><circle cx="12" cy="12" r="9" /></g>}
    </svg>
  );
}
`,
      "utf8"
    )
    writeFileSync(
      join(dir, "src/BotAvatar.stories.tsx"),
      `import { BotAvatar } from "./BotAvatar";\nexport default { title: "Primitives/Bot Avatar", component: BotAvatar, args: { status: "active", mood: "happy" } };\nexport const Default = {};\n`,
      "utf8"
    )

    // ChannelView: 14 domain props + 5 two-way branches (typical consumer app screen)
    writeFileSync(
      join(dir, "src/ChannelView.tsx"),
      `export type ChannelViewProps = {
  channelId: string; title: string; topic: string; members: string[]; messages: string[];
  draft: string; pinnedCount: number; unreadCount: number; typingUsers: string[];
  onSend: () => void; onEdit: () => void; onDelete: () => void; onPin: () => void; onArchive: () => void;
};
export function ChannelView(p: ChannelViewProps) {
  return (
    <div>
      {p.topic ? <header>{p.topic}</header> : <header>{p.title}</header>}
      {p.pinnedCount > 0 ? <aside>Pinned</aside> : <span />}
      {p.unreadCount > 0 ? <section>Unread</section> : <section>Caught up</section>}
      {p.typingUsers.length > 0 ? <p>Typing</p> : <p>Quiet</p>}
      {p.draft ? <form>{p.draft}</form> : <div>Empty</div>}
    </div>
  );
}
`,
      "utf8"
    )
    writeFileSync(
      join(dir, "src/ChannelView.stories.tsx"),
      `import { ChannelView } from "./ChannelView";\nexport default { title: "Blocks/Channel View", component: ChannelView, args: {} };\nexport const Default = {};\n`,
      "utf8"
    )

    const manifest = buildManifest({ rootDir: dir })

    // Strict DS mode (default): BotAvatar has 0 branches, ChannelView is flagged
    const strictGraph = buildCompositionGraph(dir, manifest)
    expect(strictGraph.nodes.find((n) => n.name === "BotAvatar")?.conditionalBranches).toBe(0)
    expect(strictGraph.smells.filter((s) => s.component === "BotAvatar")).toHaveLength(0)
    expect(strictGraph.smells.filter((s) => s.component === "ChannelView" && s.code === "prop-bloat")).toHaveLength(1)
    expect(strictGraph.smells.filter((s) => s.component === "ChannelView" && s.code === "conditional-jsx-branching")).toHaveLength(1)

    // Consumer app mode (compose: [...]): Blocks defaults relax to 24 props / 12 branches
    const consumerGraph = buildCompositionGraph(dir, manifest, { isConsumerApp: true })
    expect(consumerGraph.smells.filter((s) => s.component === "ChannelView")).toHaveLength(0)

    // Explicit per-layer rules: 0 disables for Blocks
    const customGraph = buildCompositionGraph(dir, manifest, {
      rules: { maxProps: { Blocks: 0 }, maxConditionalBranches: { Blocks: 0 } }
    })
    expect(customGraph.smells.filter((s) => s.component === "ChannelView")).toHaveLength(0)
  })

  it("flags private data-slot and inline layout styles in consumer audit, and flags Examples/* that mint private markup or bypass Blocks/*", async () => {
    const { auditDesignSystemUsage } = await import("../src/audit.ts")
    const dir = mkdtempSync(join(tmpdir(), "bench-bypass-"))
    tempDirs.push(dir)
    mkdirSync(join(dir, "src/primitives"), { recursive: true })
    mkdirSync(join(dir, "src/blocks"), { recursive: true })
    mkdirSync(join(dir, "src/examples"), { recursive: true })
    mkdirSync(join(dir, "app"), { recursive: true })

    for (const name of ["Button", "Icon", "Text", "Badge"]) {
      writeFileSync(
        join(dir, `src/primitives/${name}.tsx`),
        `export function ${name}({ label }: { label?: string }) { return <span data-slot="${name.toLowerCase()}" style={{ display: "inline-flex", gap: "var(--space-2)" }}>{label}</span>; }\n`,
        "utf8"
      )
      writeFileSync(
        join(dir, `src/primitives/${name}.stories.tsx`),
        `import { ${name} } from "./${name}";\nexport default { title: "Primitives/${name}", component: ${name}, args: {} };\nexport const Default = {};\n`,
        "utf8"
      )
    }

    writeFileSync(
      join(dir, "src/blocks/HeaderBar.tsx"),
      `import { Button } from "../primitives/Button";\nexport function HeaderBar() { return <header data-slot="header-bar"><Button label="Save" /></header>; }\n`,
      "utf8"
    )
    writeFileSync(
      join(dir, "src/blocks/HeaderBar.stories.tsx"),
      `import { HeaderBar } from "./HeaderBar";\nexport default { title: "Blocks/Header Bar", component: HeaderBar, args: {} };\nexport const Default = {};\n`,
      "utf8"
    )

    // Hand-rolled Example: mints private data-slot AND composes 4 Primitives with 0 Blocks
    writeFileSync(
      join(dir, "src/examples/HandRolled.stories.tsx"),
      `import { Button } from "../primitives/Button";
import { Icon } from "../primitives/Icon";
import { Text } from "../primitives/Text";
import { Badge } from "../primitives/Badge";
export function HandRolled() {
  return <div><span data-slot="panel-title-inline">Title</span><Button /><Icon /><Text /><Badge /></div>;
}
export default { title: "Examples/Hand Rolled", component: HandRolled };
export const Default = {};
`,
      "utf8"
    )

    // Proper Example: composes Blocks/HeaderBar with no private data-slot
    writeFileSync(
      join(dir, "src/examples/ProperScreen.stories.tsx"),
      `import { HeaderBar } from "../blocks/HeaderBar";
export function ProperScreen() { return <HeaderBar />; }
export default { title: "Examples/Proper Screen", component: ProperScreen };
export const Default = {};
`,
      "utf8"
    )

    // Consumer app file: bad (private data-slot + inline layout style) vs good (dynamic width only)
    writeFileSync(
      join(dir, "app/BadScreen.tsx"),
      `export function BadScreen() {
  return (
    <div style={{ paddingInlineStart: "var(--space-20)" }}>
      <span data-slot="panel-title-inline">Channel</span>
    </div>
  );
}
`,
      "utf8"
    )
    writeFileSync(
      join(dir, "app/GoodScreen.tsx"),
      `export function GoodScreen({ pct }: { pct: number }) {
  return <div style={{ width: \`\${pct}%\` }}>Progress</div>;
}
`,
      "utf8"
    )

    const manifest = buildManifest({ rootDir: dir })

    // 1. Audit: catches private-data-slot + inline-layout-style in BadScreen, ignores GoodScreen & DS primitives
    const audit = auditDesignSystemUsage({ rootDir: dir, manifest, paths: ["src/primitives", "app"] })
    expect(audit.issues.some((i) => i.file === "app/BadScreen.tsx" && i.rule === "private-data-slot")).toBe(true)
    expect(audit.issues.some((i) => i.file === "app/BadScreen.tsx" && i.rule === "inline-layout-style")).toBe(true)
    expect(audit.issues.filter((i) => i.file === "app/GoodScreen.tsx")).toHaveLength(0)
    expect(audit.issues.filter((i) => i.file.startsWith("src/primitives/"))).toHaveLength(0)

    // 2. Graph: catches example-private-markup + example-bypasses-blocks on HandRolled, 0 smells on ProperScreen
    const graph = buildCompositionGraph(dir, manifest)
    expect(graph.smells.some((s) => s.component === "HandRolled" && s.code === "example-private-markup")).toBe(true)
    expect(graph.smells.some((s) => s.component === "HandRolled" && s.code === "example-bypasses-blocks")).toBe(true)
    expect(graph.smells.filter((s) => s.component === "ProperScreen")).toHaveLength(0)
  })
})
