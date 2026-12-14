import type { ReactElement } from "react"
import { Button } from "./Button.tsx"

export type ActionBarProps = {
  primaryLabel: string
  secondaryLabel?: string | undefined
  destructive?: boolean | undefined
  saving?: boolean | undefined
  onPrimary?: (() => void) | undefined
  onSecondary?: (() => void) | undefined
}

export function ActionBar({
  primaryLabel,
  secondaryLabel = "Cancel",
  destructive = false,
  saving = false,
  onPrimary,
  onSecondary
}: ActionBarProps): ReactElement {
  return (
    <div className="ds-action-bar" data-slot="action-bar" role="group" aria-label="Actions">
      {secondaryLabel ? (
        <Button variant="secondary" disabled={saving} onClick={onSecondary}>
          {secondaryLabel}
        </Button>
      ) : null}
      <Button
        variant={destructive ? "destructive" : "solid"}
        loading={saving}
        onClick={onPrimary}
      >
        {primaryLabel}
      </Button>
    </div>
  )
}
