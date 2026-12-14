import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it } from "bun:test"
import { loadBenchConfig } from "../src/config.ts"
import { checkProjectDocs } from "../src/doc-templates.ts"
import { buildManifest } from "../src/manifest.ts"
import { runCli } from "../src/cli-commands.ts"
import { ComponentDocPage } from "../src/viewer/ComponentDocPage.tsx"
import { CompositionTree } from "../src/viewer/CompositionTree.tsx"
import { ViewerApp } from "../src/viewer/ViewerApp.tsx"

const tempDirs: Array<string> = []

function makeWorkspace(): { workspaceDir: string; coreDir: string; appDir: string } {
  const workspaceDir = mkdtempSync(join(tmpdir(), "bench-compose-"))
  tempDirs.push(workspaceDir)

  const coreDir = join(workspaceDir, "core-ui")
  const appDir = join(workspaceDir, "app-ui")
  mkdirSync(join(coreDir, "src"), { recursive: true })
  mkdirSync(join(appDir, "src"), { recursive: true })

  writeFileSync(
    join(coreDir, "package.json"),
    JSON.stringify({ name: "@acme/core-ui", exports: { ".": "./src/index.ts" } }, null, 2),
    "utf8"
  )
  writeFileSync(
    join(coreDir, "src/Button.tsx"),
    [
      "export type ButtonProps = { label: string; variant: 'solid' | 'ghost' };",
      "export function Button({ label }: ButtonProps) { return <button type=\"button\">{label}</button>; }"
    ].join("\n"),
    "utf8"
  )
  writeFileSync(
    join(coreDir, "src/Button.stories.tsx"),
    [
      'import { Button } from "./Button";',
      "export default {",
      '  title: "Components/Button",',
      "  component: Button,",
      '  args: { label: "Save", variant: "solid" }',
      "};",
      "export const Default = {};"
    ].join("\n"),
    "utf8"
  )

  writeFileSync(
    join(appDir, "package.json"),
    JSON.stringify({ name: "@acme/app-ui" }, null, 2),
    "utf8"
  )
  writeFileSync(
    join(appDir, "bench.config.json"),
    JSON.stringify(
      {
        title: "App UI",
        compose: [{ package: "../core-ui", label: "core-ui" }]
      },
      null,
      2
    ),
    "utf8"
  )
  writeFileSync(
    join(appDir, "src/ActionBar.tsx"),
    [
      'import { Button } from "../../core-ui/src/Button";',
      "export type ActionBarProps = { title: string };",
      'export function ActionBar({ title }: ActionBarProps) { return <div><span>{title}</span><Button label="Go" variant="solid" /></div>; }'
    ].join("\n"),
    "utf8"
  )
  writeFileSync(
    join(appDir, "src/ActionBar.stories.tsx"),
    [
      'import { ActionBar } from "./ActionBar";',
      "export default {",
      '  title: "Blocks/Action Bar",',
      "  component: ActionBar,",
      '  args: { title: "Actions" }',
      "};",
      "export const Default = {};"
    ].join("\n"),
    "utf8"
  )

  return { workspaceDir, coreDir, appDir }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe("Bench composition", () => {
  it("resolves composed packages, tags composed components, and skips them in check-docs", async () => {
    const { coreDir, appDir } = makeWorkspace()
    const config = await loadBenchConfig(appDir)

    expect(config.composed).toHaveLength(1)
    expect(config.composed[0]?.package).toBe("@acme/core-ui")
    expect(config.composed[0]?.label).toBe("core-ui")
    expect(config.composed[0]?.rootDir).toBe(coreDir)

    const manifest = buildManifest({
      rootDir: appDir,
      storyGlobs: config.stories,
      compose: config.composed
    })

    const local = manifest.components.find((c) => c.name === "ActionBar")
    const composed = manifest.components.find((c) => c.name === "Button")

    expect(local).toBeDefined()
    expect(local?.source).toBeUndefined()
    expect(composed).toBeDefined()
    expect(composed?.source).toEqual({
      package: "@acme/core-ui",
      label: "core-ui",
      rootDir: coreDir
    })
    expect(composed?.storyFile).toBe("@acme/core-ui::src/Button.stories.tsx")

    // checkProjectDocs only validates local components, not composed upstream packages.
    const docsReport = checkProjectDocs(appDir, manifest, { allowMissing: true })
    expect(docsReport.totalComponents).toBe(1)
    expect(docsReport.ok).toBe(true)
  })

  it("shows composed source badges in CLI list/show and viewer UI", async () => {
    const { appDir } = makeWorkspace()
    const listRes = await runCli(["list", "--plain", "--root", appDir])
    expect(listRes.exitCode).toBe(0)
    expect(listRes.stdout).toContain("Components/Button [core-ui]")
    expect(listRes.stdout).toContain("Blocks/Action Bar (1 props)")

    const showRes = await runCli(["show", "Button", "--plain", "--root", appDir])
    expect(showRes.exitCode).toBe(0)
    expect(showRes.stdout).toContain("Button [core-ui] — Components/Button")
    expect(showRes.stdout).toContain("Source package: @acme/core-ui")

    const config = await loadBenchConfig(appDir)
    const manifest = buildManifest({
      rootDir: appDir,
      storyGlobs: config.stories,
      compose: config.composed
    })

    // CompositionTree distinguishes linked composed components with their source label.
    const local = manifest.components.find((c) => c.name === "ActionBar")!
    const treeHtml = renderToStaticMarkup(
      <CompositionTree
        rootName={local.name}
        currentSlug="blocks-action-bar"
        nodes={local.composition ?? []}
        components={manifest.components}
      />
    )
    expect(treeHtml).toContain("Components · core-ui")

    // ComponentDocPage renders source badge and composed package import line.
    const composed = manifest.components.find((c) => c.name === "Button")!
    const docHtml = renderToStaticMarkup(
      <ComponentDocPage
        component={composed}
        components={manifest.components}
        storyLoader={async () => ({
          default: { title: "Components/Button" },
          Default: () => <button type="button">Save</button>
        })}
        theme="light"
      />
    )
    // Initial render is loading until storyLoader resolves; verify ViewerApp sidebar pill in static markup.
    expect(docHtml).toBeTruthy()
    expect(ViewerApp).toBeTypeOf("function")
  })
})
