import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "bun:test"
import { z } from "zod"
import { runCli } from "../src/cli-commands.ts"
import { diffManifests } from "../src/diff.ts"
import { buildManifest } from "../src/manifest.ts"

const tempDirs: Array<string> = []

function createFixture(): string {
  const root = mkdtempSync(join(tmpdir(), "bench-cli-"))
  tempDirs.push(root)
  mkdirSync(join(root, "src"), { recursive: true })

  writeFileSync(
    join(root, "src/Pill.tsx"),
    [
      "export interface PillProps {",
      "  label: string;",
      "  active?: boolean;",
      "}",
      "export function Pill({ label }: PillProps) { return <span>{label}</span>; }"
    ].join("\n"),
    "utf8"
  )

  writeFileSync(
    join(root, "src/Pill.stories.tsx"),
    [
      "import preview from './preview';",
      "import { Pill } from './Pill';",
      "const meta = preview.meta({ title: 'Components/Pill', component: Pill });",
      "export const Default = meta.story({ args: { label: 'New' } });",
      "export const Active = Default.extend({ args: { active: true } });"
    ].join("\n"),
    "utf8"
  )

  return root
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

const okEnvelopeSchema = z.object({
  ok: z.literal(true),
  data: z.object({}).passthrough()
})

const errorEnvelopeSchema = z.object({
  ok: z.literal(false),
  error: z.object({
    code: z.string(),
    message: z.string(),
    suggestions: z.array(z.string())
  })
})

describe("bench agent-first CLI", () => {
  it("prints agent-oriented help text", async () => {
    const help = await runCli(["--help"])
    expect(help.exitCode).toBe(0)
    expect(help.stdout).toContain("For coding agents:")
    expect(help.stdout).toContain("no dev server required")
  })

  it("lists and shows components as JSON by default and supports --plain", async () => {
    const root = createFixture()

    const listJson = await runCli(["list", "--root", root])
    expect(listJson.exitCode).toBe(0)
    const parsedList = okEnvelopeSchema.parse(JSON.parse(listJson.stdout))
    expect(parsedList.data.totalComponents).toBe(1)
    expect(parsedList.data.totalStories).toBe(2)

    const listPlain = await runCli(["list", "--root", root, "--plain"])
    expect(listPlain.exitCode).toBe(0)
    expect(listPlain.stdout).toContain("Components/Pill")
    expect(listPlain.stdout).toContain("components-pill--default")

    const showJson = await runCli(["show", "Pill", "--root", root])
    expect(showJson.exitCode).toBe(0)
    const parsedShow = okEnvelopeSchema.parse(JSON.parse(showJson.stdout))
    expect(parsedShow.data.name).toBe("Pill")
    expect(parsedShow.data.props).toEqual([
      { name: "label", type: "string", required: true },
      { name: "active", type: "boolean", required: false }
    ])

    const missing = await runCli(["show", "DoesNotExist", "--root", root])
    expect(missing.exitCode).toBe(1)
    const parsedMissing = errorEnvelopeSchema.parse(JSON.parse(missing.stdout))
    expect(parsedMissing.error.code).toBe("COMPONENT_NOT_FOUND")
    expect(parsedMissing.error.suggestions.length).toBeGreaterThan(0)
  })

  it("writes and idempotently updates AGENTS.md via agent-init", async () => {
    const root = createFixture()
    const first = await runCli(["agent-init", "--root", root])
    expect(first.exitCode).toBe(0)
    const content = readFileSync(join(root, "AGENTS.md"), "utf8")
    expect(content).toContain("## Bench CLI")

    const second = await runCli(["agent-init", "--root", root])
    expect(second.exitCode).toBe(0)
    const updated = readFileSync(join(root, "AGENTS.md"), "utf8")
    expect(updated).toBe(content)
  })

  it("emits batch JSONL lines via snapshot and diffs manifest prop/story changes", async () => {
    const root = createFixture()
    const snap = await runCli(["snapshot", "--root", root, "--theme", "both"])
    expect(snap.exitCode).toBe(0)
    const lines = snap.stdout.trim().split("\n")
    expect(lines).toHaveLength(4)
    expect(lines[0]).toContain("components-pill--default")

    const before = buildManifest({ rootDir: root })
    writeFileSync(
      join(root, "src/Pill.tsx"),
      [
        "export interface PillProps {",
        "  label: string;",
        "  tone: 'neutral' | 'accent';",
        "}",
        "export function Pill({ label }: PillProps) { return <span>{label}</span>; }"
      ].join("\n"),
      "utf8"
    )
    const after = buildManifest({ rootDir: root })
    const diff = diffManifests("HEAD", before, after)
    expect(diff.changedProps).toHaveLength(1)
    expect(diff.changedProps[0]?.added.map((prop) => prop.name)).toEqual(["tone"])
    expect(diff.changedProps[0]?.removed.map((prop) => prop.name)).toEqual(["active"])
  })
})
