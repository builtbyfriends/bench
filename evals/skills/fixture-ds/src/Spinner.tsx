export type SpinnerProps = {
  size: "sm" | "md"
}
export function Spinner({ size }: SpinnerProps) {
  return <span data-slot="spinner" data-size={size} />
}
