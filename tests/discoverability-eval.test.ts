import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "bun:test"
import { runCli } from "../src/cli-commands.ts"
import {
  extractImportedSymbols,
  renderDiscoverabilityMarkdown,
  runDiscoverabilityEval,
  scoreDiscoverabilityOutput
} from "../src/discoverability-eval.ts"
import type { DiscoverabilityScenario } from "../src/discoverability-eval.ts"

const tempDirs: Array<string> = []

function createCatalogFixture(): string {
  const dir = mkdtempSync(join(tmpdir(), "bench-discoverability-"))
  tempDirs.push(dir)
  mkdirSync(join(dir, "src"), { recursive: true })
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ name: "seven-years", exports: { ".": "./src/index.ts" } })
  )

  writeFileSync(join(dir, "src/AlertDialog.tsx"), "export function AlertDialog() { return <div />; }\n")
  writeFileSync(
    join(dir, "src/AlertDialog.stories.tsx"),
    [
      'import { definePreview } from "@builtbyfriends/bench";',
      'import { AlertDialog } from "./AlertDialog";',
      "const preview = definePreview({});",
      'const meta = preview.meta({ title: "Overlays/AlertDialog", component: AlertDialog });',
      "export default meta;",
      "export const Default = meta.story({ args: {} });"
    ].join("\n")
  )

  writeFileSync(join(dir, "src/Empty.tsx"), "export function Empty() { return <div />; }\n")
  writeFileSync(
    join(dir, "src/Empty.stories.tsx"),
    [
      'import { definePreview } from "@builtbyfriends/bench";',
      'import { Empty } from "./Empty";',
      "const preview = definePreview({});",
      'const meta = preview.meta({ title: "Feedback/Empty", component: Empty });',
      "export default meta;",
      "export const Default = meta.story({ args: {} });"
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

describe("component discoverability eval", () => {
  it("scores imports, sibling disambiguation, hallucinations, raw HTML, props, and hardcoded colors", () => {
    const known = new Set(["AlertDialog", "Dialog", "Empty", "Button"])
    const scenario: DiscoverabilityScenario = {
      id: "confirm-delete",
      category: "sibling-disambiguation",
      prompt: "Confirm before deleting workspace",
      expectedImports: ["AlertDialog"],
      forbiddenImports: ["Dialog"],
      forbiddenHtml: ["<dialog"],
      requiredProps: ["focusableWhenDisabled"],
      forbiddenProps: ["isLoading"],
      forbidHardcodedColors: true
    }

    const badOutput =
      '```tsx\nimport { Dialog, FakeConfirm } from "seven-years";\nexport default () => <dialog style={{ color: "#ff0000" }}><Dialog isLoading /><FakeConfirm /></dialog>;\n```'
    const badScore = scoreDiscoverabilityOutput(scenario, badOutput, known, {
      packageName: "seven-years",
      toolCalls: 1,
      tokens: 120
    })
    expect(badScore.passed).toBe(false)
    expect(badScore.missingExpected).toEqual(["AlertDialog"])
    expect(badScore.usedForbiddenImports).toEqual(["Dialog"])
    expect(badScore.hallucinatedImports).toEqual(["FakeConfirm"])
    expect(badScore.usedForbiddenHtml).toEqual(["<dialog"])
    expect(badScore.missingRequiredProps).toEqual(["focusableWhenDisabled"])
    expect(badScore.usedForbiddenProps).toEqual(["isLoading"])
    expect(badScore.hardcodedColors).toEqual(["#ff0000"])

    const goodOutput =
      '```tsx\nimport { AlertDialog } from "seven-years";\nexport default () => <AlertDialog focusableWhenDisabled />;\n```'
    const goodScore = scoreDiscoverabilityOutput(scenario, goodOutput, known, {
      packageName: "seven-years",
      toolCalls: 2,
      tokens: 180
    })
    expect(goodScore.passed).toBe(true)
    expect(extractImportedSymbols(goodOutput, "seven-years")).toEqual(["AlertDialog"])
  })

  it("runs offline discoverability evals and A/B lift mode via API and CLI bench eval", async () => {
    const root = createCatalogFixture()
    const scenarios: Array<DiscoverabilityScenario> = [
      {
        id: "synonym-empty",
        category: "synonym-match",
        prompt: "Zero state screen for no items",
        expectedImports: ["Empty"],
        forbiddenImports: ["EmptyState"],
        fixtureOutput: '```tsx\nimport { Empty } from "seven-years";\nexport default () => <Empty />;\n```',
        baselineFixtureOutput:
          '```tsx\nimport { EmptyState } from "seven-years";\nexport default () => <EmptyState />;\n```'
      },
      {
        id: "confirm-delete",
        category: "sibling-disambiguation",
        prompt: "Confirm delete",
        expectedImports: ["AlertDialog"],
        fixtureOutput:
          '```tsx\nimport { AlertDialog } from "seven-years";\nexport default () => <AlertDialog />;\n```',
        baselineFixtureOutput:
          '```tsx\nimport { AlertDialog } from "seven-years";\nexport default () => <AlertDialog />;\n```'
      }
    ]

    const summary = await runDiscoverabilityEval({
      rootDir: root,
      scenarios,
      packageName: "seven-years",
      offline: true,
      ab: true
    })
    expect(summary.passed).toBe(2)
    expect(summary.failed).toBe(0)
    expect(summary.baseline?.passed).toBe(1)
    const md = renderDiscoverabilityMarkdown(summary)
    expect(md).toContain("With `bench` tools: **2/2** (100%)")
    expect(md).toContain("Discovery lift: **+50 pts**")

    const scenarioFile = join(root, "scenarios.json")
    writeFileSync(scenarioFile, JSON.stringify(scenarios, null, 2))
    const cliRes = await runCli([
      "eval",
      "--scenarios",
      scenarioFile,
      "--package",
      "seven-years",
      "--offline",
      "--ab",
      "--root",
      root
    ])
    expect(cliRes.exitCode).toBe(0)
    expect(cliRes.stdout).toContain('"passed": 2')
    expect(cliRes.stdout).toContain('"baseline"')
  })
})
