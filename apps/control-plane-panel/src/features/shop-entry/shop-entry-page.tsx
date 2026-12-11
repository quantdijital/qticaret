import { useSearch } from "@tanstack/react-router"
import { useState } from "react"
import type { SyntheticEvent } from "react"
import { useTranslation } from "react-i18next"
import { useDocumentTitle } from "@qticaret/admin-ui/hooks/use-document-title"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Label } from "@qticaret/admin-ui/ui/label"
import { initialCode, normalizeCode, rememberCode, resolveEntry, templateSuffix } from "./entry"
import type { EntryOutcome } from "./entry"

const S = "shopEntry"

/** Built in once deployed (F16): `https://{code}.<platform>`; unset on a developer's machine. */
const BUILT_TEMPLATE = import.meta.env["VITE_SHOP_PANEL_URL_TEMPLATE"] as string | undefined
const TEMPLATE = BUILT_TEMPLATE === "" ? undefined : BUILT_TEMPLATE
/** `.<platform>`, beside the field: the address the owner is about to open. */
const SUFFIX = templateSuffix(TEMPLATE)

/**
 * `panel.<platform>` (adr/0091 addendum 2026-12-02 §1): for an owner who
 * forgot their panel's address. One field, the shop code, then on to the
 * shop's own panel's sign-in page (`entry.ts`). For shop owners, not
 * platform staff: no session, nothing of the control plane.
 */
export function ShopEntryPage({
  go = (url: string) => {
    window.location.assign(url)
  },
}: {
  /** Where the browser is sent (a test's spy). */
  go?: (url: string) => void
}) {
  const { t } = useTranslation()
  useDocumentTitle(t(`${S}.title`))
  const { code } = useSearch({ from: "/shop-entry" })
  const [value, setValue] = useState(() => initialCode(code))
  const [problem, setProblem] = useState<Exclude<EntryOutcome["kind"], "go"> | null>(null)
  const [pending, setPending] = useState(false)

  const submit = async (event: SyntheticEvent) => {
    event.preventDefault()
    const typed = normalizeCode(value)
    setPending(true)
    // Whatever happens, the button comes back (only leaving the page keeps it pressed)
    let leaving = false
    try {
      const outcome = await resolveEntry(typed, { template: TEMPLATE, local: import.meta.env.DEV })
      if (outcome.kind === "go") {
        rememberCode(typed)
        go(outcome.url)
        leaving = true
        return
      }
      setProblem(outcome.kind)
    } catch {
      setProblem("failed")
    } finally {
      if (!leaving) {
        setPending(false)
      }
    }
  }

  return (
    <main className="flex min-h-svh items-start justify-center bg-background px-4 pt-16 sm:items-center sm:pt-0">
      <div className="flex w-full max-w-sm flex-col gap-6 sm:rounded-xl sm:bg-card sm:p-8">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[22px] leading-tight font-semibold tracking-tight">
            {t(`${S}.title`)}
          </h1>
          <p className="text-sm text-muted-foreground">{t(`${S}.subtitle`)}</p>
        </div>
        <form className="flex flex-col gap-5" onSubmit={(event) => void submit(event)} noValidate>
          <div className="flex flex-col gap-2">
            <Label htmlFor="shop-code">{t(`${S}.label`)}</Label>
            <div className="flex min-w-0 items-center gap-2">
              <Input
                id="shop-code"
                name="shop_code"
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                maxLength={30}
                placeholder={t(`${S}.placeholder`)}
                value={value}
                aria-invalid={problem ? true : undefined}
                aria-describedby="shop-code-hint"
                onChange={(event) => {
                  // Letters, digits and hyphens are all a code has: spaces and capitals never count
                  setValue(event.target.value.toLowerCase().replace(/\s/g, ""))
                  setProblem(null)
                }}
              />
              {SUFFIX ? (
                <span className="shrink-0 text-sm text-muted-foreground">{SUFFIX}</span>
              ) : null}
            </div>
            <p id="shop-code-hint" className="text-xs text-muted-foreground">
              {t(`${S}.hint`)}
            </p>
          </div>
          {problem ? (
            <p role="alert" className="text-sm text-destructive">
              {t(`${S}.${problem}`)}
            </p>
          ) : null}
          <Button type="submit" className="w-full" disabled={pending}>
            {t(`${S}.submit`)}
          </Button>
        </form>
        <p className="text-center text-xs">
          <a className="text-muted-foreground underline underline-offset-2" href="/gizlilik">
            {t(`${S}.privacy_link`)}
          </a>
        </p>
      </div>
    </main>
  )
}
