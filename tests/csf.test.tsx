import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "bun:test"
import { defineMain, definePreview, isCsfStory } from "../src/csf.ts"

type DemoButtonProps = {
  label: string
  tone?: "primary" | "danger"
  disabled?: boolean
}

function DemoButton({ label, tone = "primary", disabled = false }: DemoButtonProps) {
  return (
    <button type="button" data-tone={tone} disabled={disabled}>
      {label}
    </button>
  )
}

describe("CSF 4 factories", () => {
  it("composes preview, meta, story, and extend with direct Component rendering", () => {
    const main = defineMain({
      title: "Demo",
      stories: ["src/**/*.stories.tsx"]
    })
    expect(main.stories).toEqual(["src/**/*.stories.tsx"])

    const preview = definePreview({
      parameters: { layout: "centered" },
      decorators: [
        (Story) => (
          <div data-testid="preview-wrap">
            <Story />
          </div>
        )
      ]
    })

    const meta = preview.meta({
      title: "Components/DemoButton",
      component: DemoButton,
      args: { label: "Save" },
      decorators: [
        (Story) => (
          <section data-testid="meta-wrap">
            <Story />
          </section>
        )
      ]
    })

    const Primary = meta.story({})
    const Danger = Primary.extend({
      args: { tone: "danger", label: "Delete" }
    })

    expect(isCsfStory(Primary)).toBe(true)
    expect(Primary.composed.title).toBe("Components/DemoButton")
    expect(Primary.composed.parameters.layout).toBe("centered")
    expect(Danger.composed.args).toEqual({ label: "Delete", tone: "danger" })

    const { unmount } = render(<Primary.Component />)
    expect(screen.getByTestId("preview-wrap")).toBeTruthy()
    expect(screen.getByTestId("meta-wrap")).toBeTruthy()
    const button = screen.getByRole("button", { name: "Save" })
    expect(button.getAttribute("data-tone")).toBe("primary")
    unmount()

    render(<Danger.Component disabled />)
    const dangerButton = screen.getByRole<HTMLButtonElement>("button", { name: "Delete" })
    expect(dangerButton.getAttribute("data-tone")).toBe("danger")
    expect(dangerButton.disabled).toBe(true)
  })

  it("supports preview.type().meta() for custom story args", () => {
    const preview = definePreview()
    const meta = preview.type<{ args: { prefix: string } }>().meta({
      title: "Components/PrefixedButton",
      component: DemoButton,
      render: ({ prefix, label, ...rest }) => <DemoButton {...rest} label={`${prefix}: ${label}`} />
    })

    const WithPrefix = meta.story({
      args: { prefix: "Action", label: "Deploy" }
    })

    render(<WithPrefix.Component />)
    expect(screen.getByRole("button", { name: "Action: Deploy" })).toBeTruthy()
  })
})
