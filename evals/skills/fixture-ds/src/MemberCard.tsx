import { Button } from "./Button"
import { Surface } from "./Surface"

export type MemberCardProps = {
  fullName: string
  email: string
  role: "owner" | "admin" | "member"
  lastSeen: string
  onChangeRole: () => void
  onRemoveMember: () => void
}

export function MemberCard({
  fullName,
  email,
  role,
  lastSeen,
  onChangeRole,
  onRemoveMember
}: MemberCardProps) {
  return (
    <Surface elevation="flat" padding="md">
      <article data-slot="card" data-role={role} style={{ color: "var(--ds-fg)" }}>
        <header>
          <h3>{fullName}</h3>
          <span>{role}</span>
        </header>
        <p>
          {email} · {lastSeen}
        </p>
        <footer>
          <Button variant="secondary" size="sm" onClick={onChangeRole}>
            Role
          </Button>
          <Button variant="destructive" size="sm" onClick={onRemoveMember}>
            Remove
          </Button>
        </footer>
      </article>
    </Surface>
  )
}
