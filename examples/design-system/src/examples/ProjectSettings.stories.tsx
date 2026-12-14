import { definePreview } from "@builtbyfriends/bench"
import { ActionBar } from "../ActionBar.tsx"

const preview = definePreview({})

const meta = preview.meta({
  title: "Examples/Project Settings",
  parameters: { layout: "padded" }
})

export default meta

export const SaveAndDangerZone = meta.story({
  render: () => (
    <div style={{ display: "grid", gap: "24px", maxWidth: "480px", fontFamily: "var(--ds-font-sans)" }}>
      <section
        style={{
          display: "grid",
          gap: "12px",
          padding: "16px",
          border: "1px solid var(--ds-border)",
          borderRadius: "var(--ds-radius-lg)",
          background: "var(--ds-surface)"
        }}
      >
        <strong style={{ color: "var(--ds-fg)" }}>General</strong>
        <p style={{ margin: 0, fontSize: "0.875rem", color: "var(--ds-fg-muted)" }}>
          Update your project name and default visibility.
        </p>
        <ActionBar primaryLabel="Save changes" secondaryLabel="Reset" />
      </section>

      <section
        style={{
          display: "grid",
          gap: "12px",
          padding: "16px",
          border: "1px solid var(--ds-border)",
          borderRadius: "var(--ds-radius-lg)",
          background: "var(--ds-surface)"
        }}
      >
        <strong style={{ color: "var(--ds-fg)" }}>Danger zone</strong>
        <p style={{ margin: 0, fontSize: "0.875rem", color: "var(--ds-fg-muted)" }}>
          Permanently remove this project and all of its deployments.
        </p>
        <ActionBar primaryLabel="Delete project" secondaryLabel="Cancel" destructive />
      </section>
    </div>
  )
})
