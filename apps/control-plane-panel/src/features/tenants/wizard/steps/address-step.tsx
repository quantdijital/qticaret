import { CircleCheck, LoaderCircle, TriangleAlert } from "lucide-react"
import { useTranslation } from "react-i18next"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { slugOf, stepProblems, storefrontHostOf } from "../draft"
import type { AddressChecks } from "../draft"
import { TextField } from "../field"
import type { StepProps } from "../field"

const CHECKING = "wizard.address.checking"

/** A field's state as it is typed: checking, free, or its problem (a text key). */
function Status({ problem, free, id }: { problem: string | undefined; free: string; id: string }) {
  const { t } = useTranslation()
  if (problem === CHECKING) {
    return (
      <span id={id} className="flex items-center gap-1.5 text-muted-foreground">
        <LoaderCircle
          aria-hidden="true"
          className="size-3.5 animate-spin motion-reduce:animate-none"
        />
        {t(CHECKING)}
      </span>
    )
  }
  if (problem) {
    return null
  }
  return (
    <span id={id} className="flex items-center gap-1.5 text-success-text">
      <CircleCheck aria-hidden="true" className="size-3.5" />
      {free}
    </span>
  )
}

/** A free code that reads like an existing one (adr/0091 addendum §4.2): said, never refused. */
function Lookalike({ code }: { code: string }) {
  const { t } = useTranslation()
  return (
    <span id="wizard-slug-lookalike" className="flex items-center gap-1.5 text-warning-text">
      <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
      {t("wizard.address.lookalike", { code })}
    </span>
  )
}

/**
 * Step 4, the shop's address: its code (slug), suggested from the name
 * until typed and fixed once made (its database and panel host are named
 * after it), checked as it is typed (format, reserved, taken, a look-alike
 * of an existing code as a warning); the panel address it makes under the
 * platform's domain and its fallback storefront address as the control
 * plane answers it (adr/0091 addendum 2026-12-02 §1); optionally the
 * shop's own domain, recorded as waiting for its DNS check.
 */
export function AddressStep({
  draft,
  change,
  problems,
  checks,
  platformDomain,
}: StepProps & { checks: AddressChecks; platformDomain: string | null }) {
  const { t } = useTranslation()
  const slug = slugOf(draft)
  // Live: what is wrong is said while typing; a blank slug only once Next was tried
  const live = stepProblems("address", draft, checks)
  const slugProblem = slug === "" ? problems["slug"] : live["slug"]
  const domainTyped = draft.custom_domain.trim() !== ""
  const shown = (problem: string | undefined) => (problem === CHECKING ? undefined : problem)
  const lookalike =
    !slugProblem && checks.slug?.value === slug ? (checks.slug.lookalike ?? null) : null
  const storefront = slug ? storefrontHostOf(draft, checks) : null
  return (
    <>
      <SectionCard title={t("wizard.address.title")} description={t("wizard.address.text")}>
        <div className="flex flex-col gap-4">
          <TextField
            id="wizard-slug"
            placeholder={t("common.placeholder.slug")}
            label={t("tenants.create.slug")}
            value={slug}
            maxLength={30}
            onChange={(value) => {
              change((current) => ({ ...current, typed_slug: value.toLowerCase() }))
            }}
            problem={shown(slugProblem)}
            help={t("tenants.create.slugHelp")}
            suffix={
              platformDomain ? (
                <span className="shrink-0 text-sm text-muted-foreground">.{platformDomain}</span>
              ) : null
            }
          />
          <div className="flex flex-col gap-1 rounded-md bg-muted/60 px-3 py-2.5 text-[13px] leading-5">
            <span className="text-muted-foreground">{t("wizard.address.result")}</span>
            <span className="font-medium break-all" data-testid="wizard-panel-address">
              {slug && platformDomain ? `${slug}.${platformDomain}` : "—"}
            </span>
            <span className="mt-1 text-muted-foreground">{t("wizard.address.storefront")}</span>
            <span className="font-medium break-all" data-testid="wizard-storefront-address">
              {storefront ?? "—"}
            </span>
            <span className="text-muted-foreground">{t("wizard.address.storefrontHelp")}</span>
            {slug !== "" ? (
              <Status
                problem={slugProblem}
                free={t("wizard.address.free")}
                id="wizard-slug-status"
              />
            ) : null}
            {lookalike ? <Lookalike code={lookalike} /> : null}
          </div>
        </div>
      </SectionCard>
      <SectionCard
        title={t("wizard.address.customTitle")}
        description={t("wizard.address.customText")}
      >
        <div className="flex flex-col gap-2">
          <TextField
            id="wizard-domain"
            placeholder={t("common.placeholder.domain")}
            label={t("wizard.address.custom")}
            value={draft.custom_domain}
            maxLength={253}
            onChange={(value) => {
              change((current) => ({ ...current, custom_domain: value }))
            }}
            problem={shown(live["custom_domain"])}
            help={t("wizard.address.customHelp")}
          />
          {domainTyped ? (
            <div className="text-[13px] leading-5">
              <Status
                problem={live["custom_domain"]}
                free={t("wizard.address.domainFree")}
                id="wizard-domain-status"
              />
            </div>
          ) : null}
        </div>
      </SectionCard>
    </>
  )
}
