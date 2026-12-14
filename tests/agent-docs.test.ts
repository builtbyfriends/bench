import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "bun:test"
import { runCli } from "../src/cli-commands.ts"

const tempDirs: Array<string> = []

function createFixtureDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "bench-agent-docs-"))
  tempDirs.push(dir)
  mkdirSync(join(dir, "src"), { recursive: true })

  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ name: "@acme/ui", exports: { "./dialog": "./src/Dialog.tsx" } }, null, 2)
  )

  writeFileSync(
    join(dir, "src/Dialog.tsx"),
    [
      "export interface DialogProps {",
      "  open?: boolean;",
      "  onOpenChange?: (open: boolean) => void;",
      '  size?: "sm" | "md" | "lg";',
      "}",
      "export function Dialog(props: DialogProps) {",
      '  return <div data-slot="dialog" data-open={props.open ? "" : undefined} style={{ borderRadius: "var(--dialog-radius)" }} />;',
      "}",
      "export function DialogTrigger() {",
      '  return <button data-slot="dialog-trigger" />;',
      "}",
      "export function DialogContent() {",
      '  return <div data-slot="dialog-content" />;',
      "}",
      "export function DialogTitle() {",
      "  return <h2 />;",
      "}"
    ].join("\n")
  )

  writeFileSync(
    join(dir, "src/Dialog.stories.tsx"),
    [
      'import { definePreview } from "@builtbyfriends/bench";',
      'import { Dialog } from "./Dialog";',
      "const preview = definePreview({});",
      'const meta = preview.meta({ title: "Components/Dialog", component: Dialog });',
      "export default meta;",
      "export const Default = meta.story({ args: { open: true } });"
    ].join("\n")
  )

  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe("ui-sdk-style agent docs", () => {
  it("renders llms.txt index via bench list --md and component card via bench show --md", async () => {
    const root = createFixtureDir()

    const listRes = await runCli(["list", "--md", "--root", root])
    expect(listRes.exitCode).toBe(0)
    expect(listRes.stdout).toContain("# @acme/ui")
    expect(listRes.stdout).toContain(
      "- [Dialog](./components/dialog.md): Components/Dialog (1 story, 4 parts)."
    )

    const showRes = await runCli(["show", "Dialog", "--md", "--root", root])
    expect(showRes.exitCode).toBe(0)
    expect(showRes.stdout).toContain("# Dialog")
    expect(showRes.stdout).toContain('from "@acme/ui/dialog"')
    expect(showRes.stdout).toContain("## Composition")
    expect(showRes.stdout).toContain("├── DialogTrigger")
    expect(showRes.stdout).toContain("└── DialogTitle")
    expect(showRes.stdout).toContain('`[data-slot="dialog"]`')
    expect(showRes.stdout).toContain("`data-open`")
    expect(showRes.stdout).toContain("`--dialog-radius`")
    expect(showRes.stdout).toContain("- `open?` (`boolean`)")
    expect(showRes.stdout).toContain("`components-dialog--default`")
  })

  it("writes llms.txt, README.md, and per-component markdown files via bench docs", async () => {
    const root = createFixtureDir()

    const docsRes = await runCli(["docs", "--out", "agent-docs", "--root", root])
    expect(docsRes.exitCode).toBe(0)
    expect(existsSync(join(root, "agent-docs/llms.txt"))).toBe(true)
    expect(existsSync(join(root, "agent-docs/README.md"))).toBe(true)
    expect(existsSync(join(root, "agent-docs/components/dialog.md"))).toBe(true)

    const dialogMd = readFileSync(join(root, "agent-docs/components/dialog.md"), "utf8")
    expect(dialogMd).toContain("## Usage (CSF 4 Stories)")
  })

  it("supports MDX output with YAML frontmatter and <Story /> embeds", async () => {
    const root = createFixtureDir()

    const showMdx = await runCli(["show", "Dialog", "--mdx", "--root", root])
    expect(showMdx.exitCode).toBe(0)
    expect(showMdx.stdout).toContain('title: "Components/Dialog"')
    expect(showMdx.stdout).toContain('component: "Dialog"')
    expect(showMdx.stdout).toContain('<Story id="components-dialog--default" />')

    const docsMdx = await runCli(["docs", "--format", "mdx", "--out", "mdx-docs", "--root", root])
    expect(docsMdx.exitCode).toBe(0)
    expect(existsSync(join(root, "mdx-docs/components/dialog.mdx"))).toBe(true)
    const indexText = readFileSync(join(root, "mdx-docs/llms.txt"), "utf8")
    expect(indexText).toContain("./components/dialog.mdx")
  })

  it("scaffolds required MDX template and blocks unfilled placeholders, AI slop, and unknown story IDs", async () => {
    const root = createFixtureDir()

    const missingCheck = await runCli(["check-docs", "--root", root])
    expect(missingCheck.exitCode).toBe(1)
    expect(missingCheck.stdout).toContain("MISSING_DOC")

    const scaffoldRes = await runCli([
      "new",
      "Dialog",
      "--dir",
      "src",
      "--title",
      "Components/Dialog",
      "--format",
      "mdx",
      "--root",
      root
    ])
    expect(scaffoldRes.exitCode).toBe(0)
    expect(existsSync(join(root, "src/Dialog.mdx"))).toBe(true)
    const scaffolded = readFileSync(join(root, "src/Dialog.mdx"), "utf8")
    expect(scaffolded).toContain(
      'import { Dialog, DialogTrigger, DialogContent, DialogTitle } from "@acme/ui/dialog";'
    )
    expect(scaffolded).toContain("<Playground />")
    expect(scaffolded).toContain("## Installation")
    expect(scaffolded).toContain('import: "@acme/ui/dialog"')

    const unfilledCheck = await runCli(["check-docs", "--root", root])
    expect(unfilledCheck.exitCode).toBe(1)
    expect(unfilledCheck.stdout).toContain("UNFILLED_PLACEHOLDER")

    writeFileSync(
      join(root, "src/Dialog.mdx"),
      [
        "---",
        'title: "Components/Dialog"',
        'component: "Dialog"',
        "---",
        "",
        "# Dialog",
        "",
        '<Story id="components-dialog--does-not-exist" />',
        "",
        "## Installation",
        "",
        "This component is used to provide a versatile component with a seamless experience.",
        "",
        "## Do / Don't",
        "",
        '```tsx title="Do"',
        "// ...",
        "<Dialog />",
        "```",
        "",
        "## Accessibility",
        "",
        "Always render DialogTitle so the dialog has an accessible name and traps focus."
      ].join("\n")
    )

    const slopCheck = await runCli(["check-docs", "--root", root])
    expect(slopCheck.exitCode).toBe(1)
    expect(slopCheck.stdout).toContain("SLOP_PHRASE")
    expect(slopCheck.stdout).toContain("MISSING_DO_DONT")
    expect(slopCheck.stdout).toContain("CODE_ELLIPSIS_STUB")
    expect(slopCheck.stdout).toContain("UNKNOWN_STORY_REF")
    expect(slopCheck.stdout).toContain('"fix":')
    expect(slopCheck.stdout).toContain("components-dialog--default")

    writeFileSync(
      join(root, "src/Dialog.mdx"),
      [
        "---",
        'title: "Components/Dialog"',
        'component: "Dialog"',
        "---",
        "",
        "# Dialog",
        "",
        "Open a focused task over the page while managing focus and Escape dismissal.",
        "",
        "<Playground />",
        "",
        "## Installation",
        "",
        "```bash",
        "npm install @acme/ui",
        "```",
        "",
        "## Composition",
        "",
        "The trigger opens the content, and the content's title names the dialog.",
        "",
        "## Usage",
        "",
        '<Story id="components-dialog--default" />',
        "",
        "## Styling",
        "",
        "Style the dialog backdrop and content using `data-slot` attributes and CSS custom properties.",
        "",
        "## Data Attributes",
        "",
        "### Dialog",
        '`[data-slot="dialog"]`',
        "",
        "- `data-open`: Present while the dialog is open.",
        "",
        "## API Reference",
        "",
        "Dialog accepts the props listed above.",
        "",
        "## Accessibility",
        "",
        "Include DialogTitle to label the modal, keep Escape enabled for dismissal, and return focus to DialogTrigger on close."
      ].join("\n")
    )

    const passCheck = await runCli(["check-docs", "--root", root])
    expect(passCheck.exitCode).toBe(0)
    expect(passCheck.stdout).toContain('"ok": true')
  })
})
