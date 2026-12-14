import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { createElement } from "react"
import type { ReactElement } from "react"
import { afterEach, describe, expect, it } from "bun:test"
import type { StoryModuleValue } from "../src/csf.ts"
import type { ComponentEntry } from "../src/manifest.ts"
import { ComponentDocPage } from "../src/viewer/ComponentDocPage.tsx"
import type { MdxComponents } from "../src/viewer/ComponentDocPage.tsx"

afterEach(() => {
  cleanup()
})

type DemoButtonProps = {
  variant?: "solid" | "ghost"
  disabled?: boolean
  children?: string
}

function DemoButton({ variant = "solid", disabled = false, children = "Save" }: DemoButtonProps): ReactElement {
  return (
    <button type="button" data-variant={variant} disabled={disabled}>
      {children}
    </button>
  )
}

const component: ComponentEntry = {
  name: "DemoButton",
  title: "Components/DemoButton",
  storyFile: "stories/DemoButton.stories.tsx",
  props: [
    { name: "variant", type: '"solid" | "ghost"', required: false },
    { name: "disabled", type: "boolean", required: false },
    { name: "children", type: "string", required: false }
  ],
  stories: [
    {
      id: "components-demo-button--default",
      exportName: "Default",
      name: "Default",
      title: "Components/DemoButton",
      filePath: "stories/DemoButton.stories.tsx",
      line: 1,
      tags: []
    }
  ]
}

