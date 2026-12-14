import { definePreview } from "@builtbyfriends/bench"
import { ActionBar } from "./ActionBar.tsx"

const preview = definePreview({})

const meta = preview.meta({
  title: "Blocks/Action Bar",
  component: ActionBar,
  args: {
    primaryLabel: "Save changes",
    secondaryLabel: "Cancel",
    destructive: false,
    saving: false
  }
})

export default meta

export const Default = meta.story({})

export const Destructive = meta.story({
  args: {
    primaryLabel: "Delete project",
    secondaryLabel: "Cancel",
    destructive: true
  }
})
