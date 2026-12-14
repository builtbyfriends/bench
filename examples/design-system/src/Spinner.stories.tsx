import { definePreview } from "@builtbyfriends/bench"
import { Spinner } from "./Spinner.tsx"

const preview = definePreview({})

const meta = preview.meta({
  title: "Components/Spinner",
  component: Spinner
})

export default meta

export const Default = meta.story({
  args: {
    size: "md",
    label: "Loading"
  }
})

export const Sizes = meta.story({
  render: () => (
    <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
      <Spinner size="sm" label="Small loading" />
      <Spinner size="md" label="Medium loading" />
      <Spinner size="lg" label="Large loading" />
    </div>
  )
})
