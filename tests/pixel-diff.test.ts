import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import sharp from "sharp"
import { afterEach, describe, expect, it } from "bun:test"
import { computeChangedReviewPayload, findAffectedStories } from "../src/changed.ts"
import { renderDiffViewerHtml } from "../src/diff-viewer-html.ts"
import { encodeScreenshotBuffer } from "../src/mcp/browser.ts"
import { compareShotDirectories, diffPngBuffers } from "../src/pixel-diff.ts"

const tempDirs: Array<string> = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

async function makeSolidPng(width: number, height: number, rgb: readonly [number, number, number]): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 4, background: { r: rgb[0], g: rgb[1], b: rgb[2], alpha: 1 } }
  })
    .png()
    .toBuffer()
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe("changed import-graph detector", () => {
  it("finds stories transitively affected by a nested helper/token edit", () => {
    const root = makeTempDir("bench-changed-")
    mkdirSync(join(root, "src/components"), { recursive: true })

    writeFileSync(join(root, "src/tokens.ts"), "export const accent = '#2563eb';\n", "utf8")
    writeFileSync(
      join(root, "src/components/Button.tsx"),
      "import { accent } from '../tokens';\nexport function Button() { return <button style={{ color: accent }}>Go</button>; }\n",
      "utf8"
    )
    writeFileSync(
      join(root, "src/components/Button.stories.tsx"),
      [
        "import preview from '../preview';",
        "import { Button } from './Button';",
        "const meta = preview.meta({ title: 'Components/Button', component: Button });",
        "export const Default = meta.story({});"
      ].join("\n"),
      "utf8"
    )
    writeFileSync(
      join(root, "src/components/Badge.stories.tsx"),
      [
        "import preview from '../preview';",
        "const meta = preview.meta({ title: 'Components/Badge' });",
        "export const Default = meta.story({});"
      ].join("\n"),
      "utf8"
    )

    const affected = findAffectedStories(root, ["src/tokens.ts"])
    expect(affected.map((story) => story.id)).toEqual(["components-button--default"])
  })

  it("computes git-diff review payloads with prop and story deltas (and empty when clean)", () => {
    const root = makeTempDir("bench-changed-git-")
    mkdirSync(join(root, "src"), { recursive: true })
    const git = (args: ReadonlyArray<string>) =>
      execFileSync("git", [...args], { cwd: root, stdio: "ignore" })

    git(["init"])
    git(["config", "user.email", "bench@test.local"])
    git(["config", "user.name", "Bench Test"])

    writeFileSync(
      join(root, "src/Button.tsx"),
      "export type ButtonProps = { label: string };\nexport function Button({ label }: ButtonProps) { return <button>{label}</button>; }\n",
      "utf8"
    )
    writeFileSync(
      join(root, "src/Button.stories.tsx"),
      "import { Button } from './Button';\nexport default { title: 'Components/Button', component: Button };\nexport const Default = {};\n",
      "utf8"
    )
    writeFileSync(
      join(root, "src/Badge.stories.tsx"),
      "export default { title: 'Components/Badge' };\nexport const Default = {};\n",
      "utf8"
    )
    git(["add", "-A"])
    git(["commit", "-m", "init"])

    // Clean tree -> empty
    const clean = computeChangedReviewPayload(root)
    expect(clean.available).toBe(true)
    expect(clean.affectedSlugs).toEqual([])
    expect(clean.components).toEqual({})

    // Edit Button prop + story -> detected with prop & story delta, Badge unaffected
    writeFileSync(
      join(root, "src/Button.tsx"),
      "export type ButtonProps = { label: string; loading?: boolean };\nexport function Button({ label }: ButtonProps) { return <button>{label}</button>; }\n",
      "utf8"
    )
    writeFileSync(
      join(root, "src/Button.stories.tsx"),
      "import { Button } from './Button';\nexport default { title: 'Components/Button', component: Button };\nexport const Default = {};\nexport const Loading = {};\n",
      "utf8"
    )

    const dirty = computeChangedReviewPayload(root)
    expect(dirty.affectedSlugs).toEqual(["components-button"])
    const diff = dirty.components["components-button"]
    expect(diff?.addedProps).toEqual(["loading"])
    expect(diff?.addedStories).toEqual(["Loading"])
    expect(diff?.summary).toBe("Changed · +1 prop · +1 story")
    expect(dirty.components["components-badge"]).toBeUndefined()
  })
})

