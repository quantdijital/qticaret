import { useQuery } from "@tanstack/react-query"
import { ChevronRight } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "@qticaret/admin-ui/ui/toggle-group"
import type { StorefrontExtraLocale } from "@qticaret/types/locale"
import { customerMessagesQuery } from "@/features/settings/api/customer-messages"
import type { CustomerMessage, MessageLocale } from "@/features/settings/api/customer-messages"
import { groupMessages, isReworded } from "@/features/settings/customer-messages"
import { useExtraLocales } from "@/features/translations/locales"
import { errorText } from "@/lib/errors"
import { CustomerMessageDialog } from "./customer-message-dialog"
import { MessageLayoutDialog } from "./message-layout-dialog"

const C = "settings.notifications.customer"
const NAMES = "settings.notifications.templates.names"
const TURKISH = "tr"

function MessageRow({ message, onOpen }: { message: CustomerMessage; onOpen: () => void }) {
  const { t } = useTranslation()
  const channels = message.channels.map((channel) => t(`${C}.channels.${channel}`)).join(" · ")
  return (
    <li className="border-t">
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-14 w-full items-center gap-3 px-5 py-3 text-left hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring focus-visible:outline-solid"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-sm font-medium">{t(`${NAMES}.${message.name}`)}</span>
          <span className="text-xs text-muted-foreground">{channels}</span>
        </span>
        <span className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
          {isReworded(message) ? <StatusBadge tone="info">{t(`${C}.reworded`)}</StatusBadge> : null}
          {message.switch === "required" ? (
            <StatusBadge tone="neutral">{t(`${C}.required`)}</StatusBadge>
          ) : (
            <StatusBadge tone={message.enabled ? "success" : "warning"}>
              {t(message.enabled ? `${C}.on` : `${C}.off`)}
            </StatusBadge>
          )}
        </span>
        <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </button>
    </li>
  )
}

/**
 * "Türkçe | English" over the list (docs/24 E3), as the other translation
 * tabs: only when the shop turned a storefront language on.
 */
function MessageLanguageSwitch({
  locales,
  locale,
  onChange,
}: {
  locales: readonly StorefrontExtraLocale[]
  locale: MessageLocale
  onChange: (locale: MessageLocale) => void
}) {
  const { t } = useTranslation()
  return (
    <ToggleGroup
      type="single"
      size="sm"
      variant="outline"
      className="self-start"
      aria-label={t("translations.tabs.label")}
      value={locale ?? TURKISH}
      onValueChange={(next) => {
        if (next) {
          onChange(next === TURKISH ? null : (next as StorefrontExtraLocale))
        }
      }}
    >
      {[TURKISH, ...locales].map((code) => (
        <ToggleGroupItem
          key={code}
          value={code}
          className="px-3 text-xs data-[state=on]:bg-accent data-[state=on]:text-accent-foreground"
        >
          {t(`translations.tabs.${code}`)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

/**
 * Settings > Notifications > Müşteri mesajları (adr/0036 Ek 2026-11-10):
 * every message the shop's customers get, under its group; a row opens
 * the message's words and switch in one dialog; in English (docs/24 E3)
 * its words for English orders.
 */
export function CustomerMessagesCard() {
  const { t } = useTranslation()
  const locales = useExtraLocales()
  const [asked, setLocale] = useState<MessageLocale>(null)
  // A language the shop turned off since is Turkish again
  const locale = asked && locales.includes(asked) ? asked : null
  const list = useQuery(customerMessagesQuery(locale))
  const [open, setOpen] = useState<string | null>(null)
  const messages = list.data?.messages ?? []
  const chosen = messages.find((message) => message.name === open) ?? null
  // The e-mail's layout in blocks (docs/27 M3), opened from the message's dialog
  const [layout, setLayout] = useState<string | null>(null)
  const laidOut = messages.find((message) => message.name === layout) ?? null
  return (
    <SectionCard title={t(`${C}.title`)} description={t(`${C}.description`)} flush>
      {locales.length > 0 ? (
        <div className="flex flex-col gap-2 border-t px-5 py-3">
          <MessageLanguageSwitch locales={locales} locale={locale} onChange={setLocale} />
          {locale ? <p className="text-xs text-muted-foreground">{t(`${C}.englishHint`)}</p> : null}
        </div>
      ) : null}
      {list.isError ? (
        <div className="p-5">
          <ErrorState text={errorText(t, list.error)} onRetry={() => void list.refetch()} />
        </div>
      ) : !list.data ? (
        <div className="p-5">
          <Skeleton className="h-96" />
        </div>
      ) : (
        <div className="flex flex-col">
          {groupMessages(messages).map(({ group, messages: rows }) => (
            <section key={group} aria-labelledby={`customer-messages-${group}`}>
              <h3
                id={`customer-messages-${group}`}
                className="border-t bg-muted/40 px-5 py-2 text-xs font-medium text-muted-foreground"
              >
                {t(`${C}.groups.${group}`)}
              </h3>
              <ul>
                {rows.map((message) => (
                  <MessageRow
                    key={message.name}
                    message={message}
                    onOpen={() => {
                      setOpen(message.name)
                    }}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {chosen ? (
        <CustomerMessageDialog
          key={`${chosen.name}:${locale ?? "tr"}`}
          message={chosen}
          locale={locale}
          onClose={() => {
            setOpen(null)
          }}
          onLayout={() => {
            setOpen(null)
            setLayout(chosen.name)
          }}
        />
      ) : null}
      {laidOut?.body ? (
        <MessageLayoutDialog
          key={`${laidOut.name}:${locale ?? "tr"}`}
          message={{ ...laidOut, body: laidOut.body }}
          locale={locale}
          onClose={() => {
            setLayout(null)
          }}
        />
      ) : null}
    </SectionCard>
  )
}