describe("MDX <Playground /> component", () => {
  it("renders a single props playground at the top of an MDX doc without duplicating it under h1", async () => {
    const MdxDoc = ({ components }: { components?: MdxComponents }) => {
      const H1 = components?.h1 ?? "h1"
      const Playground = components?.Playground
      return createElement(
        "div",
        null,
        createElement(H1, null, "DemoButton"),
        Playground ? createElement(Playground, { args: { children: "Launch" }, exclude: ["disabled"] }) : null
      )
    }

    const storyModule: Record<string, StoryModuleValue> = {
      default: { title: "Components/DemoButton", component: DemoButton },
      Default: { args: { variant: "solid", children: "Save" } } as StoryModuleValue
    }

    render(
      <ComponentDocPage
        component={component}
        storyLoader={async () => storyModule}
        docLoader={async () => ({ default: MdxDoc })}
        theme="light"
      />
    )

    const playgrounds = await screen.findAllByRole("region", { name: "Playground" })
    expect(playgrounds).toHaveLength(1)
    expect(screen.getByRole("button", { name: "Launch" }).getAttribute("data-variant")).toBe("solid")
    expect(screen.queryByRole("switch", { name: "Disabled" })).toBeNull()

    fireEvent.click(screen.getByRole("radio", { name: "ghost" }))
    expect(screen.getByRole("button", { name: "Launch" }).getAttribute("data-variant")).toBe("ghost")
  })

  it("shows an empty-render notice when the playground component renders null", async () => {
    const EmptyComp = () => null
    const emptyComponent: ComponentEntry = {
      name: "EmptyComp",
      title: "Components/EmptyComp",
      storyFile: "stories/EmptyComp.stories.tsx",
      props: [],
      stories: [
        {
          id: "components-empty-comp--default",
          exportName: "Default",
          name: "Default",
          title: "Components/EmptyComp",
          filePath: "stories/EmptyComp.stories.tsx",
          line: 1,
          tags: []
        }
      ]
    }
    const MdxDoc = ({ components }: { components?: MdxComponents }) => {
      const H1 = components?.h1 ?? "h1"
      const Playground = components?.Playground
      return createElement("div", null, createElement(H1, null, "EmptyComp"), Playground ? createElement(Playground) : null)
    }
    const storyModule: Record<string, StoryModuleValue> = {
      default: { title: "Components/EmptyComp", component: EmptyComp },
      Default: { args: {} } as StoryModuleValue
    }

    render(
      <ComponentDocPage
        component={emptyComponent}
        storyLoader={async () => storyModule}
        docLoader={async () => ({ default: MdxDoc })}
        theme="light"
      />
    )

    const notice = await screen.findByRole("status")
    expect(notice.getAttribute("data-bench-empty-render")).toBe("true")
    expect(notice.textContent).toContain("Nothing rendered")
  })

  it("renders Examples/* standalone on their own with no MDX, doc header, playground, or props table", async () => {
    function SettingsExample() {
      return createElement("main", { "data-testid": "standalone-example" }, "Full Settings Screen")
    }
    const exampleComponent: ComponentEntry = {
      name: "ProjectSettings",
      title: "Examples/Project Settings",
      storyFile: "examples/ProjectSettings.stories.tsx",
      props: [],
      stories: [
        {
          id: "examples-project-settings--default",
          exportName: "Default",
          name: "Default",
          title: "Examples/Project Settings",
          filePath: "examples/ProjectSettings.stories.tsx",
          line: 1,
          tags: []
        }
      ]
    }
    let docLoaded = false
    const MdxDoc = () => createElement("div", null, "SHOULD NOT RENDER MDX")
    const storyModule: Record<string, StoryModuleValue> = {
      default: { title: "Examples/Project Settings", component: SettingsExample },
      Default: { args: {} } as StoryModuleValue
    }

    const { container } = render(
      <ComponentDocPage
        component={exampleComponent}
        storyLoader={async () => storyModule}
        docLoader={async () => {
          docLoaded = true
          return { default: MdxDoc }
        }}
        theme="light"
      />
    )

    const stage = await screen.findByTestId("standalone-example")
    expect(stage.textContent).toBe("Full Settings Screen")
    expect(docLoaded).toBe(false)
    expect(screen.queryByText("SHOULD NOT RENDER MDX")).toBeNull()
    expect(container.querySelector(".bench-doc")).toBeNull()
    expect(container.querySelector(".bench-doc-header")).toBeNull()
    expect(container.querySelector("[data-bench-example-page]")).not.toBeNull()
  })

  it("uses the first story's render(args) in Playground so children-wrapping blocks like Switcher render visibly and respond to controls", async () => {
    function Switcher({ kind, children }: { kind: "workspace" | "account"; children?: unknown }) {
      return createElement("button", { type: "button", "data-kind": kind }, children as never)
    }
    const switcherComponent: ComponentEntry = {
      name: "Switcher",
      title: "Blocks/Switcher",
      storyFile: "blocks/Switcher.stories.tsx",
      props: [{ name: "kind", type: '"workspace" | "account"', required: true }],
      stories: [
        {
          id: "blocks-switcher--workspace",
          exportName: "Workspace",
          name: "Workspace",
          title: "Blocks/Switcher",
          filePath: "blocks/Switcher.stories.tsx",
          line: 1,
          tags: []
        }
      ]
    }
    const MdxDoc = ({ components }: { components?: MdxComponents }) => {
      const H1 = components?.h1 ?? "h1"
      const Playground = components?.Playground
      return createElement("div", null, createElement(H1, null, "Switcher"), Playground ? createElement(Playground) : null)
    }
    const storyModule: Record<string, StoryModuleValue> = {
      default: { title: "Blocks/Switcher", component: Switcher as never, args: { kind: "workspace" } as never },
      Workspace: {
        args: { kind: "workspace" },
        render: (args: Record<string, unknown>) =>
          createElement(Switcher, { kind: (args.kind as "workspace" | "account") ?? "workspace" }, "Acme Studio")
      } as unknown as StoryModuleValue
    }

    render(
      <ComponentDocPage
        component={switcherComponent}
        storyLoader={async () => storyModule}
        docLoader={async () => ({ default: MdxDoc })}
        theme="light"
      />
    )

    const btn = await screen.findByRole("button", { name: "Acme Studio" })
    expect(btn.getAttribute("data-kind")).toBe("workspace")
    fireEvent.click(screen.getByRole("radio", { name: "account" }))
    expect(screen.getByRole("button", { name: "Acme Studio" }).getAttribute("data-kind")).toBe("account")
  })

  it("composes meta.decorators in Playground so table/list/SVG child components mount inside valid parent elements", async () => {
    function TableHeaderCell({ label }: { label: string }) {
      return createElement("th", { scope: "col" }, label)
    }
    const thComponent: ComponentEntry = {
      name: "TableHeaderCell",
      title: "Components/Table Header Cell",
      storyFile: "components/TableHeaderCell.stories.tsx",
      props: [{ name: "label", type: "string", required: true }],
      stories: [
        {
          id: "components-table-header-cell--default",
          exportName: "Default",
          name: "Default",
          title: "Components/Table Header Cell",
          filePath: "components/TableHeaderCell.stories.tsx",
          line: 1,
          tags: []
        }
      ]
    }
    const MdxDoc = ({ components }: { components?: MdxComponents }) => {
      const H1 = components?.h1 ?? "h1"
      const Playground = components?.Playground
      return createElement("div", null, createElement(H1, null, "TableHeaderCell"), Playground ? createElement(Playground) : null)
    }
    const storyModule: Record<string, StoryModuleValue> = {
      default: {
        title: "Components/Table Header Cell",
        component: TableHeaderCell as never,
        args: { label: "Property" } as never,
        decorators: [
          (Story: () => unknown) =>
            createElement("table", null, createElement("thead", null, createElement("tr", null, Story() as never)))
        ]
      } as unknown as StoryModuleValue,
      Default: { args: { label: "Property" } } as unknown as StoryModuleValue
    }

    const { container } = render(
      <ComponentDocPage
        component={thComponent}
        storyLoader={async () => storyModule}
        docLoader={async () => ({ default: MdxDoc })}
        theme="light"
      />
    )

    const th = await screen.findByRole("columnheader", { name: "Property" })
    expect(th.parentElement?.tagName).toBe("TR")
    expect(container.querySelector(".bench-playground-stage table > thead > tr > th")).toBe(th)
  })
})
