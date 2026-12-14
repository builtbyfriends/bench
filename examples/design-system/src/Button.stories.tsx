import { definePreview } from "@builtbyfriends/bench"
import { Button } from "./Button.tsx"

const preview = definePreview({})

const meta = preview.meta({
  title: "Components/Button",
  component: Button
})

export default meta

export const Default = meta.story({
  args: {
    variant: "solid",
    size: "md",
    loading: false,
    disabled: false,
    children: "Save changes"
  }
})

export const Variants = meta.story({
  render: () => (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "12px" }}>
      <Button variant="solid">Solid</Button>
      <Button variant="secondary">Secondary</Button>
      <Button variant="ghost">Ghost</Button>
      <Button variant="destructive">Delete</Button>
    </div>
  )
})

export const Sizes = meta.story({
  render: () => (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "12px" }}>
      <Button variant="solid" size="sm">
        Small
      </Button>
      <Button variant="solid" size="md">
        Medium
      </Button>
      <Button variant="solid" size="lg">
        Large
      </Button>
    </div>
  )
})

export const States = meta.story({
  render: () => (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "12px" }}>
      <Button variant="solid">Rest</Button>
      <Button variant="solid" loading>
        Saving
      </Button>
      <Button variant="secondary" disabled>
        Disabled
      </Button>
    </div>
  )
})
