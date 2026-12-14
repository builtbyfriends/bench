// @vitest-environment jsdom
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { extractComponentComposition } from "../src/manifest.ts"
import type { ComponentEntry, CompositionNode } from "../src/manifest.ts"
import { CompositionTree } from "../src/viewer/CompositionTree.tsx"

afterEach(() => {
  cleanup()
})

describe("extractComponentComposition", () => {
  it("extracts nested components, local JSX vars, render-prop callbacks, and slots", () => {
    const dir = mkdtempSync(join(tmpdir(), "bench-comp-tree-"))
    try {
      const file = join(dir, "ActionBar.tsx")
      writeFileSync(
        file,
        `
        export function ActionBar({ label }: { label?: string }) {
          const trigger = (
            <UiButton.Button>
              <span data-slot="button-label">{label}</span>
            </UiButton.Button>
          )
          if (!label) {
            return trigger
          }
          return (
            <div data-slot="action-bar">
              <Tooltip>
                <TooltipTrigger render={trigger} />
                <TooltipContent>
                  <TooltipShortcut />
                </TooltipContent>
              </Tooltip>
              <Popover>{() => <MenuList />}</Popover>
            </div>
          )
        }
        `,
        "utf8"
      )
      const tree = extractComponentComposition(file, "ActionBar")
      expect(tree).toEqual([
        {
          name: "Tooltip",
          kind: "component",
          children: [
            {
              name: "TooltipTrigger",
              kind: "component",
              children: [
                {
                  name: "UiButton.Button",
                  kind: "component",
                  children: [{ name: "button-label", kind: "slot", children: [] }]
                }
              ]
            },
            {
              name: "TooltipContent",
              kind: "component",
              children: [{ name: "TooltipShortcut", kind: "component", children: [] }]
            }
          ]
        },
        {
          name: "Popover",
          kind: "component",
          children: [{ name: "MenuList", kind: "component", children: [] }]
        }
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("extracts compound subcomponents from re-export modules", () => {
    const dir = mkdtempSync(join(tmpdir(), "bench-comp-reexport-"))
    try {
      const file = join(dir, "Dialog.tsx")
      writeFileSync(
        file,
        `
        export function DialogContent() { return <div /> }
        export { Dialog, DialogTrigger, DialogTitle, createDialogController } from "@ui-sdk/react/dialog"
        `,
        "utf8"
      )
      const tree = extractComponentComposition(file, "Dialog")
      expect(tree.map((node) => node.name)).toEqual(["DialogContent", "DialogTrigger", "DialogTitle"])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("CompositionTree", () => {
  const components: ReadonlyArray<ComponentEntry> = [
    {
      name: "Button",
      title: "Components/Button",
      storyFile: "stories/Button.stories.tsx",
      props: [],
      stories: []
    },
    {
      name: "Tooltip",
      title: "Components/Tooltip",
      storyFile: "stories/Tooltip.stories.tsx",
      props: [],
      stories: []
    }
  ]

  const nodes: ReadonlyArray<CompositionNode> = [
    {
      name: "Tooltip",
      kind: "component",
      children: [
        {
          name: "TooltipTrigger",
          kind: "component",
          children: [
            {
              name: "UiButton.Button",
              kind: "component",
              children: [{ name: "button-label", kind: "slot", children: [] }]
            }
          ]
        }
      ]
    }
  ]

  it("renders a file tree with links for known design-system components and omits self-links", () => {
    render(
      <CompositionTree
        rootName="Button"
        currentSlug="components-button"
        nodes={nodes}
        components={components}
      />
    )

    expect(screen.getByRole("tree", { name: "Button component hierarchy" })).toBeTruthy()
    const tooltipLink = screen.getByRole("link", { name: /Tooltip/i })
    expect(tooltipLink.getAttribute("href")).toBe("/?component=components-tooltip")
    // UiButton.Button resolves to components-button (self), so it should not be a link.
    expect(screen.queryByRole("link", { name: /UiButton\.Button/i })).toBeNull()
    expect(screen.getByText("UiButton.Button")).toBeTruthy()
    expect(screen.getByText("button-label")).toBeTruthy()
  })

  it("posts bench:select-component to window.parent when clicked inside an iframe", () => {
    const postMessage = vi.fn()
    const originalParent = window.parent
    Object.defineProperty(window, "parent", {
      configurable: true,
      value: { postMessage }
    })
    try {
      render(
        <CompositionTree
          rootName="Button"
          currentSlug="components-button"
          nodes={nodes}
          components={components}
        />
      )
      fireEvent.click(screen.getByRole("link", { name: /Tooltip/i }))
      expect(postMessage).toHaveBeenCalledWith(
        { type: "bench:select-component", componentSlug: "components-tooltip" },
        window.location.origin
      )
    } finally {
      Object.defineProperty(window, "parent", {
        configurable: true,
        value: originalParent
      })
    }
  })
})
