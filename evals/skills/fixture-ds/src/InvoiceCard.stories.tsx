import { InvoiceCard } from "./InvoiceCard"
export default {
  title: "Blocks/Invoice Card",
  component: InvoiceCard,
  args: {
    invoiceNumber: "INV-1042",
    amountDue: "$49.00",
    dueDate: "Jan 15",
    status: "due",
    onPay: () => {},
    onDownloadPdf: () => {}
  }
}
export const Default = {}
