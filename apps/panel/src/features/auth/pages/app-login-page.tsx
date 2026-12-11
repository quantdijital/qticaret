import { useQueryClient } from "@tanstack/react-query"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { Loader2, Store } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import { appRedeemHandoff } from "@/features/auth/api/app-login"
import type { MfaChallenge } from "@/features/auth/api/me"
import { AuthShell } from "@/features/auth/components/auth-shell"
import { ShopIdentity } from "@/features/auth/components/shop-identity"
import { takeHandoff } from "@/lib/app/handoff"
import type { StashedHandoff } from "@/lib/app/handoff"
import { currentAppShop } from "@/lib/connection"
import { AppEntryPage } from "./app-entry-page"
import { LoginPage } from "./login-page"

type Redeem =
  | { at: "none" }
  | { at: "pending" }
  | { at: "challenge"; challenge: MfaChallenge }
  | { at: "failed" }

// The handoff each start found, by shop: StrictMode's second mount must not send it twice
const redeeming = new Map<string, Promise<MfaChallenge | null>>()

/**
 * The app's `/login` (adr/0094 Ek 2026-12-11, Ek 2026-12-11b): the entry
 * screen until a shop is chosen; on the chosen shop, the entry gate's
 * handoff redeemed once (straight in, or its 2FA code), else that shop's
 * own sign-in with the shop named above it and a way to choose another.
 */
export function AppLoginPage() {
  const { t } = useTranslation()
  const client = useQueryClient()
  const navigate = useNavigate()
  const { redirect } = useSearch({ from: "/login" })
  const shop = currentAppShop()
  const [choosing, setChoosing] = useState(shop === null)
  // Taken once per mount, in the initializer: a second render reads the state, not the store
  const [handoff] = useState<StashedHandoff | null>(() => (shop ? takeHandoff(shop.code) : null))
  const [redeem, setRedeem] = useState<Redeem>(handoff ? { at: "pending" } : { at: "none" })

  useEffect(() => {
    if (!shop || !handoff) {
      return
    }
    let live = true
    let sent = redeeming.get(handoff.handoff)
    if (!sent) {
      sent = appRedeemHandoff(handoff.handoff)
      redeeming.set(handoff.handoff, sent)
    }
    sent.then(
      async (challenge) => {
        if (!live) {
          return
        }
        if (challenge) {
          setRedeem({ at: "challenge", challenge })
          return
        }
        await client.invalidateQueries({ queryKey: ["auth"] })
        void navigate({ to: redirect ?? "/" })
      },
      () => {
        if (live) {
          setRedeem({ at: "failed" })
        }
      }
    )
    return () => {
      live = false
    }
  }, [shop, handoff, client, navigate, redirect])

  if (choosing || !shop) {
    return (
      <AppEntryPage
        {...(shop
          ? {
              onBack: () => {
                setChoosing(false)
              },
            }
          : {})}
      />
    )
  }
  if (redeem.at === "pending") {
    return (
      <AuthShell>
        <p role="status" className="flex items-center justify-center gap-2 py-8 text-sm">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          {t("appEntry.signingIn")}
        </p>
      </AuthShell>
    )
  }
  return (
    <LoginPage
      {...(redeem.at === "challenge" ? { initialChallenge: redeem.challenge } : {})}
      {...(redeem.at === "failed" ? { notice: t("appEntry.handoffExpired") } : {})}
      shopLine={
        <div className="mt-4 flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
          <Store className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <ShopIdentity shop={shop} />
          <Button
            variant="link"
            className="h-auto px-0 text-[13px]"
            onClick={() => {
              setChoosing(true)
            }}
          >
            {t("appEntry.change")}
          </Button>
        </div>
      }
    />
  )
}
