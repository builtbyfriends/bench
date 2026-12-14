import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { auditDesignSystemUsage } from "../src/audit.ts"
import { runCli } from "../src/cli-commands.ts"
import { loadBenchConfig } from "../src/config.ts"
import { Playground } from "../src/viewer/Playground.tsx"
import { ViewerApp } from "../src/viewer/ViewerApp.tsx"
import { benchAgent } from "../src/viewer/agent.ts"

afterEach(cleanup)

describe("Bench agent-first architecture", () => {
  it("loads bench.config.json and auto-discovers bench/setup.tsx", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bench-config-"))
    try {
      mkdirSync(join(dir, "bench"), { recursive: true })
      writeFileSync(join(dir, "bench/setup.tsx"), `export const decorators = []\n`, "utf8")
      writeFileSync(
        join(dir, "bench.config.json"),
        JSON.stringify({
          title: "Acme UI",
          packageName: "acme-ui",
          defaultLayout: "fullscreen",
          port: 6068
        }),
        "utf8"
      )

      const config = await loadBenchConfig(dir)
      expect(config.title).toBe("Acme UI")
      expect(config.packageName).toBe("acme-ui")
      expect(config.defaultLayout).toBe("fullscreen")
      expect(config.setupFile).toBe(resolve(dir, "bench/setup.tsx"))
      expect(config.port).toBe(6068)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("audits app source files for hardcoded hex colors and raw native controls", () => {
    const dir = mkdtempSync(join(tmpdir(), "bench-audit-"))
    try {
      mkdirSync(join(dir, "src"), { recursive: true })
      writeFileSync(
        join(dir, "src/App.tsx"),
        [
          `export function App() {`,
          `  return (`,
          `    <div style={{ color: "#ff0000" }}>`,
          `      <button type="button">Save</button>`,
          `    </div>`,
          `  )`,
          `}`
        ].join("\n"),
        "utf8"
      )

      const report = auditDesignSystemUsage({
        rootDir: dir,
        packageName: "seven-years",
        manifest: {
          generatedAt: new Date().toISOString(),
          rootDir: dir,
          components: [
            {
              name: "Button",
              title: "Components/Button",
              storyFile: "Button.stories.tsx",
              props: [],
              stories: []
            }
          ],
          stories: []
        }
      })

      expect(report.filesScanned).toBe(1)
      expect(report.issueCount).toBe(2)
      expect(report.issues.map((issue) => issue.rule)).toEqual(["hardcoded-hex-color", "raw-native-control"])
      expect(report.issues[1]?.suggestion).toContain('from "seven-years"')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("exposes dev, build, and audit commands in bench --help", async () => {
    const help = await runCli(["--help"])
    expect(help.exitCode).toBe(0)
    expect(help.stdout).toContain("dev")
    expect(help.stdout).toContain("build")
    expect(help.stdout).toContain("audit")
    expect(help.stdout).toContain("--changed")
  })

  it("lets a ui-sdk / WebMCP agent inspect and operate ViewerApp controls by name", async () => {
    window.history.replaceState(null, "", "/")
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1200 })

    render(
      <ViewerApp
        registry={{
          title: "Agent Bench",
          manifest: {
            generatedAt: new Date().toISOString(),
            rootDir: "/tmp",
            components: [
              {
                name: "Button",
                title: "Components/Button",
                storyFile: "Button.stories.tsx",
                props: [],
                stories: [
                  {
                    id: "components-button--default",
                    name: "Default",
                    exportName: "Default",
                    title: "Components/Button",
                    filePath: "Button.stories.tsx",
                    line: 1,
                    tags: []
                  }
                ]
              }
            ],
            stories: [
              {
                id: "components-button--default",
                name: "Default",
                exportName: "Default",
                title: "Components/Button",
                filePath: "Button.stories.tsx",
                line: 1,
                tags: []
              }
            ]
          },
          storyLoaders: {},
          docLoaders: {}
        }}
      />
    )

    const entries = benchAgent.snapshot().filter((entry) => !entry.offPage && entry.component !== "more")
    for (const entry of entries) {
      expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
    }
    const labels = entries.map((entry) => entry.label)
    for (const expected of ["Search", "Viewport", "Theme", "Hide sidebar", "Open in a new tab"]) {
      expect(labels, `${expected} is missing from the agent snapshot`).toContain(expected)
    }

    const result = await benchAgent.act({
      steps: [
        { ref: "Search", action: "setValue", args: ["Button"] },
        { ref: "Theme", action: "setValue", args: ["Dark"] }
      ]
    })
    expect(result.ok, result.error?.message).toBe(true)
    expect(document.documentElement.dataset.theme).toBe("dark")
    expect(screen.getByLabelText<HTMLInputElement>("Search").value).toBe("Button")
  })

  it("lets a ui-sdk / WebMCP agent drive Playground prop controls directly", async () => {
    const Demo = ({ variant, label, active }: { variant?: string; label?: string; active?: boolean }) => (
      <div data-testid="agent-playground-out">{`${variant ?? ""}:${label ?? ""}:${active ? "on" : "off"}`}</div>
    )

    render(
      <Playground
        target={{ component: Demo, args: { variant: "secondary", label: "Save", active: false } }}
        props={[
          { name: "variant", type: '"secondary" | "solid" | "accent"', required: false },
          { name: "label", type: "string", required: false },
          { name: "active", type: "boolean", required: false }
        ]}
        decorators={[]}
      />
    )

    const entries = benchAgent.snapshot().filter((entry) => !entry.offPage && entry.component !== "more")
    for (const entry of entries) {
      expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
    }

    const result = await benchAgent.act({
      steps: [
        { ref: "Variant", action: "setValue", args: ["solid"] },
        { ref: "Label", action: "setValue", args: ["Publish"] },
        { ref: "Active", action: "toggle", args: [] }
      ]
    })
    expect(result.ok, result.error?.message).toBe(true)
    expect(screen.getByTestId("agent-playground-out").textContent).toBe("solid:Publish:on")
  })
})
