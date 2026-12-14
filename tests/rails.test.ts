import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { runCli } from "../src/cli-commands.ts"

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
    expect(checkRes.exitCode, checkRes.stdout).toBe(0)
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
    expect(checkRes.exitCode, checkRes.stdout).toBe(0)
    expect(checkRes.stdout).toContain("Bench Rails Check: PASSED")
  })
})
