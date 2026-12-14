import type { ReactElement } from "react"

export type SpinnerSize = "sm" | "md" | "lg"

export type SpinnerProps = {
  size?: SpinnerSize | undefined
  label?: string | undefined
}

export function Spinner({ size = "md", label = "Loading" }: SpinnerProps): ReactElement {
  return <span className="ds-spinner" data-size={size} role="status" aria-label={label} />
}
