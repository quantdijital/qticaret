import { Search } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Field } from "@qticaret/admin-ui/patterns/form-section"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { EmptyState, ErrorState } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import { useCan } from "@/features/auth/api/staff"
import { buyerSearchOf, useFindMarketplaceBuyer } from "@/features/customers/api/marketplace-buyers"
import type { BuyerSearch } from "@/features/customers/api/marketplace-buyers"
import { CustomersNav } from "@/features/customers/components/customers-nav"
import { MarketplaceBuyerResults } from "@/features/customers/components/marketplace-buyer-results"
import { errorText } from "@/lib/errors"

const R = "customers.marketplaceBuyers"

type Draft = Required<BuyerSearch>
const EMPTY: Draft = { phone: "", name: "", order_number: "" }

/**
 * `/customers/marketplace-buyers` (D6): a marketplace buyer's own KVKK
 * request. The buyer has no customer record; staff find their orders by
 * the phone on the order, or the name with an order number, and erase
 * them on request (the invoice stays). Owner and admin.
 */
export function MarketplaceBuyersPage() {
  const { t } = useTranslation()
  const allowed = useCan("travelerRequests")
  const find = useFindMarketplaceBuyer()
  const [draft, setDraft] = useState<Draft>(EMPTY)
  const [asked, setAsked] = useState<BuyerSearch | null>(null)
  const [invalid, setInvalid] = useState(false)
  const field = (name: keyof Draft, hint?: string) => (
    <Field label={t(`${R}.fields.${name}`)} htmlFor={`buyer-${name}`} {...(hint ? { hint } : {})}>
      <Input
        id={`buyer-${name}`}
        placeholder={t(`${R}.placeholders.${name}`)}
        autoComplete="off"
        spellCheck={false}
        value={draft[name]}
        onChange={(event) => {
          setDraft({ ...draft, [name]: event.target.value })
          setInvalid(false)
        }}
      />
    </Field>
  )
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t(`${R}.title`)} description={t(`${R}.description`)} />
      <CustomersNav />
      {!allowed ? (
        <EmptyState text={t(`${R}.notAllowed`)} />
      ) : (
        <>
          <form
            className="flex flex-col gap-4 rounded-lg border bg-card p-5 shadow-card"
            noValidate
            onSubmit={(event) => {
              event.preventDefault()
              const search = buyerSearchOf(draft)
              if (!search) {
                setInvalid(true)
                return
              }
              setAsked(search)
              find.mutate(search)
            }}
          >
            <p className="text-[13px] text-muted-foreground">{t(`${R}.hint`)}</p>
            <div className="grid gap-4 sm:grid-cols-3">
              {field("phone", t(`${R}.fields.phoneHint`))}
              {field("name")}
              {field("order_number")}
            </div>
            {invalid ? (
              <p className="text-xs text-destructive-text" role="alert">
                {t(`${R}.invalid`)}
              </p>
            ) : null}
            <div className="flex justify-end">
              <Button type="submit" disabled={find.isPending}>
                <Search />
                {t(`${R}.search`)}
              </Button>
            </div>
          </form>
          {find.isError ? (
            <ErrorState
              text={errorText(t, find.error)}
              onRetry={() => {
                if (asked) {
                  find.mutate(asked)
                }
              }}
            />
          ) : null}
          {find.isSuccess && asked ? (
            <MarketplaceBuyerResults
              key={JSON.stringify(asked)}
              rows={find.data}
              onErased={() => {
                find.mutate(asked)
              }}
            />
          ) : null}
        </>
      )}
    </div>
  )
}
