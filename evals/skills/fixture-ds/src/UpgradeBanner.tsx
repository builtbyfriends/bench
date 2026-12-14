import { Button } from "./Button"
import { Surface } from "./Surface"

export type UpgradeBannerProps = {
  heading: string
  subtitle: string
  ctaLabel: string
  onAction: () => void
}

export function UpgradeBanner({ heading, subtitle, ctaLabel, onAction }: UpgradeBannerProps) {
  return (
    <Surface elevation="raised" padding="md">
      <section data-slot="banner" style={{ color: "var(--ds-fg)", gap: "var(--ds-space-3)" }}>
        <header>
          <h2>{heading}</h2>
          <p>{subtitle}</p>
        </header>
        <Button variant="solid" size="md" onClick={onAction}>
          {ctaLabel}
        </Button>
      </section>
    </Surface>
  )
}
