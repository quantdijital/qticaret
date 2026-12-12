import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Info, PencilLine } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { Alert, AlertDescription } from "@qticaret/admin-ui/ui/alert"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import { automationsQuery, useToggleAutomation } from "@/features/settings/api/automations"
import type { AutomationView } from "@/features/settings/api/automations"
import { customerMessagesQuery } from "@/features/settings/api/customer-messages"
import type { CustomerMessage } from "@/features/settings/api/customer-messages"
import { sectionQuery } from "@/features/settings/api/sections"
import type { AutomationSettings } from "@/features/settings/api/sections"
import { errorText } from "@/lib/errors"
import { AUTOMATION_PARAMS } from "@/features/settings/automation-params"
import { AutomationParams } from "./automation-params"
import { CustomerMessageDialog } from "./customer-message-dialog"

const A = "settings.marketing.automations"

function AutomationRow({
  automation,
  settings,
  message,
  checked,
  toggling,
  onToggle,
  onEdit,
}: {
  automation: AutomationView
  settings: AutomationSettings | undefined
  message: CustomerMessage | undefined
  checked: boolean
  toggling: boolean
  onToggle: (enabled: boolean) => void
  onEdit: () => void
}) {
  const { t } = useTranslation()
  const id = `automation-${automation.key}`
  const name = t(`${A}.items.${automation.key}.name`)
  const spec = AUTOMATION_PARAMS[automation.key]
  return (
    <li className="flex flex-col gap-3 border-t px-5 py-4">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-[1_1_18rem] flex-col gap-0.5">
          <span className="flex flex-wrap items-center gap-2">
            <label htmlFor={id} className="text-sm font-medium">
              {name}
            </label>
            <StatusBadge tone={checked ? "success" : "neutral"}>
              {t(checked ? `${A}.on` : `${A}.off`)}
            </StatusBadge>
          </span>
          <span id={`${id}-hint`} className="text-[13px] text-muted-foreground">
            {t(`${A}.items.${automation.key}.description`)}
          </span>
          <span className="text-xs text-muted-foreground">
            {t(`${A}.sent`, { count: automation.sent_30d, sent: formatCount(automation.sent_30d) })}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!message}
            onClick={onEdit}
            aria-label={`${t(`${A}.editText`)}: ${name}`}
          >
            <PencilLine aria-hidden="true" />
            {t(`${A}.editText`)}
          </Button>
          <Switch
            id={id}
            aria-describedby={`${id}-hint`}
            checked={checked}
            disabled={toggling}
            onCheckedChange={onToggle}
          />
        </div>
      </div>
      {automation.key === "cart_reminder" ? (
        <p className="text-[13px] text-muted-foreground">
          {t(`${A}.params.cartDelay`)}{" "}
          <Link
            to="/extensions/$id"
            params={{ id: "abandoned_cart" }}
            search={{ part: "setup" }}
            className="font-medium text-primary-text underline underline-offset-4"
          >
            {t(`${A}.params.cartLink`)}
          </Link>
        </p>
      ) : spec && settings ? (
        <AutomationParams automation={automation.key} spec={spec} values={settings} />
      ) : null}
    </li>
  )
}

/**
 * Pazarlama > Otomasyonlar (docs/27 M4): the e-mails that go by
 * themselves, each with its switch (saved at once where it lives), the
 * last 30 days' count, its settings and its words in the customer
 * message dialog. The words are the plain message texts for now; the
 * block editor (PR #572) takes them over later.
 */
export function AutomationsCard() {
  const { t } = useTranslation()
  const list = useQuery(automationsQuery())
  const section = useQuery(sectionQuery<AutomationSettings>("automations"))
  const messages = useQuery(customerMessagesQuery(null))
  const toggle = useToggleAutomation()
  const [open, setOpen] = useState<string | null>(null)
  const byName = (name: string) => messages.data?.messages.find((message) => message.name === name)
  const chosen = open ? byName(open) : undefined
  const pending = toggle.isPending ? toggle.variables : undefined
  return (
    <SectionCard title={t(`${A}.title`)} description={t(`${A}.description`)} flush>
      {list.isError ? (
        <div className="p-5">
          <ErrorState text={errorText(t, list.error)} onRetry={() => void list.refetch()} />
        </div>
      ) : !list.data ? (
        <div className="p-5">
          <Skeleton className="h-96" />
        </div>
      ) : (
        <ul>
          {list.data.map((automation) => {
            // While its switch saves, the row shows where it is going
            const going = pending?.automation.key === automation.key ? pending.enabled : undefined
            return (
              <AutomationRow
                key={automation.key}
                automation={automation}
                settings={section.data?.values}
                message={byName(automation.template)}
                checked={going ?? automation.enabled}
                toggling={going !== undefined}
                onToggle={(enabled) => {
                  const name = t(`${A}.items.${automation.key}.name`)
                  toggle.mutate(
                    { automation, enabled },
                    {
                      onSuccess: () =>
                        toast.success(t(enabled ? `${A}.turnedOn` : `${A}.turnedOff`, { name })),
                      onError: (failure) => toast.error(errorText(t, failure)),
                    }
                  )
                }}
                onEdit={() => {
                  setOpen(automation.template)
                }}
              />
            )
          })}
        </ul>
      )}
      <div className="border-t p-5">
        <Alert>
          <Info aria-hidden="true" />
          <AlertDescription>{t(`${A}.note`)}</AlertDescription>
        </Alert>
      </div>
      {chosen ? (
        <CustomerMessageDialog
          key={chosen.name}
          message={chosen}
          onClose={() => {
            setOpen(null)
          }}
        />
      ) : null}
    </SectionCard>
  )
}
