import { InviteBanner } from "./InviteBanner"

export function BadPrimitive() {
  return <InviteBanner title="Oops" description="Layer inversion" ctaLabel="Go" onAction={() => {}} />
}
