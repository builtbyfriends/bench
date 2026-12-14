// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { createElement } from "react"
import type { ReactElement } from "react"
import { afterEach, describe, expect, it } from "vitest"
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
})
