import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "bun:test"
import { extractComponentProps } from "../src/manifest.ts"
import { Playground, controlsFor } from "../src/viewer/Playground.tsx"
import { ViewerApp } from "../src/viewer/ViewerApp.tsx"

afterEach(cleanup)

describe("Bench standalone design system", () => {
  it("uses its own --bench-* tokens and @scope isolation with no Seven Years coupling", () => {
    const themeCss = readFileSync(resolve(import.meta.dirname, "../src/viewer/theme.css"), "utf8")
    const viewerCss = readFileSync(resolve(import.meta.dirname, "../src/viewer/viewer.css"), "utf8")
    const combined = `${themeCss}\n${viewerCss}`

    expect(themeCss).toContain('@import "@ui-sdk/core/layer.css";')
    expect(themeCss).toContain("@scope ([data-bench-chrome]) to ([data-bench-stage])")
    expect(combined).not.toMatch(/\b\.fd\b/)
    expect(combined).not.toMatch(
      /var\(--(?:space|size|surface|color-default|line-1|font-size|text-primary)-?/
    )
  })

  it("renders ViewerApp standalone with @ui-sdk/react controls and switches themes", () => {
    window.history.replaceState(null, "", "/")
    const { container } = render(
      <ViewerApp
        registry={{
          title: "Standalone Bench",
          manifest: {
            generatedAt: new Date().toISOString(),
            rootDir: "/tmp",
            components: [
              {
                name: "SampleButton",
                title: "Components/SampleButton",
                storyFile: "SampleButton.stories.tsx",
                props: [],
                stories: [
                  {
                    id: "components-samplebutton--default",
                    name: "Default",
                    exportName: "Default",
                    title: "Components/SampleButton",
                    filePath: "SampleButton.stories.tsx",
                    line: 1,
                    tags: []
                  }
                ]
              }
            ],
            stories: [
              {
                id: "components-samplebutton--default",
                name: "Default",
                exportName: "Default",
                title: "Components/SampleButton",
                filePath: "SampleButton.stories.tsx",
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

    expect(container.querySelector("[data-bench-chrome]")).not.toBeNull()
    expect(container.querySelector(".fd")).toBeNull()
    expect(container.querySelector('[data-slot="input"]')).not.toBeNull()
    expect(container.querySelector('[data-slot="listbox"]')).not.toBeNull()
    expect(container.querySelectorAll('[data-slot="segmented-control"]').length).toBe(2)

    const darkOption = screen.getByRole("radio", { name: "Dark" })
    fireEvent.click(darkOption)
    expect(document.documentElement.dataset.theme).toBe("dark")

    const lightOption = screen.getByRole("radio", { name: "Light" })
    fireEvent.click(lightOption)
    expect(document.documentElement.dataset.theme).toBe("light")

    const systemOption = screen.getByRole("radio", { name: "System" })
    fireEvent.click(systemOption)
    expect(document.documentElement.dataset.theme).toBeUndefined()
  })

  it("renders Playground controls with @ui-sdk/react and updates props live", () => {
    const Demo = ({ label, active }: { label?: string; active?: boolean }) => (
      <div data-testid="demo-output">{`${label ?? ""}:${active ? "on" : "off"}`}</div>
    )

    const { container } = render(
      <Playground
        target={{ component: Demo, args: { label: "Hello", active: false } }}
        props={[
          { name: "label", type: "string", required: false },
          { name: "active", type: "boolean", required: false }
        ]}
        decorators={[]}
      />
    )

    expect(container.querySelector("[data-bench-stage]")).not.toBeNull()
    expect(screen.getByTestId("demo-output").textContent).toBe("Hello:off")

    const toggle = screen.getByRole("switch")
    fireEvent.click(toggle)
    expect(screen.getByTestId("demo-output").textContent).toBe("Hello:on")

    const textInput = screen.getByRole("textbox")
    fireEvent.input(textInput, { target: { value: "World" } })
    expect(screen.getByTestId("demo-output").textContent).toBe("World:on")
  })

  it("resolves union type aliases into choice controls that combine with other props", () => {
    const dir = mkdtempSync(join(tmpdir(), "bench-props-"))
    try {
      const buttonFile = join(dir, "Button.tsx")
      writeFileSync(
        buttonFile,
        [
          `export type ButtonVariant = "secondary" | "solid" | "accent" | "ghost" | "destructive" | "link"`,
          `export type ButtonSize = 24 | 28 | 32`,
          `export type ButtonProps = {`,
          `  variant?: ButtonVariant`,
          `  size?: ButtonSize`,
          `  children?: string`,
          `}`,
          `export function Button(_props: ButtonProps) { return null }`
        ].join("\n"),
        "utf8"
      )
      const props = extractComponentProps(buttonFile, "Button")
      const variantProp = props.find((prop) => prop.name === "variant")
      const sizeProp = props.find((prop) => prop.name === "size")

      expect(variantProp?.type).toBe('"secondary" | "solid" | "accent" | "ghost" | "destructive" | "link"')
      expect(sizeProp?.type).toBe("24 | 28 | 32")

      const controls = controlsFor(props, { variant: "secondary", size: 28, children: "Create" })
      expect(controls.find((c) => c.name === "variant")).toMatchObject({
        kind: "choice",
        options: ["secondary", "solid", "accent", "ghost", "destructive", "link"],
        optional: false
      })
      expect(controls.find((c) => c.name === "size")).toMatchObject({
        kind: "choice",
        options: [24, 28, 32],
        optional: false
      })

      const Demo = ({ variant, label }: { variant?: string; label?: string }) => (
        <div data-testid="combo-output">{`${variant ?? "none"}:${label ?? ""}`}</div>
      )
      render(
        <Playground
          target={{ component: Demo, args: { variant: "secondary", label: "Save" } }}
          props={[
            { name: "variant", type: '"secondary" | "solid" | "accent"', required: false },
            { name: "label", type: "string", required: false }
          ]}
          decorators={[]}
        />
      )

      expect(screen.queryByText("Example")).toBeNull()
      fireEvent.click(screen.getByRole("radio", { name: "accent" }))
      fireEvent.input(screen.getByRole("textbox"), { target: { value: "Deploy" } })
      expect(screen.getByTestId("combo-output").textContent).toBe("accent:Deploy")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("auto-hides the sidebar when content would overflow and opens as an overlay drawer on demand", () => {
    window.history.replaceState(null, "", "/")
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1200 })

    const { container } = render(
      <ViewerApp
        registry={{
          title: "Standalone Bench",
          manifest: {
            generatedAt: new Date().toISOString(),
            rootDir: "/tmp",
            components: [
              {
                name: "SampleButton",
                title: "Components/SampleButton",
                storyFile: "SampleButton.stories.tsx",
                props: [],
                stories: [
                  {
                    id: "components-samplebutton--default",
                    name: "Default",
                    exportName: "Default",
                    title: "Components/SampleButton",
                    filePath: "SampleButton.stories.tsx",
                    line: 1,
                    tags: []
                  }
                ]
              }
            ],
            stories: [
              {
                id: "components-samplebutton--default",
                name: "Default",
                exportName: "Default",
                title: "Components/SampleButton",
                filePath: "SampleButton.stories.tsx",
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

    // Wide enough at 1200px in Fit mode -> sidebar docked with ui-sdk Resizable handle
    expect(container.querySelector(".bench-shell")?.getAttribute("data-sidebar")).toBe("docked")
    expect(container.querySelector('.bench-sidebar[data-mode="docked"]')).not.toBeNull()
    expect(screen.getByRole("separator", { name: "Resize sidebar" })).toBeTruthy()

    // Switching to Desktop (1440px + 248px > 1200px) -> sidebar auto-hides
    fireEvent.click(screen.getByRole("radio", { name: "Desktop" }))
    expect(container.querySelector(".bench-shell")?.getAttribute("data-sidebar")).toBe("hidden")
    expect(container.querySelector(".bench-sidebar")).toBeNull()

    // Clicking the sidebar toggle opens it as an overlay drawer
    fireEvent.click(screen.getByRole("button", { name: "Show sidebar" }))
    expect(container.querySelector('.bench-sidebar[data-mode="overlay"]')).not.toBeNull()

    // Switching back to Fit restores the docked sidebar
    fireEvent.click(screen.getByRole("radio", { name: "Fit" }))
    expect(container.querySelector(".bench-shell")?.getAttribute("data-sidebar")).toBe("docked")

    // An overflow message from the doc iframe also auto-hides the sidebar
    fireEvent(
      window,
      new MessageEvent("message", {
        origin: window.location.origin,
        data: { type: "bench:overflow", scrollWidth: 1050 }
      })
    )
    expect(container.querySelector(".bench-shell")?.getAttribute("data-sidebar")).toBe("hidden")
  })

  it("shows Changed (N) filter, sidebar dots, and toolbar diff pill when components changed (and hides them when clean)", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1400 })
    const registry = {
      title: "Bench",
      manifest: {
        rootDir: "/tmp/bench",
        generatedAt: "2026-01-01T00:00:00.000Z",
        components: [
          {
            name: "Button",
            title: "Components/Button",
            storyFile: "src/Button.stories.tsx",
            props: [],
            stories: [
              { id: "components-button--default", exportName: "Default", name: "Default", title: "Components/Button", filePath: "src/Button.stories.tsx", line: 1, tags: [] }
            ]
          },
          {
            name: "Badge",
            title: "Components/Badge",
            storyFile: "src/Badge.stories.tsx",
            props: [],
            stories: [
              { id: "components-badge--default", exportName: "Default", name: "Default", title: "Components/Badge", filePath: "src/Badge.stories.tsx", line: 1, tags: [] }
            ]
          }
        ],
        stories: [
          { id: "components-button--default", exportName: "Default", name: "Default", title: "Components/Button", filePath: "src/Button.stories.tsx", line: 1, tags: [] },
          { id: "components-badge--default", exportName: "Default", name: "Default", title: "Components/Badge", filePath: "src/Badge.stories.tsx", line: 1, tags: [] }
        ]
      },
      storyLoaders: {},
      docLoaders: {}
    }

    // Inverted: clean tree -> no Changed toggle or pill
    const cleanView = render(
      <ViewerApp
        registry={registry}
        initialChanged={{
          available: true,
          base: "HEAD",
          changedFiles: [],
          affectedSlugs: [],
          affectedStoryIds: [],
          components: {}
        }}
      />
    )
    expect(screen.queryByRole("button", { name: /Changed \(/i })).toBeNull()
    expect(cleanView.container.querySelector("[data-bench-changed-pill]")).toBeNull()
    cleanup()

    // Positive: Button changed -> Changed (1) toggle filters out Badge, toolbar shows diff pill
    const dirtyView = render(
      <ViewerApp
        registry={registry}
        initialChanged={{
          available: true,
          base: "HEAD",
          changedFiles: ["src/Button.tsx"],
          affectedSlugs: ["components-button"],
          affectedStoryIds: ["components-button--default"],
          components: {
            "components-button": {
              slug: "components-button",
              name: "Button",
              files: ["src/Button.tsx"],
              addedProps: ["loading"],
              removedProps: [],
              changedProps: [],
              addedStories: [],
              removedStories: [],
              summary: "Changed · +1 prop"
            }
          }
        }}
      />
    )

    const pill = dirtyView.container.querySelector("[data-bench-changed-pill]")
    expect(pill?.textContent).toContain("Changed · +1 prop")
    expect(screen.getByRole("option", { name: "Badge" })).toBeTruthy()

    const toggle = screen.getByRole("button", { name: /Changed \(1\)/i })
    fireEvent.click(toggle)
    expect(toggle.getAttribute("aria-pressed")).toBe("true")
    expect(screen.queryByRole("option", { name: "Badge" })).toBeNull()
    expect(screen.getByRole("option", { name: /Button/i })).toBeTruthy()
  })
})
