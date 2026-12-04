import { useQuery } from "@tanstack/react-query"
import { AlertTriangle, ChevronRight, CircleCheck, Loader2, PlugZap, RefreshCw } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Field } from "@qticaret/admin-ui/patterns/form-section"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import { NOT_A_LOGIN, useAccountActions } from "@/features/settings/account-actions"
import { providerAccountsQuery } from "@/features/settings/api/payments"
import type { ProviderAccount } from "@/features/settings/api/payments"
import {
  WOOCOMMERCE_PROVIDER,
  connectionProblems,
} from "@/features/settings/api/migration-woocommerce"
import type {
  WooCommerceSettings,
  WooConnectionValues,
} from "@/features/settings/api/migration-woocommerce"
import { WooKeyRemoval } from "@/features/settings/components/migration/woo-key-removal"
import { cn } from "@qticaret/admin-ui/lib/utils"

const W = "settings.migration.woocommerce"
const EMPTY: WooConnectionValues = { siteUrl: "", consumerKey: "", consumerSecret: "" }
const FIELDS = [
  { key: "siteUrl", id: "woo-site", placeholder: "https://magazaniz.com", span: true },
  { key: "consumerKey", id: "woo-key", placeholder: "ck_1a2b3c4d…", span: false },
  { key: "consumerSecret", id: "woo-secret", placeholder: "cs_5e6f7a8b…", span: false },
] as const

/** The saved connection's one line: its site and whether the key works; never the key itself. */
function SavedLine({ account }: { account: ProviderAccount<WooCommerceSettings> }) {
  const { t } = useTranslation()
  const site = account.settings?.site_url ?? ""
  const ok = account.state === "connected"
  const Icon = ok ? CircleCheck : AlertTriangle
  return (
    <p className="flex items-start gap-2 text-sm" data-testid="woo-saved">
      <Icon
        aria-hidden="true"
        className={cn(
          "h-lh w-4 shrink-0",
          ok
            ? "text-success-text"
            : account.state === "unverified"
              ? "text-warning-text"
              : "text-destructive-text"
        )}
      />
      <span className="min-w-0 break-all">
        {t(
          `${W}.states.${ok ? "connected" : account.state === "unverified" ? "unverified" : "rejected"}`,
          {
            site,
          }
        )}
      </span>
    </p>
  )
}

/**
 * The owner's WooCommerce site (adr/0042): its address and a REST key with
 * read permission, checked as they are saved. Saved, the form folds into
 * one line (the key is never shown again) with a test, a new connection
 * and the key's removal.
 */
export function WooCommerceConnection() {
  const { t } = useTranslation()
  const accounts = useQuery(providerAccountsQuery())
  const actions = useAccountActions(WOOCOMMERCE_PROVIDER, "WooCommerce", "settings.migration")
  const account = accounts.data?.accounts.find((each) => each.provider === WOOCOMMERCE_PROVIDER) as
    ProviderAccount<WooCommerceSettings> | undefined
  const saved = account !== undefined && account.state !== "not_configured" && account.settings
  const [editing, setEditing] = useState(false)
  const [values, setValues] = useState<WooConnectionValues>(EMPTY)
  const [shown, setShown] = useState(false)
  if (saved && !editing) {
    return (
      <div className="flex flex-col gap-3 rounded-md border px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
        <SavedLine account={account} />
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={actions.busy} onClick={actions.test}>
            {actions.check.isPending ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            {t(`${W}.test`)}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setEditing(true)
            }}
          >
            {t(`${W}.reconnect`)}
          </Button>
          <WooKeyRemoval actions={actions} />
        </div>
      </div>
    )
  }
  const problems = connectionProblems(values)
  const submit = async () => {
    setShown(true)
    if (Object.keys(problems).length > 0) {
      return
    }
    const done = await actions.submit({
      settings: { site_url: values.siteUrl.trim() },
      secrets: {
        consumer_key: values.consumerKey.trim(),
        consumer_secret: values.consumerSecret.trim(),
      },
    })
    if (done) {
      // The key is the server's now: nothing of it stays on the page
      setValues(EMPTY)
      setShown(false)
      setEditing(false)
    }
  }
  return (
    <div className="flex flex-col gap-3 rounded-md border p-3" data-testid="woo-connection">
      <p className="text-[13px] text-muted-foreground">{t(`${W}.intro`)}</p>
      <details className="group/help rounded-md bg-muted/60 px-3 py-2 text-[13px]">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 font-medium [&::-webkit-details-marker]:hidden">
          <ChevronRight
            aria-hidden="true"
            className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open/help:rotate-90"
          />
          {t(`${W}.help.title`)}
        </summary>
        <ol className="mt-2 flex list-decimal flex-col gap-1 pl-5 text-muted-foreground">
          {(["menu", "add", "permission", "copy"] as const).map((step) => (
            <li key={step}>{t(`${W}.help.${step}`)}</li>
          ))}
        </ol>
      </details>
      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map((field) => (
          <Field
            key={field.key}
            label={t(`${W}.fields.${field.key}`)}
            htmlFor={field.id}
            className={field.span ? "sm:col-span-2" : ""}
            error={shown && problems[field.key] ? t(problems[field.key] ?? "") : undefined}
          >
            <Input
              id={field.id}
              {...NOT_A_LOGIN}
              type={
                field.key === "consumerSecret"
                  ? "password"
                  : field.key === "siteUrl"
                    ? "url"
                    : "text"
              }
              {...(field.key === "siteUrl" ? { inputMode: "url" as const } : {})}
              spellCheck={false}
              placeholder={field.placeholder}
              value={values[field.key]}
              onChange={(event) => {
                setValues((was) => ({ ...was, [field.key]: event.target.value }))
              }}
            />
          </Field>
        ))}
      </div>
      {actions.failure ? (
        <p
          className="flex items-start gap-2 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
          role="alert"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {actions.failure}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button disabled={actions.busy} onClick={() => void submit()}>
          {actions.save.isPending ? <Loader2 className="animate-spin" /> : <PlugZap />}
          {t(`${W}.save`)}
        </Button>
        {saved ? (
          <Button
            variant="outline"
            onClick={() => {
              setValues(EMPTY)
              setShown(false)
              setEditing(false)
            }}
          >
            {t(`${W}.cancel`)}
          </Button>
        ) : null}
      </div>
    </div>
  )
}
