import { MemberCard } from "./MemberCard"
export default {
  title: "Blocks/Member Card",
  component: MemberCard,
  args: {
    fullName: "Ada Lovelace",
    email: "ada@example.com",
    role: "admin",
    lastSeen: "2m ago",
    onChangeRole: () => {},
    onRemoveMember: () => {}
  }
}
export const Default = {}
