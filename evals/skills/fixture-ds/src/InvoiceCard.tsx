import { Button } from "./Button"
import { Surface } from "./Surface"

export type InvoiceCardProps = {
  invoiceNumber: string
  amountDue: string
  dueDate: string
  status: "paid" | "due" | "overdue"
  onPay: () => void
  onDownloadPdf: () => void
}

export function InvoiceCard({
  invoiceNumber,
  amountDue,
  dueDate,
  status,
  onPay,
  onDownloadPdf
}: InvoiceCardProps) {
  return (
    <Surface elevation="flat" padding="md">
      <article data-slot="card" data-status={status} style={{ color: "var(--ds-fg)" }}>
        <header>
          <h3>{invoiceNumber}</h3>
          <span>{amountDue}</span>
        </header>
        <p>Due {dueDate}</p>
        <footer>
          <Button variant="secondary" size="sm" onClick={onDownloadPdf}>
            PDF
          </Button>
          <Button variant="solid" size="sm" onClick={onPay}>
            Pay now
          </Button>
        </footer>
      </article>
    </Surface>
  )
}
