import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@qticaret/admin-ui/ui/dialog"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Label } from "@qticaret/admin-ui/ui/label"
import { Tabs, TabsList, TabsTrigger } from "@qticaret/admin-ui/ui/tabs"
import { useStaff } from "@/features/auth/api/staff"
import { setReauthAsker } from "@/lib/reauth"
import type { ReauthAsk, ReauthMethod } from "@/lib/reauth"

type Way = "code" | "password"

/**
 * The dialog a sensitive change opens (F12.6, adr/0040 §3). With 2FA on,
 * the app's code (or a recovery code) or the password, by tab; a strict
 * change asks the code only, and says why (adr/0040 Ek 2026-12-07).
 * Without 2FA, the password. Mounted once in the shell.
 */
export function ReauthHost() {
  const { t } = useTranslation()
  const staff = useStaff()
  const [ask, setAsk] = useState<ReauthAsk | null>(null)
  const [secret, setSecret] = useState("")
  const [recovery, setRecovery] = useState(false)
  const [way, setWay] = useState<Way>("code")
  const withCode = staff?.mfa.enabled === true
  const strict = ask?.strict === true
  const byCode = withCode && (strict || way === "code")
  const method: ReauthMethod = byCode ? (recovery ? "recovery_code" : "totp") : "password"

  useEffect(() => {
    setReauthAsker((next) => {
      setSecret("")
      // Each ask opens on the app's code, whatever the last one used (review INFO)
      setWay("code")
      setAsk(next)
    })
    return () => {
      setReauthAsker(null)
    }
  }, [])

  const close = (proof: { method: ReauthMethod; secret: string } | null) => {
    ask?.answer(proof)
    setAsk(null)
    // What was typed goes with the dialog
    setSecret("")
  }
  const ready =
    method === "totp"
      ? /^\d{6}$/.test(secret.trim())
      : secret.trim().length >= (method === "password" ? 1 : 6)
  const description = !withCode
    ? "reauth.withPassword"
    : strict
      ? "reauth.codeOnly"
      : byCode
        ? "reauth.withCode"
        : "reauth.withPassword"

  return (
    <Dialog
      open={ask !== null}
      onOpenChange={(open) => {
        if (!open) {
          close(null)
        }
      }}
    >
      <DialogContent size="sm">
        <form
          className="flex flex-col gap-6"
          onSubmit={(event) => {
            event.preventDefault()
            if (ready) {
              // A password is sent as typed; a code without the spaces around it
              close({ method, secret: method === "password" ? secret : secret.trim() })
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("reauth.title")}</DialogTitle>
            <DialogDescription>{t(description)}</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <div className="flex flex-col gap-4">
              {withCode && !strict ? (
                <Tabs
                  value={way}
                  onValueChange={(next) => {
                    setWay(next as Way)
                    setSecret("")
                  }}
                >
                  <TabsList className="w-full">
                    <TabsTrigger value="code" className="flex-1">
                      {t("reauth.byCode")}
                    </TabsTrigger>
                    <TabsTrigger value="password" className="flex-1">
                      {t("reauth.byPassword")}
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
              ) : null}
              <div className="flex flex-col gap-2">
                <Label htmlFor="reauth-secret">
                  {t(
                    method === "totp"
                      ? "login.mfa.code"
                      : method === "recovery_code"
                        ? "login.mfa.recoveryCode"
                        : "login.password"
                  )}
                </Label>
                {method === "password" ? (
                  <Input
                    // placeholder-exempt: a password field shows no example
                    id="reauth-secret"
                    key="password"
                    type="password"
                    autoComplete="current-password"
                    autoFocus
                    value={secret}
                    onChange={(event) => {
                      setSecret(event.target.value)
                    }}
                  />
                ) : (
                  <Input
                    id="reauth-secret"
                    key={method}
                    autoFocus
                    value={secret}
                    placeholder={t(
                      method === "totp" ? "reauth.codePlaceholder" : "reauth.recoveryPlaceholder"
                    )}
                    onChange={(event) => {
                      setSecret(event.target.value)
                    }}
                    {...(method === "totp"
                      ? {
                          inputMode: "numeric" as const,
                          autoComplete: "one-time-code",
                          maxLength: 6,
                        }
                      : { autoComplete: "off" })}
                  />
                )}
                {ask?.failed ? (
                  <p role="alert" className="text-sm text-destructive">
                    {t(method === "password" ? "reauth.failedPassword" : "reauth.failed")}
                  </p>
                ) : null}
                {byCode ? (
                  <Button
                    type="button"
                    variant="link"
                    className="h-auto self-start px-0"
                    onClick={() => {
                      setRecovery(!recovery)
                      setSecret("")
                    }}
                  >
                    {t(recovery ? "login.mfa.useApp" : "login.mfa.useRecovery")}
                  </Button>
                ) : null}
              </div>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="cancel"
              onClick={() => {
                close(null)
              }}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={!ready}>
              {t("reauth.confirm")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
