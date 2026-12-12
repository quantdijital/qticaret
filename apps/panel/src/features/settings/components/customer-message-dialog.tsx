import { Link } from "@tanstack/react-router"
import { Info, LayoutTemplate, Lock, RotateCcw } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { FormDialog } from "@qticaret/admin-ui/patterns/form-dialog"
import { isLockedBodyTemplate } from "@qticaret/types/email-layout"
import { Alert, AlertDescription } from "@qticaret/admin-ui/ui/alert"
import { Button } from "@qticaret/admin-ui/ui/button"
import { DialogBody } from "@qticaret/admin-ui/ui/dialog"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@qticaret/admin-ui/ui/tabs"
import { useCan } from "@/features/auth/api/staff"
import { useSaveCustomerMessage } from "@/features/settings/api/customer-messages"
import type { CustomerMessage, MessageLocale } from "@/features/settings/api/customer-messages"
import {
  SMS_MAX_PARTS,
  bodyOf,
  defaultsOf,
  draftOf,
  fieldsOf,
  smsCount,
  missingTokens,
  unknownTokens,
  valuesOf,
} from "@/features/settings/customer-messages"
import type { TextValues } from "@/features/settings/customer-messages"
import { errorText } from "@/lib/errors"
import { MessageTextField } from "./customer-message-fields"
import { CustomerMessagePreview } from "./customer-message-preview"

const C = "settings.notifications.customer"
const NAMES = "settings.notifications.templates.names"
const TAB_BODY = "flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden"

/** Whether it goes: a switch here, "zorunlu" with why, or where its feature turns it on. */
function SendSwitch({
  message,
  enabled,
  onChange,
  disabled,
}: {
  message: CustomerMessage
  enabled: boolean
  onChange: (enabled: boolean) => void
  disabled: boolean
}) {
  const { t } = useTranslation()
  const cart = message.name === "cart.reminder"
  if (message.switch === "here") {
    return (
      <div className="flex min-h-11 items-center justify-between gap-4 rounded-md border px-4 py-2">
        <label htmlFor="customer-message-enabled" className="flex flex-col gap-0.5">
          <span className="text-sm font-medium">{t(`${C}.send`)}</span>
          <span className="text-xs text-muted-foreground">{t(`${C}.sendHint`)}</span>
        </label>
        <Switch
          id="customer-message-enabled"
          checked={enabled}
          disabled={disabled}
          onCheckedChange={onChange}
        />
      </div>
    )
  }
  return (
    <Alert>
      <Info aria-hidden="true" />
      <AlertDescription className="flex flex-col items-start gap-1">
        {message.switch === "required" ? (
          <p>
            {t(`${C}.requiredHint.${message.name}`, {
              defaultValue: t(`${C}.requiredHint.default`),
            })}
          </p>
        ) : (
          <>
            {/* The cart reminder is switched on its own tab; the automations (docs/27 M4) on theirs */}
            <p>
              {cart
                ? t(enabled ? `${C}.marketingOn` : `${C}.marketingOff`)
                : t(enabled ? `${C}.automationOn` : `${C}.automationOff`)}
            </p>
            <Link
              to="/extensions/$id"
              params={{ id: cart ? "abandoned_cart" : "automations" }}
              search={{ part: "setup" }}
              className="font-medium text-primary-text underline underline-offset-4"
            >
              {t(cart ? `${C}.marketingLink` : `${C}.automationLink`)}
            </Link>
          </>
        )}
      </AlertDescription>
    </Alert>
  )
}

/**
 * One customer message's words and switch (adr/0036 Ek 2026-11-10), in
 * the standard dialog: the e-mail's and the SMS's texts in their tabs,
 * each beside the message as it would read, "Varsayılana dön" to put the
 * platform's words back. Owner and admin change them; others read. In
 * another language (docs/24 E3) only the words, against that language's
 * platform words; the switch stays on the Turkish tab.
 */
