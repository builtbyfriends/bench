import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "bun:test"
import { buildManifest } from "../src/manifest.ts"

const tempDirs: Array<string> = []

function createFixtureDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "bench-"))
  tempDirs.push(dir)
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

describe("buildManifest", () => {
  it("scans CSF 4 stories and extracts TypeScript component props", () => {
    const root = createFixtureDir()
    const compDir = join(root, "src/components")
    mkdirSync(compDir, { recursive: true })

    writeFileSync(
      join(compDir, "Badge.tsx"),
      [
        "export interface BadgeProps {",
        "  label: string;",
        "  tone?: 'neutral' | 'success';",
        "}",
        "export function Badge({ label }: BadgeProps) { return <span>{label}</span>; }"
      ].join("\n"),
      "utf8"
    )

    writeFileSync(
      join(compDir, "Badge.stories.tsx"),
      [
        "import preview from '../preview';",
        "import { Badge } from './Badge';",
        "const meta = preview.meta({",
        "  title: 'Components/Badge',",
        "  component: Badge,",
        "  tags: ['autodocs'],",
        "});",
        "export const Default = meta.story({ args: { label: 'Beta' } });",
        "export const Success = Default.extend({ args: { tone: 'success' } });"
      ].join("\n"),
      "utf8"
    )

    const manifest = buildManifest({ rootDir: root })
    expect(manifest.components).toHaveLength(1)

    const badge = manifest.components[0]
    expect(badge?.name).toBe("Badge")
    expect(badge?.title).toBe("Components/Badge")
    expect(badge?.componentFile).toBe("src/components/Badge.tsx")
    expect(badge?.props).toEqual([
      { name: "label", type: "string", required: true },
      { name: "tone", type: "'neutral' | 'success'", required: false }
    ])
    expect(badge?.stories.map((story) => story.id)).toEqual([
      "components-badge--default",
      "components-badge--success"
    ])
    expect(badge?.stories[0]?.tags).toEqual(["autodocs"])
  })

  it("drops numeric order prefixes from inferred names and titles", () => {
    const root = createFixtureDir()
    const dir = join(root, "stories/2-components")
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, "05-Button.stories.tsx"),
      "export const Overview = { render: () => null };\n",
      "utf8"
    )

    const manifest = buildManifest({ rootDir: root })
    const button = manifest.components[0]
    expect(button?.name).toBe("Button")
    expect(button?.title).toBe("Stories/Components/Button")
    expect(button?.stories[0]?.id).toBe("stories-components-button--overview")
  })

  it("invalidates the manifest cache when an imported component file changes without touching the story file", () => {
    const root = createFixtureDir()
    const compDir = join(root, "src")
    mkdirSync(compDir, { recursive: true })

    const primitivesPath = join(compDir, "primitives.tsx")
    writeFileSync(
      primitivesPath,
      `export type TableCellProps = { align?: "left" | "right"; className?: string }
export function TableCell(_props: TableCellProps) { return null }
`,
      "utf8"
    )
    writeFileSync(
      join(compDir, "TableCell.stories.tsx"),
      `import { TableCell } from "./primitives"
export default { title: "Components/TableCell", component: TableCell }
export const Default = { args: { align: "left" } }
`,
      "utf8"
    )

    const before = buildManifest({ rootDir: root })
    expect(before.components[0]?.props.map((p) => p.name)).toEqual(["align", "className"])

    // Edit only primitives.tsx (different filename from TableCell.stories.tsx).
    writeFileSync(
      primitivesPath,
      `export type TableCellProps = { align?: "left" | "right" }
export function TableCell(_props: TableCellProps) { return null }
`,
      "utf8"
    )

    const after = buildManifest({ rootDir: root })
    expect(after.components[0]?.props.map((p) => p.name)).toEqual(["align"])
  })
})
