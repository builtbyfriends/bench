import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "bun:test"
import { formatVerifyBatchPlain, runCli } from "../src/cli-commands.ts"

const tempDirs: Array<string> = []

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

describe("Bench Rails (bench init + bench check)", () => {
  it("scaffolds a canonical 5-layer starter that passes `bench check` out of the box", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bench-rails-"))
    tempDirs.push(dir)

    const initRes = await runCli([
      "init",
      "--title",
      "Acme UI",
      "--package",
      "@acme/ui",
      "--plain",
      "--root",
      dir
    ])
    expect(initRes.exitCode).toBe(0)
    expect(initRes.stdout).toContain("bench.config.json")
    expect(initRes.stdout).toContain("src/primitives/Spinner.tsx")
    expect(initRes.stdout).toContain("src/components/Button.tsx")
    expect(initRes.stdout).toContain("src/blocks/ActionBar.tsx")

    // Re-running init without --force skips existing files cleanly.
    const secondInit = await runCli(["init", "--root", dir])
    expect(secondInit.exitCode).toBe(0)
    const secondPayload = JSON.parse(secondInit.stdout) as {
      ok: boolean
      data: { created: Array<string>; skipped: Array<string> }
    }
    expect(secondPayload.data.created).toHaveLength(0)
    expect(secondPayload.data.skipped.length).toBeGreaterThanOrEqual(10)

    // Immediately running `bench check` on the freshly initialized project passes 100%.
    const checkRes = await runCli(["check", "--plain", "--root", dir])
    expect(checkRes.exitCode).toBe(0)
    expect(checkRes.stdout).toContain("Bench Rails Check: PASSED")
    expect(checkRes.stdout).toContain("✓ docs")
    expect(checkRes.stdout).toContain("✓ audit")
    expect(checkRes.stdout).toContain("✓ graph")
  })

  it("fails `bench check` when an agent introduces optional identity props, escape hatches, or layer inversions", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bench-rails-fail-"))
    tempDirs.push(dir)

    await runCli(["init", "--root", dir])

    // 1. Drift Button: make `variant` optional and add forbidden `className` escape hatch.
    const buttonPath = join(dir, "src/components/Button.tsx")
    const origButton = readFileSync(buttonPath, "utf8")
    writeFileSync(
      buttonPath,
      origButton
        .replace("variant: ButtonVariant", "variant?: ButtonVariant")
        .replace("disabled?: boolean", "disabled?: boolean\n  className?: string"),
      "utf8"
    )

    // 2. Introduce a Primitive -> Block layer inversion in Spinner.tsx.
    const spinnerPath = join(dir, "src/primitives/Spinner.tsx")
    writeFileSync(
      spinnerPath,
      [
        'import { ActionBar } from "../blocks/ActionBar"',
        'export type SpinnerProps = { size: "sm" | "md" }',
        "export function Spinner({ size }: SpinnerProps) {",
        '  return <div data-size={size}><ActionBar primaryLabel="a" secondaryLabel="b" /></div>',
        "}"
      ].join("\n"),
      "utf8"
    )

    const checkRes = await runCli(["check", "--root", dir])
    expect(checkRes.exitCode).toBe(1)
    const payload = JSON.parse(checkRes.stdout) as {
      ok: boolean
      data: {
        summary: { auditIssues: number; layerInversions: number }
        audit: { issues: Array<{ rule: string }> }
      }
    }
    expect(payload.ok).toBe(false)
    expect(payload.data.summary.layerInversions).toBe(1)
    const auditRules = new Set(payload.data.audit.issues.map((i) => i.rule))
    expect(auditRules.has("optional-required-prop")).toBe(true)
    expect(auditRules.has("forbidden-prop")).toBe(true)
  })

  it("supports requireDocs layer filtering in bench.config.json for internal app-view packages", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bench-rails-reqdocs-"))
    tempDirs.push(dir)

    await runCli(["init", "--root", dir])
    // Remove ActionBar.mdx (a Blocks/ doc) and configure requireDocs to only Primitives & Components.
    rmSync(join(dir, "src/blocks/ActionBar.mdx"))
    const cfgPath = join(dir, "bench.config.json")
    const cfg = JSON.parse(readFileSync(cfgPath, "utf8")) as Record<string, unknown>
    cfg.requireDocs = ["Primitives", "Components"]
    writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), "utf8")

    const checkRes = await runCli(["check", "--plain", "--root", dir])
    expect(checkRes.exitCode).toBe(0)
    expect(checkRes.stdout).toContain("Bench Rails Check: PASSED")
  })

  it("supports auditIgnore in bench.config.json to allowlist legacy files while still flagging active ones", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bench-audit-ignore-"))
    tempDirs.push(dir)

    await runCli(["init", "--root", dir])
    mkdirSync(join(dir, "src/legacy"), { recursive: true })
    writeFileSync(
      join(dir, "src/legacy/OldPage.tsx"),
      'export function OldPage() { return <button style={{ color: "#ff0000" }}>Legacy</button> }\n',
      "utf8"
    )

    // Without auditIgnore, bench check fails on the legacy file
    const failRes = await runCli(["check", "--plain", "--root", dir])
    expect(failRes.exitCode).toBe(1)
    expect(failRes.stdout).toContain("OldPage.tsx")

    // With auditIgnore covering src/legacy/**, bench check passes
    const cfgPath = join(dir, "bench.config.json")
    const cfg = JSON.parse(readFileSync(cfgPath, "utf8")) as Record<string, unknown>
    cfg.auditIgnore = ["src/legacy/**"]
    writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), "utf8")

    const passRes = await runCli(["check", "--plain", "--root", dir])
    expect(passRes.exitCode).toBe(0)
    expect(passRes.stdout).toContain("Bench Rails Check: PASSED")

    // Non-ignored files are still audited and fail
    mkdirSync(join(dir, "src/active"), { recursive: true })
    writeFileSync(
      join(dir, "src/active/NewPage.tsx"),
      'export function NewPage() { return <div style={{ color: "#123456" }}>Active</div> }\n',
      "utf8"
    )
    const activeFailRes = await runCli(["check", "--plain", "--root", dir])
    expect(activeFailRes.exitCode).toBe(1)
    expect(activeFailRes.stdout).toContain("NewPage.tsx")
    expect(activeFailRes.stdout).not.toContain("OldPage.tsx")
  })

  it("formats verify failures clearly distinguishing stories not rendering and why", () => {
    const out = formatVerifyBatchPlain(
      {
        all: true,
        changed: false,
        verified: 3,
        passed: 1,
        failed: 2,
        notRendering: 1,
        results: [
          { storyId: "components-button--default", passed: true, rendered: true },
          {
            storyId: "components-avatar--broken",
            passed: false,
            rendered: false,
            reasons: ["light: runtime error: ReferenceError: initials is not defined"]
          },
          {
            storyId: "blocks-table--wide",
            passed: false,
            rendered: true,
            reasons: ["overflow: mobile (390px): horizontal overflow (scrollWidth 620px)"]
          }
        ],
        failures: [
          {
            storyId: "components-avatar--broken",
            passed: false,
            rendered: false,
            reasons: ["light: runtime error: ReferenceError: initials is not defined"]
          },
          {
            storyId: "blocks-table--wide",
            passed: false,
            rendered: true,
            reasons: ["overflow: mobile (390px): horizontal overflow (scrollWidth 620px)"]
          }
        ]
      },
      true
    )

    expect(out).toContain("Verify (all --responsive): FAILED (1/3 passed, 2 failed, 1 not rendering)")
    expect(out).toContain("Stories not rendering:")
    expect(out).toContain("components-avatar--broken (NOT RENDERING)")
    expect(out).toContain("light: runtime error: ReferenceError: initials is not defined")
    expect(out).toContain("Stories rendered with check failures:")
    expect(out).toContain("blocks-table--wide (RENDERED, CHECKS FAILED)")
    expect(out).toContain("overflow: mobile (390px): horizontal overflow (scrollWidth 620px)")
  })

  it("end-to-end: passes on healthy stories and rejects crashing + empty stories with exact story IDs and reasons", async () => {
    // 1. Passing E2E against examples/design-system
    const exampleRoot = join(import.meta.dirname, "../examples/design-system")
    const passRes = await runCli(["verify", "--all", "--plain", "--root", exampleRoot])
    expect(passRes.exitCode).toBe(0)
    expect(passRes.stdout).toContain("Verify (all): PASSED (10/10 passed, 0 failed)")

    // 2. Inverted (failing) E2E with 1 healthy, 1 crashing, and 1 null-rendering story
    const dir = mkdtempSync(join(tmpdir(), "bench-verify-fail-"))
    tempDirs.push(dir)
    symlinkSync(join(import.meta.dirname, "../node_modules"), join(dir, "node_modules"))
    const benchPkg = join(import.meta.dirname, "../dist/index.js").replaceAll("\\", "/")

    writeFileSync(
      join(dir, "bench.config.json"),
      JSON.stringify({ title: "Fail Test", stories: ["src/**/*.stories.tsx"] }, null, 2),
      "utf8"
    )
    mkdirSync(join(dir, "src"), { recursive: true })
    writeFileSync(
      join(dir, "src/Healthy.stories.tsx"),
      [
        `import { definePreview } from ${JSON.stringify(benchPkg)}`,
        "const preview = definePreview({})",
        "function Healthy() { return <button type='button'>Healthy</button> }",
        "const meta = preview.meta({ title: 'Primitives/Healthy', component: Healthy })",
        "export default meta",
        "export const Default = meta.story({})"
      ].join("\n"),
      "utf8"
    )
    writeFileSync(
      join(dir, "src/Crashing.stories.tsx"),
      [
        `import { definePreview } from ${JSON.stringify(benchPkg)}`,
        "const preview = definePreview({})",
        "function Crashing(): never { throw new Error('Boom in Crashing') }",
        "const meta = preview.meta({ title: 'Primitives/Crashing', component: Crashing })",
        "export default meta",
        "export const Default = meta.story({})"
      ].join("\n"),
      "utf8"
    )
    writeFileSync(
      join(dir, "src/Blank.stories.tsx"),
      [
        `import { definePreview } from ${JSON.stringify(benchPkg)}`,
        "const preview = definePreview({})",
        "function Blank() { return null }",
        "const meta = preview.meta({ title: 'Primitives/Blank', component: Blank })",
        "export default meta",
        "export const Default = meta.story({})"
      ].join("\n"),
      "utf8"
    )

    const failRes = await runCli(["verify", "--all", "--plain", "--root", dir])
    expect(failRes.exitCode).toBe(1)
    expect(failRes.stdout).toContain("Verify (all): FAILED (1/3 passed, 2 failed, 2 not rendering")
    expect(failRes.stdout).toContain("Stories not rendering:")
    expect(failRes.stdout).toContain("primitives-crashing--default (NOT RENDERING)")
    expect(failRes.stdout).toContain("Boom in Crashing")
    expect(failRes.stdout).toContain("primitives-blank--default (NOT RENDERING)")
    expect(failRes.stdout).toContain("empty render")
    expect(failRes.stdout).toContain("Component doc pages failing (what the user sees at /component/<slug>):")
    expect(failRes.stdout).toContain("primitives-crashing (/component/primitives-crashing)")
    expect(failRes.stdout).not.toContain("primitives-healthy")
  }, 30_000)
})