export function CustomerMessageDialog({
  message,
  locale = null,
  onClose,
  onLayout,
}: {
  message: CustomerMessage
  /** The words' language (docs/24 E3): null is Turkish, with the switch. */
  locale?: MessageLocale
  onClose: () => void
  /** Opens the e-mail's layout in blocks (docs/27 M3), for a message that has one. */
  onLayout?: () => void
}) {
  const { t } = useTranslation()
  const editable = useCan("settings")
  const save = useSaveCustomerMessage(message.name, locale)
  const [values, setValues] = useState<TextValues>(() => valuesOf(message))
  const [enabled, setEnabled] = useState(message.enabled)
  const [tab, setTab] = useState<"email" | "sms">(message.channels[0] ?? "email")
  const body = bodyOf(message, values, enabled)
  const dirty = Object.keys(body).length > 0
  const typed = Object.values(values).join("\n")
  const sms = values.sms ?? ""
  const valid =
    unknownTokens(typed, message).length === 0 &&
    // A field left empty takes the platform's text, which keeps what it must
    message.fields.every((field) => {
      const text = values[field.field] ?? ""
      return text.trim() === "" || missingTokens(text, message, field.field).length === 0
    }) &&
    (message.fields.every((field) => field.field !== "sms") ||
      smsCount(sms, message).parts <= SMS_MAX_PARTS)
  const defaults = defaultsOf(message)
  const atDefaults = message.fields.every(
    (field) => (values[field.field] ?? "").trim() === field.default.trim()
  )
  const channels = message.channels.filter((channel) => fieldsOf(message, channel).length > 0)
  const set = (field: keyof TextValues) => (text: string) => {
    setValues((current) => ({ ...current, [field]: text }))
  }

  const fields = (channel: "email" | "sms") => (
    <div className="grid min-w-0 gap-6 lg:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-5">
        {fieldsOf(message, channel).map((field) => (
          <MessageTextField
            key={field}
            message={message}
            field={field}
            value={values[field] ?? ""}
            onChange={set(field)}
            disabled={!editable || save.isPending}
          />
        ))}
      </div>
      <CustomerMessagePreview
        message={message}
        draft={draftOf(message, values)}
        editable={editable}
        valid={valid}
        channel={channel}
        locale={locale}
      />
    </div>
  )

  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
      size="xl"
      pane="fixed"
      title={
        locale
          ? `${t(`${NAMES}.${message.name}`)} · ${t(`translations.tabs.${locale}`)}`
          : t(`${NAMES}.${message.name}`)
      }
      description={t(`${C}.kind.${message.kind}`)}
      dirty={dirty}
      saving={save.isPending}
      canSubmit={editable && valid}
      onSubmit={() => {
        save.mutate(body, {
          onSuccess: () => {
            toast.success(t(`${C}.saved`))
            onClose()
          },
        })
      }}
      footerStart={
        editable && message.fields.length > 0 ? (
          <Button
            type="button"
            variant="ghost"
            disabled={atDefaults || save.isPending}
            onClick={() => {
              setValues(defaults)
            }}
          >
            <RotateCcw />
            {t(`${C}.reset`)}
          </Button>
        ) : null
      }
    >
      <div className="flex shrink-0 flex-col gap-3">
        {locale ? (
          <Alert>
            <Info aria-hidden="true" />
            <AlertDescription>{t(`${C}.switchInTurkish`)}</AlertDescription>
          </Alert>
        ) : (
          <SendSwitch
            message={message}
            enabled={enabled}
            onChange={setEnabled}
            disabled={!editable || save.isPending}
          />
        )}
        {message.body && onLayout ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={dirty || save.isPending}
              onClick={onLayout}
            >
              <LayoutTemplate />
              {t(`${C}.layout.open`)}
            </Button>
            <p className="text-xs text-muted-foreground">
              {t(dirty ? `${C}.layout.saveFirst` : `${C}.layout.openHint`)}
            </p>
          </div>
        ) : null}
        {!message.body && onLayout && isLockedBodyTemplate(message.name) ? (
          // PR #584 (O1): a one-time link or code anyone can have sent; no blocks of the shop's
          <p className="flex items-start gap-2 text-xs text-muted-foreground">
            <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {t(`${C}.layout.locked`)}
          </p>
        ) : null}
        {save.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{errorText(t, save.error)}</AlertDescription>
          </Alert>
        ) : null}
      </div>
      {channels.length === 0 ? (
        <DialogBody>
          <p className="text-sm text-muted-foreground">{t(`${C}.fixedText`)}</p>
          <CustomerMessagePreview
            message={message}
            draft={{}}
            editable={false}
            valid
            channel="email"
            locale={locale}
          />
        </DialogBody>
      ) : (
        <Tabs
          value={tab}
          onValueChange={(next) => {
            setTab(next as "email" | "sms")
          }}
          className="flex min-h-0 flex-1 flex-col gap-5"
        >
          <TabsList className="w-full shrink-0 sm:w-fit">
            {channels.map((channel) => (
              <TabsTrigger key={channel} value={channel}>
                {t(`${C}.channels.${channel}`)}
              </TabsTrigger>
            ))}
          </TabsList>
          {channels.map((channel) => (
            <TabsContent key={channel} value={channel} forceMount className={TAB_BODY}>
              <DialogBody>{fields(channel)}</DialogBody>
            </TabsContent>
          ))}
        </Tabs>
      )}
    </FormDialog>
  )
}
