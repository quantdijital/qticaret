import { zodResolver } from "@hookform/resolvers/zod"
import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import { useState } from "react"
import type { ReactNode } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { z } from "zod"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Label } from "@qticaret/admin-ui/ui/label"
import { useLogin } from "@/features/auth/api/me"
import type { MfaChallenge } from "@/features/auth/api/me"
import { AuthHeading, AuthShell } from "@/features/auth/components/auth-shell"
import { CodeStep } from "@/features/auth/components/code-step"
import { PasswordInput } from "@/features/auth/components/password-input"
import { useStaffTurnstile } from "@/features/auth/components/staff-turnstile"
import { isTurnstileRefusal } from "@/features/auth/api/gated-post"
import { errorText, isUnauthorized } from "@/lib/errors"
import { lockoutText } from "@/features/auth/sign-in-lockout"
import { isAppBuild } from "@/lib/connection"

const schema = z.object({
  email: z.email({ message: "login.required" }),
  password: z.string().min(1, { message: "login.required" }),
})
type Form = z.infer<typeof schema>

/**
 * `initialChallenge` and `notice` are the app's (adr/0094 Ek 2026-12-11b):
 * the entry gate's handoff already passed the password and the shop asks
 * the 2FA code, or the handoff was no longer good and the password is
 * asked again. The web panel passes neither.
 */
export function LoginPage({
  shopLine,
  initialChallenge,
  notice,
}: { shopLine?: ReactNode; initialChallenge?: MfaChallenge; notice?: string } = {}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { redirect } = useSearch({ from: "/login" })
  // Every sign-in carries Turnstile's token (adr/0044 Ek 2026-11-24)
  const turnstile = useStaffTurnstile("staff_login")
  const login = useLogin(turnstile.gate)
  const [challenge, setChallenge] = useState<MfaChallenge | null>(initialChallenge ?? null)
  const done = () => void navigate({ to: redirect ?? "/" })
  const form = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: { email: "", password: "" },
  })
  const { errors } = form.formState

  const submit = form.handleSubmit((values) => {
    login.mutate(values, {
      onSuccess: (asked) => {
        if (asked) {
          setChallenge(asked)
        } else {
          done()
        }
      },
    })
  })
  const failure = login.error
    ? (lockoutText(t, login.error) ??
      (isUnauthorized(login.error)
        ? t("login.failed")
        : isTurnstileRefusal(login.error)
          ? t("login.turnstile.failed")
          : errorText(t, login.error)))
    : null

  return (
    <AuthShell
      after={
        challenge ? null : (
          <p className="text-center text-[13px] text-muted-foreground">{t("login.noAccount")}</p>
        )
      }
    >
      <AuthHeading
        title={t(challenge ? "login.mfa.title" : "login.title")}
        subtitle={t(challenge ? "login.mfa.subtitle" : "login.subtitle")}
      />
      {challenge ? null : shopLine}
      {challenge ? (
        <CodeStep
          challenge={challenge}
          onPassed={done}
          onBack={() => {
            setChallenge(null)
            login.reset()
          }}
        />
      ) : (
        <form
          className="mt-8 flex flex-col gap-5"
          onSubmit={(event) => {
            void submit(event)
          }}
          // No Turnstile in the app: the backend asks a proof of work instead (adr/0094 Ek 2026-12-11)
          onFocus={isAppBuild() ? undefined : turnstile.warm}
          onPointerDown={isAppBuild() ? undefined : turnstile.warm}
          noValidate
        >
          {notice ? (
            <p role="status" className="text-sm text-muted-foreground">
              {notice}
            </p>
          ) : null}
          <div className="flex flex-col gap-2">
            <Label htmlFor="email">{t("login.email")}</Label>
            <Input
              placeholder={t("common.placeholder.email")}
              id="email"
              type="email"
              autoComplete="username"
              aria-invalid={errors.email ? true : undefined}
              {...form.register("email")}
            />
            {errors.email?.message ? (
              <p className="text-xs text-destructive">{t(errors.email.message)}</p>
            ) : null}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="password">{t("login.password")}</Label>
            <PasswordInput
              id="password"
              autoComplete="current-password"
              aria-invalid={errors.password ? true : undefined}
              {...form.register("password")}
            />
            {errors.password?.message ? (
              <p className="text-xs text-destructive">{t(errors.password.message)}</p>
            ) : null}
            <Button asChild variant="link" className="h-auto self-end px-0 text-[13px]">
              <Link to="/reset-password">{t("login.forgot")}</Link>
            </Button>
          </div>
          {isAppBuild() ? null : turnstile.slot}
          {failure ? (
            <p role="alert" className="text-sm text-destructive">
              {failure}
            </p>
          ) : null}
          <Button type="submit" className="w-full" disabled={login.isPending}>
            {t("login.submit")}
          </Button>
        </form>
      )}
    </AuthShell>
  )
}
