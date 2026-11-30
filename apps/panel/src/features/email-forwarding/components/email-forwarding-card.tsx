import { useQuery } from "@tanstack/react-query"
import { Copy } from "lucide-react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import type { StatusTone } from "@qticaret/admin-ui/patterns/status-badge"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Label } from "@qticaret/admin-ui/ui/label"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import { useStaff } from "@/features/auth/api/staff"
import {
  emailForwardingQuery,
  mayReadForwarding,
  useForwardingChange,
} from "@/features/email-forwarding/api/email-forwarding"
import type { EmailForwarding } from "@/features/email-forwarding/api/email-forwarding"
import { ForwardingRoutes } from "./forwarding-routes"
import { ForwardingTargets } from "./forwarding-targets"

const F = "emailForwarding"

const MX_TONE: Record<EmailForwarding["mx"]["state"], StatusTone> = {
  ours: "success",
  missing: "warning",
  other: "danger",
  unknown: "warning",
}

/** The domain's MX: ready, the record to add, or another provider's (forwarding stays off). */
function MxStatus({ mx }: { mx: EmailForwarding["mx"] }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-2">
      <span className="flex items-center gap-2 text-sm">
        <span className="font-medium">{t(`${F}.mx.label`)}</span>
        <StatusBadge tone={MX_TONE[mx.state]}>{t(`${F}.mx.${mx.state}`)}</StatusBadge>
      </span>
      {mx.state === "ours" ? null : (
        <p className="text-sm text-muted-foreground">{t(`${F}.mx.${mx.state}Hint`)}</p>
      )}
      {mx.state === "missing" || mx.state === "unknown" ? (
        <ul className="divide-y rounded-md border">
          {mx.records.map((record) => (
            <li key={record.name} className="flex flex-col gap-1 px-3 py-2.5">
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{record.type}</span>
                <span className="font-mono">{record.name}</span>
              </span>
              <span className="flex items-start gap-2">
                <code className="min-w-0 flex-1 break-all rounded bg-muted px-2 py-1 font-mono text-xs">
                  {record.value}
                </code>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={t(`${F}.mx.copy`)}
                  onClick={() => {
                    void navigator.clipboard.writeText(record.value).then(() => {
                      toast.success(t(`${F}.mx.copied`))
                    })
                  }}
                >
                  <Copy aria-hidden="true" />
                </Button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

/**
 * Ayarlar > E-posta > Yönlendirmeler (docs/27 M6): `info@<domain>` and the
 * like forwarded free to the owner's own address, for shops with no
 * mailbox on their domain. Off by default; turned on only when the
 * domain's MX is the platform's (another provider's MX keeps it off and
 * says why). A target address works once its code is typed. Owner and
 * admin see it, only the owner changes it; hidden where the platform does
 * not offer it yet.
 */
export function EmailForwardingCard() {
  const { t } = useTranslation()
  const role = useStaff()?.role
  const readable = mayReadForwarding(role)
  const query = useQuery({ ...emailForwardingQuery(), enabled: readable })
  const change = useForwardingChange()
  if (!readable) {
    return null
  }
  if (query.isPending) {
    return (
      <SectionCard title={t(`${F}.title`)}>
        <Skeleton className="h-24 w-full" />
      </SectionCard>
    )
  }
  const forwarding = query.data?.available ? query.data.forwarding : null
  if (!forwarding) {
    return null
  }
  const owner = role === "owner"
  return (
    <SectionCard
      title={t(`${F}.title`)}
      description={t(`${F}.description`, { domain: forwarding.domain })}
    >
      {forwarding.sender_ready ? (
        <div className="flex flex-col gap-5">
          <MxStatus mx={forwarding.mx} />
          <div className="flex items-center gap-3">
            <Switch
              id="email-forwarding-enabled"
              aria-describedby="email-forwarding-enabled-hint"
              checked={forwarding.enabled}
              disabled={!owner || change.isPending}
              onCheckedChange={(enabled) => {
                change.mutate({
                  action: "set",
                  enabled,
                  catch_all_target_id: forwarding.catch_all_target_id,
                })
              }}
            />
            <div className="flex flex-col">
              <Label htmlFor="email-forwarding-enabled">{t(`${F}.enabled`)}</Label>
              <span id="email-forwarding-enabled-hint" className="text-xs text-muted-foreground">
                {t(`${F}.enabledHint`)}
              </span>
            </div>
          </div>
          {forwarding.auto_off && !forwarding.enabled ? (
            <p role="status" className="text-sm text-destructive-text">
              {t(`${F}.autoOff.${forwarding.auto_off}`)}
            </p>
          ) : null}
          <ForwardingTargets forwarding={forwarding} owner={owner} />
          <ForwardingRoutes forwarding={forwarding} owner={owner} />
          <p className="text-xs text-muted-foreground">
            {t(`${F}.today`, {
              count: forwarding.forwarded_today,
              cap: forwarding.daily_cap,
            })}
          </p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t(`${F}.senderNotReady`)}</p>
      )}
    </SectionCard>
  )
}
