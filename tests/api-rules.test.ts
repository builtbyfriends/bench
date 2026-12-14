import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "bun:test"
import { auditDesignSystemUsage } from "../src/audit.ts"
import { loadBenchConfig } from "../src/config.ts"
import { checkProjectDocs } from "../src/doc-templates.ts"
import { buildManifest } from "../src/manifest.ts"

describe("Agent-first component API checks", () => {
  it("flags required component props missing from meta.args and default story args in checkProjectDocs", () => {
    const dir = mkdtempSync(join(tmpdir(), "bench-story-args-"))
    try {
      writeFileSync(
        join(dir, "Alert.tsx"),
        `export type AlertProps = { tone: "info" | "danger"; message: string; dismissible?: boolean }
export function Alert(_props: AlertProps) { return null }
`,
        "utf8"
      )
      writeFileSync(
        join(dir, "Alert.stories.tsx"),
        `import { Alert } from "./Alert"
export default { title: "Components/Alert", component: Alert, args: { tone: "info" } }
export const Default = { args: {} }
`,
        "utf8"
      )
      const manifest = buildManifest({ rootDir: dir })
      const missing = checkProjectDocs(dir, manifest, { allowMissing: true })
      expect(missing.ok).toBe(false)
      expect(missing.issues.map((i) => i.code)).toContain("MISSING_STORY_ARGS")
      expect(missing.issues[0]?.message).toContain("message")
      expect(missing.issues[0]?.message).not.toContain("tone")

      // Supplying the missing required prop in Default.args resolves the issue.
      writeFileSync(
        join(dir, "Alert.stories.tsx"),
        `import { Alert } from "./Alert"
export default { title: "Components/Alert", component: Alert, args: { tone: "info" } }
export const Default = { args: { message: "Saved" } }
`,
        "utf8"
      )
      const manifestFixed = buildManifest({ rootDir: dir })
      const passed = checkProjectDocs(dir, manifestFixed, { allowMissing: true })
      expect(passed.ok).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("enforces opt-in bench.config.json api.requireProps and api.forbidProps in auditDesignSystemUsage", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bench-api-audit-"))
    try {
      writeFileSync(
        join(dir, "bench.config.json"),
        JSON.stringify({
          api: {
            requireProps: ["tone", "level"],
            forbidProps: ["className", "style"]
          }
        }),
        "utf8"
      )
      writeFileSync(
        join(dir, "Heading.tsx"),
        `export type HeadingProps = { level?: 1 | 2 | 3; className?: string; children?: string }
export function Heading(_props: HeadingProps) { return null }
`,
        "utf8"
      )
      writeFileSync(
        join(dir, "Heading.stories.tsx"),
        `import { Heading } from "./Heading"
export default { title: "Components/Heading", component: Heading }
export const Default = { args: { children: "Title" } }
`,
        "utf8"
      )
      const config = await loadBenchConfig(dir)
      const manifest = buildManifest({ rootDir: dir })
      const report = auditDesignSystemUsage({ rootDir: dir, manifest, api: config.api })
      expect(report.issues.map((i) => i.rule)).toEqual(["optional-required-prop", "forbidden-prop"])

      // Without opt-in api config, neither rule fires by default.
      const defaultReport = auditDesignSystemUsage({ rootDir: dir, manifest })
      expect(defaultReport.issueCount).toBe(0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("allows optional Examples/ stories without requiring a component .mdx doc", () => {
    const dir = mkdtempSync(join(tmpdir(), "bench-examples-layer-"))
    try {
      writeFileSync(
        join(dir, "SettingsPage.stories.tsx"),
        `export default { title: "Examples/Settings Page" }
export const Default = { render: () => null }
`,
        "utf8"
      )
      const manifest = buildManifest({ rootDir: dir })
      const report = checkProjectDocs(dir, manifest)
      expect(report.ok).toBe(true)
      expect(report.issues).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
