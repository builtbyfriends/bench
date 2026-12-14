import { Button } from "./Button"
import { Surface } from "./Surface"

export type InviteBannerProps = {
  title: string
  description: string
  ctaLabel: string
  onAction: () => void
}

export function InviteBanner({ title, description, ctaLabel, onAction }: InviteBannerProps) {
  return (
    <Surface elevation="raised" padding="md">
      <section data-slot="banner" style={{ color: "var(--ds-fg)", gap: "var(--ds-space-3)" }}>
        <header>
          <h2>{title}</h2>
          <p>{description}</p>
        </header>
        <Button variant="solid" size="md" onClick={onAction}>
          {ctaLabel}
        </Button>
      </section>
    </Surface>
  )
}
