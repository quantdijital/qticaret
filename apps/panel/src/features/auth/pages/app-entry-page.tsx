import { useMutation } from "@tanstack/react-query"
import { ChevronRight, Store } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Label } from "@qticaret/admin-ui/ui/label"
import { ENTRY_SIGN_IN_FAILED, appEntrySignIn } from "@/features/auth/api/app-entry"
import type { EntryFailure, SignedInShop } from "@/features/auth/api/app-entry"
import { AuthHeading, AuthShell } from "@/features/auth/components/auth-shell"
import { PasswordInput } from "@/features/auth/components/password-input"
import { ShopIdentity } from "@/features/auth/components/shop-identity"
import { stashHandoff } from "@/lib/app/handoff"
import { rememberShops } from "@/lib/app/shops"
import { switchShop } from "@/lib/app/switch"

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Starts the app on the shop, its handoff waiting for the fresh start (`AppLoginPage`). */
function enter(shop: SignedInShop): void {
  stashHandoff(shop.code, shop.handoff, shop.mfa_required)
  switchShop(shop.code)
}

/**
 * The app's one sign-in screen (adr/0094 Ek 2026-12-11b): e-mail and
 * password, once, at the control plane's entry gate. One shop opened: the
 * app enters it without asking; several: the person picks one. The shop
 * then redeems the handoff (and asks its 2FA code when it is on).
 */
export function AppEntryPage({ onBack }: { onBack?: () => void }) {
  const { t } = useTranslation()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [choices, setChoices] = useState<SignedInShop[] | null>(null)

  const signIn = useMutation({
    mutationFn: (input: { email: string; password: string }) =>
      appEntrySignIn(input.email, input.password),
    onSuccess: (shops) => {
      setPassword("")
      rememberShops(shops)
      const [only] = shops
      if (shops.length === 1 && only) {
        enter(only)
      } else {
        setChoices(shops)
      }
    },
  })

  const failureText = (error: unknown): string | null => {
    if (!error) {
      return null
    }
    const failure = error as Partial<EntryFailure>
    if (failure.code === ENTRY_SIGN_IN_FAILED || failure.status === 401) {
      return t("appEntry.signInFailed")
    }
    if (failure.code === "app.entry_unconfigured") {
      return t("appEntry.unconfigured")
    }
    return failure.status === 429 ? t("appEntry.rateLimited") : t("errors.generic")
  }

  if (choices) {
    return (
      <AuthShell>
        <AuthHeading title={t("appEntry.shopsTitle")} subtitle={t("appEntry.shopsSubtitle")} />
        {choices.length === 0 ? (
          <p className="mt-6 text-sm text-muted-foreground">{t("appEntry.noShops")}</p>
        ) : (
          <ul className="mt-6 flex flex-col gap-2">
            {choices.map((shop) => (
              <li key={shop.code}>
                <Button
                  variant="outline"
                  className="h-auto w-full justify-start gap-3 py-3 text-left"
                  onClick={() => {
                    enter(shop)
                  }}
                >
                  <Store aria-hidden />
                  <ShopIdentity shop={shop} />
                  <ChevronRight aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <Button
          variant="ghost"
          className="mt-6 w-full"
          onClick={() => {
            signIn.reset()
            setChoices(null)
          }}
        >
          {t("appEntry.back")}
        </Button>
      </AuthShell>
    )
  }

  const ready = EMAIL.test(email.trim()) && password !== ""
  const failure = failureText(signIn.error)
  return (
    <AuthShell>
      <AuthHeading title={t("appEntry.title")} subtitle={t("appEntry.subtitle")} />
      <form
        className="mt-6 flex flex-col gap-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          if (ready && !signIn.isPending) {
            signIn.mutate({ email: email.trim().toLowerCase(), password })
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
        <div className="flex flex-col gap-2">
          <Label htmlFor="entry-password">{t("appEntry.password")}</Label>
          <PasswordInput
            id="entry-password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value)
            }}
          />
        </div>
        {failure ? (
          <p role="alert" className="text-sm text-destructive">
            {failure}
          </p>
        ) : null}
        <Button type="submit" disabled={!ready || signIn.isPending}>
          {t("appEntry.submit")}
        </Button>
        {onBack ? (
          <Button type="button" variant="ghost" onClick={onBack}>
            {t("appEntry.back")}
          </Button>
        ) : null}
      </form>
    </AuthShell>
  )
}
