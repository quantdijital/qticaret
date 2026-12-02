import { Loader2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import {
  INVOICE_NUMBER_PATTERN,
  MAX_INVOICE_PDF_BYTES,
  useSendInvoiceNumber,
  useUploadMarketplaceInvoicePdf,
} from "@/features/orders/api/marketplace-packages"
import type { MarketplacePackage } from "@/features/orders/api/marketplace-packages"
import { errorText } from "@/lib/errors"

const M = "orders.marketplace"

/** The invoice line of a package (T-P7b): its document sent, waiting, or a PDF given. */
export function InvoiceStatus({ pkg }: { pkg: MarketplacePackage }) {
  const { t } = useTranslation()
  const state = pkg.invoice_sent_at
    ? "sent"
    : pkg.invoice_doc
      ? "waiting"
      : pkg.invoice_file
        ? "file"
        : null
  if (!state) {
    return null
  }
  return (
    <p className="text-xs text-muted-foreground" data-testid="marketplace-invoice-status">
      {t(`${M}.invoiceState.${state}`)}
    </p>
  )
}

/** "Fatura numarası": typed, checked as the server does, sent; Vazgeç closes it. */
export function InvoiceNumberForm({ orderId, onDone }: { orderId: string; onDone: () => void }) {
  const { t } = useTranslation()
  const send = useSendInvoiceNumber(orderId)
  const [value, setValue] = useState("")
  const typed = value.trim()
  const invalid = typed !== "" && !INVOICE_NUMBER_PATTERN.test(typed)
  return (
    <form
      noValidate
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        send.mutate(typed, {
          onSuccess: () => {
            toast.success(t(`${M}.queued`))
            onDone()
          },
          onError: (error) => toast.error(errorText(t, error)),
        })
      }}
    >
      <Input
        aria-label={t(`${M}.invoiceNumber`)}
        placeholder={t(`${M}.invoicePlaceholder`)}
        maxLength={50}
        value={value}
        aria-invalid={invalid || undefined}
        onChange={(event) => {
          setValue(event.target.value)
        }}
      />
      {invalid ? <p className="text-xs text-destructive-text">{t(`${M}.invoiceInvalid`)}</p> : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="cancel" size="sm" disabled={send.isPending} onClick={onDone}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" size="sm" disabled={typed === "" || invalid || send.isPending}>
          {send.isPending ? <Loader2 className="animate-spin" /> : null}
          {t(`${M}.sendInvoice`)}
        </Button>
      </div>
    </form>
  )
}

/** "Fatura PDF'i": a PDF of at most 5 MB, after the number; Vazgeç closes it. */
export function InvoicePdfForm({ orderId, onDone }: { orderId: string; onDone: () => void }) {
  const { t } = useTranslation()
  const upload = useUploadMarketplaceInvoicePdf(orderId)
  const [file, setFile] = useState<File | null>(null)
  const problem = !file
    ? null
    : file.type !== "application/pdf"
      ? "pdfOnly"
      : file.size > MAX_INVOICE_PDF_BYTES
        ? "pdfTooLarge"
        : null
  return (
    <form
      noValidate
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (!file || problem) {
          return
        }
        upload.mutate(file, {
          onSuccess: () => {
            toast.success(t(`${M}.queued`))
            onDone()
          },
          onError: (error) => toast.error(errorText(t, error)),
        })
      }}
    >
      <Input
        type="file"
        accept="application/pdf"
        aria-label={t(`${M}.invoicePdf`)}
        data-testid="marketplace-invoice-pdf"
        onChange={(event) => {
          setFile(event.target.files?.[0] ?? null)
        }}
      />
      <p className={problem ? "text-xs text-destructive-text" : "text-xs text-muted-foreground"}>
        {t(`${M}.${problem ?? "pdfHint"}`)}
      </p>
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="cancel"
          size="sm"
          disabled={upload.isPending}
          onClick={onDone}
        >
          {t("common.cancel")}
        </Button>
        <Button type="submit" size="sm" disabled={!file || problem !== null || upload.isPending}>
          {upload.isPending ? <Loader2 className="animate-spin" /> : null}
          {t(`${M}.uploadPdf`)}
        </Button>
      </div>
    </form>
  )
}
