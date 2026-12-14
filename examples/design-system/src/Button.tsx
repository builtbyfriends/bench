import type { ButtonHTMLAttributes, ReactElement, ReactNode } from "react"
import { Spinner } from "./Spinner.tsx"

export type ButtonVariant = "solid" | "secondary" | "ghost" | "destructive"
export type ButtonSize = "sm" | "md" | "lg"

export type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  variant?: ButtonVariant | undefined
  size?: ButtonSize | undefined
  loading?: boolean | undefined
  disabled?: boolean | undefined
  children?: ReactNode
}

export function Button({
  variant = "secondary",
  size = "md",
  loading = false,
  disabled = false,
  type = "button",
  children,
  ...rest
}: ButtonProps): ReactElement {
  return (
    <button
      {...rest}
      type={type}
      className="ds-button"
      data-variant={variant}
      data-size={size}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {loading ? <Spinner size={size} label="Loading" /> : null}
      <span data-slot="button-label">{children}</span>
    </button>
  )
}
