import type { ReactNode } from "react"
import { Spinner } from "./Spinner"

export type ButtonProps = {
  variant: "solid" | "secondary" | "ghost" | "destructive"
  size: "sm" | "md" | "lg"
  loading?: boolean
  disabled?: boolean
  onClick?: () => void
  children: ReactNode
}

export function Button({ variant, size, loading, disabled, onClick, children }: ButtonProps) {
  return (
    <button
      type="button"
      data-slot="button"
      data-variant={variant}
      data-size={size}
      disabled={disabled || loading}
      onClick={onClick}
      style={{ color: "var(--ds-fg)" }}
    >
      {loading ? <Spinner size="sm" /> : null}
      <span>{children}</span>
    </button>
  )
}
