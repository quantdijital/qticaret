import { ExternalLink } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import type { AdminLegacyOrder, LegacyOrderAddress, LegacyOrderNote } from "@qticaret/types"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { DialogSection } from "@qticaret/admin-ui/ui/dialog"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@qticaret/admin-ui/ui/table"
import { formatCount, formatDateTime, formatMoney } from "@qticaret/admin-ui/lib/format"
import { L, addressLines, totalRows } from "@/features/customers/legacy-orders"
import { plainText } from "@/features/customers/legacy-text"

/** The erased mark (KVKK): the order stays, its personal parts do not. */
export function ErasedBadge() {
  const { t } = useTranslation()
  return <StatusBadge tone="neutral">{t(`${L}.erased`)}</StatusBadge>
}

/** A link to the old platform's side (a parcel's page, an invoice): a new tab, nothing passed along. */
export function OutLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 font-medium hover:underline"
    >
      {children}
      <ExternalLink className="size-3.5 text-muted-foreground" aria-hidden="true" />
    </a>
  )
}

/** A label and its value on one line; nothing when there is no value. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  if (children === null || children === undefined || children === "") {
    return null
  }
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right break-words">{children}</dd>
    </div>
  )
}

export function LinesTable({ order }: { order: AdminLegacyOrder }) {
  const { t } = useTranslation()
  const money = (amount: string | null) =>
    amount === null ? "—" : formatMoney(amount, order.currency_code)
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t(`${L}.lines.product`)}</TableHead>
          <TableHead className="text-right">{t(`${L}.lines.quantity`)}</TableHead>
          <TableHead className="hidden text-right sm:table-cell">
            {t(`${L}.lines.unitPrice`)}
          </TableHead>
          <TableHead className="text-right">{t(`${L}.lines.total`)}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {order.lines.map((line, index) => (
          <TableRow key={`${line.title}-${String(index)}`}>
            <TableCell className="max-w-0 min-w-40 whitespace-normal">
              <span className="block font-medium break-words">{plainText(line.title)}</span>
              {line.variant || line.sku ? (
                <span className="block text-xs break-words text-muted-foreground">
                  {[
                    line.variant ? plainText(line.variant) : null,
                    line.sku ? t(`${L}.lines.sku`, { sku: line.sku }) : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              ) : null}
            </TableCell>
            <TableCell className="text-right tabular-nums">{formatCount(line.quantity)}</TableCell>
            <TableCell className="hidden text-right tabular-nums sm:table-cell">
              {money(line.unit_price)}
            </TableCell>
            <TableCell className="text-right font-medium tabular-nums">
              {money(line.total)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

export function TotalsList({ order }: { order: AdminLegacyOrder }) {
  const { t } = useTranslation()
  const rows = totalRows(order.totals)
  return (
    <dl className="flex flex-col gap-1.5">
      {rows.map((row) => (
        <Fact key={row.key} label={t(`${L}.totals.${row.key}`)}>
          <span className="tabular-nums">
            {row.key === "discount_total" || row.key === "refunded_total" ? "−" : ""}
            {formatMoney(row.amount.replace(/^-/, ""), order.currency_code)}
          </span>
        </Fact>
      ))}
      <div className="flex items-baseline justify-between gap-4 border-t pt-2 text-sm font-medium">
        <dt>{t(`${L}.totals.total`)}</dt>
        <dd className="tabular-nums">{formatMoney(order.totals.total, order.currency_code)}</dd>
      </div>
      {order.totals.prices_include_tax ? (
        <p className="text-xs text-muted-foreground">{t(`${L}.totals.taxIncluded`)}</p>
      ) : null}
    </dl>
  )
}

function AddressBlock({ title, address }: { title: string; address: LegacyOrderAddress | null }) {
  const lines = addressLines(address)
  if (lines.length === 0) {
    return null
  }
  return (
    <div className="flex min-w-0 flex-col gap-1 text-sm">
      <span className="text-xs font-medium text-muted-foreground">{title}</span>
      {lines.map((line, index) => (
        <span key={`${line}-${String(index)}`} className="break-words">
          {line}
        </span>
      ))}
    </div>
  )
}

/** Billing and shipping side by side (stacked on a phone); none drawn when both are empty. */
export function Addresses({ order }: { order: AdminLegacyOrder }) {
  const { t } = useTranslation()
  if (addressLines(order.billing).length === 0 && addressLines(order.shipping).length === 0) {
    return null
  }
  return (
    <DialogSection title={t(`${L}.addresses`)}>
      <div className="grid gap-4 sm:grid-cols-2">
        <AddressBlock title={t(`${L}.billing`)} address={order.billing} />
        <AddressBlock title={t(`${L}.shipping`)} address={order.shipping} />
      </div>
    </DialogSection>
  )
}

function NoteList({ title, notes }: { title: string; notes: LegacyOrderNote[] }) {
  if (notes.length === 0) {
    return null
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span className="text-xs font-medium text-muted-foreground">{title}</span>
      <ul className="flex flex-col gap-2">
        {notes.map((note, index) => (
          <li
            key={`${note.at ?? ""}-${String(index)}`}
            className="rounded-md border bg-muted/40 px-3 py-2 text-sm"
          >
            <p className="break-words whitespace-pre-line">{note.text}</p>
            {note.at ? (
              <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                {formatDateTime(note.at)}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The notes the customer was sent, then the shop's own, apart. */
export function Notes({
  customer,
  staff,
}: {
  customer: LegacyOrderNote[]
  staff: LegacyOrderNote[]
}) {
  const { t } = useTranslation()
  if (customer.length === 0 && staff.length === 0) {
    return null
  }
  return (
    <DialogSection title={t(`${L}.notes.title`)}>
      <div className="grid gap-4 sm:grid-cols-2">
        <NoteList title={t(`${L}.notes.customer`)} notes={customer} />
        <NoteList title={t(`${L}.notes.staff`)} notes={staff} />
      </div>
    </DialogSection>
  )
}