describe("pixel diff engine and HTML viewer", () => {
  it("short-circuits identical PNGs, diffs changed pixels + mismatched sizes, and builds report.html", async () => {
    const a = await makeSolidPng(20, 20, [255, 255, 255])
    const b = await makeSolidPng(20, 20, [255, 255, 255])
    const c = await makeSolidPng(24, 20, [0, 0, 0])

    const same = await diffPngBuffers(a, b)
    expect(same.identical).toBe(true)
    expect(same.diffPixels).toBe(0)
    expect(same.diffPng).toBeUndefined()

    const changed = await diffPngBuffers(a, c)
    expect(changed.identical).toBe(false)
    expect(changed.width).toBe(24)
    expect(changed.diffPixels).toBe(24 * 20)
    expect(changed.diffPng).toBeDefined()

    const root = makeTempDir("bench-pxdiff-")
    const beforeDir = join(root, "before")
    const afterDir = join(root, "after")
    const outDir = join(root, "out")
    mkdirSync(beforeDir, { recursive: true })
    mkdirSync(afterDir, { recursive: true })

    writeFileSync(join(beforeDir, "components-button--default.light.png"), a)
    writeFileSync(join(afterDir, "components-button--default.light.png"), c)
    writeFileSync(join(beforeDir, "components-badge--default.light.png"), a)
    writeFileSync(join(afterDir, "components-badge--default.light.png"), b)

    const report = await compareShotDirectories(beforeDir, afterDir, outDir)
    expect(report.changedCount).toBe(1)
    expect(report.unchangedCount).toBe(1)
    expect(report.entries[0]?.storyId).toBe("components-button--default")
    expect(report.entries[0]?.diffPath && existsSync(report.entries[0].diffPath)).toBe(true)

    const html = renderDiffViewerHtml(report)
    expect(html).toContain("components-button--default")
    expect(html).toContain("1 Side-by-side")
    expect(html).toContain("2 Swipe")
    expect(html).toContain("3 Pixel diff")
    expect(html).toContain("4 Onion / Blink")
    const htmlPath = join(outDir, "report.html")
    writeFileSync(htmlPath, html, "utf8")
    expect(readFileSync(htmlPath, "utf8").length).toBeGreaterThan(1000)

    const xssHtml = renderDiffViewerHtml(report, "</title><script>alert(1)</script>")
    expect(xssHtml).not.toContain("</title><script>alert(1)</script>")
    expect(xssHtml).toContain("&lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt;")
    expect(xssHtml).toContain("\\u003c/title\\u003e\\u003cscript\\u003e")
    expect(xssHtml).not.toContain(".innerHTML")
  })

  it("encodes crisp PNG, WebP, and JPEG screenshots at configurable quality", async () => {
    const sample = await makeSolidPng(64, 64, [37, 99, 235])
    const pngLossless = await encodeScreenshotBuffer(sample, "png", 100)
    const webpHigh = await encodeScreenshotBuffer(sample, "webp", 95)
    const jpegMed = await encodeScreenshotBuffer(sample, "jpeg", 80)

    expect(pngLossless.equals(sample)).toBe(true)
    expect(webpHigh.subarray(0, 4).toString("ascii")).toBe("RIFF")
    expect(jpegMed[0]).toBe(0xff)
    expect(jpegMed[1]).toBe(0xd8)
  })
})
