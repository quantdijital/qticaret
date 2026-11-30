import { Copy } from "lucide-react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import type { StatusTone } from "@qticaret/admin-ui/patterns/status-badge"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Progress } from "@qticaret/admin-ui/ui/progress"
import { formatMegabytes } from "@/features/mailboxes/api/mailboxes"
import type { MailboxView } from "@/features/mailboxes/api/mailboxes"

const M = "mailboxes"

const MX_TONE: Record<MailboxView["mx_state"], StatusTone> = {
  ours: "success",
  missing: "warning",
  unknown: "warning",
  other: "danger",
  forwarding: "danger",
}

const STATUS_TONE: Record<MailboxView["mailboxes"][number]["status"], StatusTone> = {
  active: "success",
  creating: "info",
  suspended: "danger",
}

/** The MX as last read, what it means, the records to publish and "Doğrula". */
export function MailboxDns({
  view,
  busy,
  onCheck,
}: {
  view: MailboxView
  busy: boolean
  onCheck: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{view.domain}</span>
        <StatusBadge tone={MX_TONE[view.mx_state]}>{t(`${M}.mx.${view.mx_state}`)}</StatusBadge>
      </div>
      {view.mx_state === "ours" ? null : (
        <p className="text-muted-foreground">{t(`${M}.mxHint.${view.mx_state}`)}</p>
      )}
      {view.dns_records.length > 0 ? (
        <details className="rounded-md border" open={view.mx_state !== "ours"}>
          <summary className="cursor-pointer px-3 py-2 font-medium">{t(`${M}.dns`)}</summary>
          <ul className="flex flex-col divide-y border-t">
            {view.dns_records.map((record) => (
              <li
                key={`${record.type}-${record.name}-${record.value}`}
                className="flex flex-col gap-1 px-3 py-2.5"
              >
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{record.type}</span>
                  <span className="font-mono">{record.name}</span>
                  <span>· {t(`${M}.purpose.${record.purpose}`)}</span>
                </span>
                <span className="flex items-start gap-2">
                  <code className="min-w-0 flex-1 break-all rounded bg-muted px-2 py-1 font-mono text-xs">
                    {record.value}
                  </code>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={t(`${M}.copy`, { name: record.name })}
                    onClick={() => {
                      void navigator.clipboard.writeText(record.value).then(() => {
                        toast.success(t(`${M}.copied`))
                      })
                    }}
                  >
                    <Copy aria-hidden="true" />
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {view.mx_state === "ours" ? null : (
        <div className="flex justify-end">
          <Button size="sm" variant="outline" disabled={busy} onClick={onCheck}>
            {t(`${M}.check`)}
          </Button>
        </div>
      )}
    </div>
  )
}

/** One mailbox: its address, state, use against its size, and the owner's actions. */
export function MailboxRow({
  mailbox,
  owner,
  busy,
  onReset,
  onDelete,
}: {
  mailbox: MailboxView["mailboxes"][number]
  owner: boolean
  busy: boolean
  onReset: () => void
  onDelete: () => void
}) {
  const { t, i18n } = useTranslation()
  const used = mailbox.used_mb
  // docs/27 M7 kalan 7: past the allowance, told apart from the shop's suspension
  const overQuota = mailbox.status === "suspended" && mailbox.suspended_reason === "over_quota"
  const size = formatMegabytes(mailbox.quota_mb, i18n.language)
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="break-all font-medium">{mailbox.address}</span>
          <StatusBadge tone={STATUS_TONE[mailbox.status]}>
            {overQuota ? t(`${M}.status.overQuota`) : t(`${M}.status.${mailbox.status}`)}
          </StatusBadge>
        </span>
        {overQuota ? (
          <span className="text-xs text-muted-foreground">{t(`${M}.overQuotaHint`)}</span>
        ) : null}
        {used === null ? (
          <span className="text-xs text-muted-foreground">{t(`${M}.usageUnknown`, { size })}</span>
        ) : (
          <span className="flex items-center gap-2">
            <Progress
              className="max-w-40"
              value={mailbox.quota_mb > 0 ? Math.min(100, (used / mailbox.quota_mb) * 100) : 0}
              aria-label={t(`${M}.usage`, { address: mailbox.address })}
            />
            <span className="text-xs text-muted-foreground tabular-nums">
              {t(`${M}.usageOf`, { used: formatMegabytes(used, i18n.language), size })}
            </span>
          </span>
        )}
      </div>
      {owner ? (
        <div className="flex gap-2">
          <Button size="sm" variant="outline" disabled={busy} onClick={onReset}>
            {t(`${M}.reset.open`)}
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={onDelete}>
            {t(`${M}.delete.open`)}
          </Button>
        </div>
      ) : null}
    </li>
  )
}
