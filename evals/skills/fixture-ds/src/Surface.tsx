import type { ReactNode } from "react"

export type SurfaceProps = {
  elevation: "flat" | "raised"
  padding: "sm" | "md"
  children: ReactNode
}
export function Surface({ elevation, padding, children }: SurfaceProps) {
  return (
    <div
      data-slot="surface"
      data-elevation={elevation}
      data-padding={padding}
      style={{ background: "var(--ds-surface)", borderRadius: "var(--ds-radius-md)" }}
    >
      {children}
    </div>
  )
}
