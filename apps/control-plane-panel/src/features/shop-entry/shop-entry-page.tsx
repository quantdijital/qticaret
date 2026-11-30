import { useSearch } from "@tanstack/react-router"
import { useState } from "react"
import type { SyntheticEvent } from "react"
import { useTranslation } from "react-i18next"
import { useDocumentTitle } from "@qticaret/admin-ui/hooks/use-document-title"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Label } from "@qticaret/admin-ui/ui/label"
import { initialShopNo, rememberShopNo, resolveEntry } from "./entry"
import type { EntryOutcome } from "./entry"

const S = "shopEntry"

/** Built in once deployed (F16): `https://{shop_no}.panel.<platform>`; unset on a developer's machine. */
const BUILT_TEMPLATE = import.meta.env["VITE_SHOP_PANEL_URL_TEMPLATE"] as string | undefined
const TEMPLATE = BUILT_TEMPLATE === "" ? undefined : BUILT_TEMPLATE

/**
 * `panel.<platform>` (owner decision 2026-11-29): one field, the Mağaza No,
 * then on to the shop's own panel's sign-in page (`entry.ts`). For shop
 * owners, not platform staff: no session, nothing of the control plane.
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
  const { no } = useSearch({ from: "/shop-entry" })
  const [value, setValue] = useState(() => initialShopNo(no))
  const [problem, setProblem] = useState<Exclude<EntryOutcome["kind"], "go"> | null>(null)
  const [pending, setPending] = useState(false)

  const submit = async (event: SyntheticEvent) => {
    event.preventDefault()
    const shopNo = value.trim()
    setPending(true)
    // Whatever happens, the button comes back (only leaving the page keeps it pressed)
    let leaving = false
    try {
      const outcome = await resolveEntry(shopNo, { template: TEMPLATE })
      if (outcome.kind === "go") {
        rememberShopNo(shopNo)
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
            <Label htmlFor="shop-no">{t(`${S}.label`)}</Label>
            <Input
              id="shop-no"
              name="shop_no"
              inputMode="numeric"
              autoComplete="off"
              maxLength={7}
              placeholder={t(`${S}.placeholder`)}
              className="font-mono tabular-nums"
              value={value}
              aria-invalid={problem ? true : undefined}
              aria-describedby="shop-no-hint"
              onChange={(event) => {
                setValue(event.target.value.replace(/\D/g, ""))
                setProblem(null)
              }}
            />
            <p id="shop-no-hint" className="text-xs text-muted-foreground">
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
      </div>
    </main>
  )
}
