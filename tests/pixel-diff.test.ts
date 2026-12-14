import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PNG } from "pngjs"
import { afterEach, describe, expect, it } from "bun:test"
import { findAffectedStories } from "../src/changed.ts"
import { renderDiffViewerHtml } from "../src/diff-viewer-html.ts"
import { encodeScreenshotBuffer } from "../src/mcp/browser.ts"
import { compareShotDirectories, diffPngBuffers } from "../src/pixel-diff.ts"

const tempDirs: Array<string> = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function makeSolidPng(width: number, height: number, rgb: readonly [number, number, number]): Buffer {
  const png = new PNG({ width, height })
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = rgb[0]
    png.data[i + 1] = rgb[1]
    png.data[i + 2] = rgb[2]
    png.data[i + 3] = 255
  }
  return PNG.sync.write(png)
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
})

describe("pixel diff engine and HTML viewer", () => {
  it("short-circuits identical PNGs, diffs changed pixels + mismatched sizes, and builds report.html", () => {
    const a = makeSolidPng(20, 20, [255, 255, 255])
    const b = makeSolidPng(20, 20, [255, 255, 255])
    const c = makeSolidPng(24, 20, [0, 0, 0])

    const same = diffPngBuffers(a, b)
    expect(same.identical).toBe(true)
    expect(same.diffPixels).toBe(0)
    expect(same.diffPng).toBeUndefined()

    const changed = diffPngBuffers(a, c)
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

    const report = compareShotDirectories(beforeDir, afterDir, outDir)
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
    const sample = makeSolidPng(64, 64, [37, 99, 235])
    const pngLossless = await encodeScreenshotBuffer(sample, "png", 100)
    const webpHigh = await encodeScreenshotBuffer(sample, "webp", 95)
    const jpegMed = await encodeScreenshotBuffer(sample, "jpeg", 80)

    expect(pngLossless.equals(sample)).toBe(true)
    expect(webpHigh.subarray(0, 4).toString("ascii")).toBe("RIFF")
    expect(jpegMed[0]).toBe(0xff)
    expect(jpegMed[1]).toBe(0xd8)
  })
})
