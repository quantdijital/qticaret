import { useMutation } from "@tanstack/react-query"
import { ChevronRight, Store } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Label } from "@qticaret/admin-ui/ui/label"
import { ENTRY_CODE_INVALID, entryShops, requestEntryCode } from "@/features/auth/api/app-entry"
import type { EntryFailure } from "@/features/auth/api/app-entry"
import { AuthHeading, AuthShell } from "@/features/auth/components/auth-shell"
import { rememberShops, rememberedShops } from "@/lib/app/shops"
import type { AppShop } from "@/lib/app/shops"
import { switchShop } from "@/lib/app/switch"

type Step = { at: "shops" } | { at: "email" } | { at: "code"; email: string }

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * The app's first screens (adr/0094 Ek 2026-12-11 §5): the shops already
 * known, or the e-mail, a one-time code from the control plane and the
 * shops that e-mail works for. Choosing one starts the app on it; its
 * sign-in follows (`AppLoginPage`).
 */
export function AppEntryPage({ onBack }: { onBack?: () => void }) {
  const { t } = useTranslation()
  const [shops, setShops] = useState<AppShop[]>(rememberedShops)
  const [step, setStep] = useState<Step>(shops.length > 0 ? { at: "shops" } : { at: "email" })
  const [email, setEmail] = useState("")
  const [code, setCode] = useState("")

  const send = useMutation({ mutationFn: (address: string) => requestEntryCode(address) })
  const verify = useMutation({
    mutationFn: (input: { email: string; code: string }) => entryShops(input.email, input.code),
    onSuccess: (list) => {
      setShops(rememberShops(list))
      setStep({ at: "shops" })
      setCode("")
    },
  })

  const failureText = (error: unknown): string | null => {
    if (!error) {
      return null
    }
    const failure = error as Partial<EntryFailure>
    if (failure.code === ENTRY_CODE_INVALID) {
      return t("appEntry.codeInvalid")
    }
    if (failure.code === "app.entry_unconfigured") {
      return t("appEntry.unconfigured")
    }
    return failure.status === 429 ? t("appEntry.rateLimited") : t("errors.generic")
  }

  if (step.at === "shops") {
    return (
      <AuthShell>
        <AuthHeading title={t("appEntry.shopsTitle")} subtitle={t("appEntry.shopsSubtitle")} />
        {shops.length === 0 ? (
          <p className="mt-6 text-sm text-muted-foreground">{t("appEntry.noShops")}</p>
        ) : (
          <ul className="mt-6 flex flex-col gap-2">
            {shops.map((shop) => (
              <li key={shop.code}>
                <Button
                  variant="outline"
                  className="h-auto w-full justify-start gap-3 py-3 text-left"
                  onClick={() => {
                    switchShop(shop.code)
                  }}
                >
                  <Store aria-hidden />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{shop.name}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {new URL(shop.panel_url).host}
                    </span>
                  </span>
                  <ChevronRight aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-6 flex flex-col gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              setStep({ at: "email" })
            }}
          >
            {t("appEntry.addShop")}
          </Button>
          {onBack ? (
            <Button variant="ghost" onClick={onBack}>
              {t("appEntry.back")}
            </Button>
          ) : null}
        </div>
      </AuthShell>
    )
  }

  if (step.at === "code") {
    const ready = /^\d{6}$/.test(code)
    const failure = failureText(verify.error)
    return (
      <AuthShell>
        <AuthHeading
          title={t("appEntry.codeTitle")}
          subtitle={t("appEntry.codeSubtitle", { email: step.email })}
        />
        <form
          className="mt-6 flex flex-col gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            if (ready) {
              verify.mutate({ email: step.email, code })
            }
          }}
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor="entry-code">{t("appEntry.code")}</Label>
            <Input
              // placeholder-exempt: a one-time code has no example
              id="entry-code"
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              aria-describedby="entry-code-hint"
              value={code}
              onChange={(event) => {
                setCode(event.target.value.replace(/\D/g, ""))
              }}
            />
            <p id="entry-code-hint" className="text-xs text-muted-foreground">
              {t("appEntry.codeHint")}
            </p>
          </div>
          {failure ? (
            <p role="alert" className="text-sm text-destructive">
              {failure}
            </p>
          ) : null}
          <Button type="submit" disabled={!ready || verify.isPending}>
            {t("appEntry.verify")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              verify.reset()
              setStep({ at: "email" })
            }}
          >
            {t("appEntry.otherEmail")}
          </Button>
        </form>
      </AuthShell>
    )
  }

  const valid = EMAIL.test(email.trim())
  const failure = failureText(send.error)
  return (
    <AuthShell>
      <AuthHeading title={t("appEntry.title")} subtitle={t("appEntry.subtitle")} />
      <form
        className="mt-6 flex flex-col gap-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          const address = email.trim().toLowerCase()
          if (valid) {
            send.mutate(address, {
              onSuccess: () => {
                setStep({ at: "code", email: address })
              },
            })
          }
        }}
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor="entry-email">{t("appEntry.email")}</Label>
          <Input
            id="entry-email"
            type="email"
            autoComplete="username"
            placeholder={t("common.placeholder.email")}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value)
            }}
          />
        </div>
        {failure ? (
          <p role="alert" className="text-sm text-destructive">
            {failure}
          </p>
        ) : null}
        <Button type="submit" disabled={!valid || send.isPending}>
          {t("appEntry.sendCode")}
        </Button>
        {shops.length > 0 ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setStep({ at: "shops" })
            }}
          >
            {t("appEntry.back")}
          </Button>
        ) : null}
      </form>
    </AuthShell>
  )
}
