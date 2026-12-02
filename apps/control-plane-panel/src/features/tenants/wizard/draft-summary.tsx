import { CircleCheck, CircleDashed } from "lucide-react"
import { useTranslation } from "react-i18next"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import type { Plan } from "@/features/packages/api"
import { priceText } from "@/features/packages/format"
import { slugOf } from "./draft"
import type { ShopDraft } from "./draft"

/**
 * The new shop in short, beside every step (docs/06: short facts in the
 * right column), as a checklist (stage one of the redesign): each item
 * ticked once it is filled in, with its value, and how many of them are
 * ready above; a missing one says so in words, not only by its mark.
 */
export function DraftSummary({
  draft,
  plan,
  platformDomain,
}: {
  draft: ShopDraft
  plan: Plan | null
  platformDomain: string | null
}) {
  const { t } = useTranslation()
  const slug = slugOf(draft)
  const rows: [string, string][] = [
    [t("tenants.create.name"), draft.name.trim()],
    [t("company.legalName"), draft.company.legal_name.trim()],
    [t("wizard.summary.invite"), draft.owner.email.trim()],
    [t("wizard.review.package"), plan ? `${plan.name} · ${priceText(t, plan)}` : ""],
    [t("wizard.address.result"), slug && platformDomain ? `${slug}.${platformDomain}` : slug],
  ]
  const ready = rows.filter(([, value]) => value !== "").length
  return (
    <SectionCard
      title={t("wizard.summary.title")}
      description={t("wizard.summary.text")}
      action={
        <span className="tabular text-[13px] text-muted-foreground">
          {t("wizard.summary.ready", { done: ready, total: rows.length })}
        </span>
      }
    >
      <div className="flex flex-col gap-4">
        <div
          role="progressbar"
          aria-label={t("wizard.summary.title")}
          aria-valuemin={0}
          aria-valuemax={rows.length}
          aria-valuenow={ready}
          className="h-1.5 overflow-hidden rounded-full bg-muted"
        >
          <div
            className="h-full rounded-full bg-primary transition-[width]"
            style={{ width: `${String((ready / rows.length) * 100)}%` }}
          />
        </div>
        <ul className="flex flex-col gap-3 text-sm">
          {rows.map(([label, value]) => (
            <li key={label} className="flex items-start gap-2.5">
              {value === "" ? (
                <CircleDashed
                  aria-hidden="true"
                  className="h-lh w-4 shrink-0 text-muted-foreground"
                />
              ) : (
                <CircleCheck aria-hidden="true" className="h-lh w-4 shrink-0 text-success" />
              )}
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="text-[13px] text-muted-foreground">{label}</span>
                <span
                  className={
                    value === "" ? "text-muted-foreground" : "min-w-0 font-medium break-words"
                  }
                >
                  {value === "" ? t("wizard.summary.missing") : value}
                </span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </SectionCard>
  )
}
