import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { CardForm } from "@qticaret/admin-ui/patterns/card-form"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Label } from "@qticaret/admin-ui/ui/label"
import { RadioGroup, RadioGroupItem } from "@qticaret/admin-ui/ui/radio-group"
import type { Company } from "@/features/tenants/api"
import { useSaveCompany } from "@/features/tenants/mutations"
import type { CompanyInput } from "@/features/tenants/mutations"
import { companyFieldWrong, compact, isCheckedField } from "@/features/tenants/company-rules"
import { errorText } from "@/lib/errors"
import { COMPANY_PLACEHOLDERS } from "@/features/tenants/placeholders"

type Fields = Omit<CompanyInput, "tckn"> & { tckn: string }

const fieldsOf = (company: Company | null): Fields => ({
  kind: company?.kind ?? "company",
  legal_name: company?.legal_name ?? "",
  tax_office: company?.tax_office ?? "",
  tax_number: company?.tax_number ?? "",
  tckn: "",
  address_line: company?.address_line ?? "",
  district: company?.district ?? "",
  city: company?.city ?? "",
  postal_code: company?.postal_code ?? "",
})

const LABELS: Record<keyof Fields, string> = {
  kind: "company.kind",
  legal_name: "company.legalName",
  tax_office: "company.taxOffice",
  tax_number: "company.taxNumber",
  tckn: "company.tckn",
  address_line: "company.addressLine",
  district: "company.district",
  city: "company.city",
  postal_code: "company.postalCode",
}

/**
 * The shop's company edited in its own card (owner, operator, finance;
 * docs/18 §7 "Bölüm düzenleme", no dialog): the invoice's addressee and
 * its address, saved with the card's own save. Blank fields are kept
 * blank (the page warns, nothing refuses). A sole proprietor's TCKN is
 * written, never read back: left empty, the stored one stays.
 */
export function CompanyForm({
  tenantId,
  company,
  onClose,
}: {
  tenantId: string
  company: Company | null
  onClose: () => void
}) {
  const { t } = useTranslation()
  const save = useSaveCompany(tenantId)
  const [fields, setFields] = useState<Fields>(() => fieldsOf(company))
  const [failure, setFailure] = useState<string | null>(null)
  const initial = fieldsOf(company)
  const dirty = (Object.keys(fields) as (keyof Fields)[]).some(
    (key) => fields[key] !== initial[key]
  )
  const sole = fields.kind === "sole_proprietor"
  // The check digits too (company-rules.ts); the control plane checks again
  const wrong = (key: keyof Fields) => isCheckedField(key) && companyFieldWrong(key, fields[key])
  const invalid = (sole ? ["tckn", "postal_code"] : ["tax_number", "postal_code"]).some((key) =>
    wrong(key as keyof Fields)
  )
  const set = (key: keyof Fields, value: string) => {
    setFields((current) => ({ ...current, [key]: value }))
  }
  const field = (key: Exclude<keyof Fields, "kind">, extra: { placeholder?: string } = {}) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`company-${key}`}>{t(LABELS[key])}</Label>
      <Input
        id={`company-${key}`}
        placeholder={t(COMPANY_PLACEHOLDERS[key])}
        autoComplete="off"
        inputMode={isCheckedField(key) ? "numeric" : undefined}
        aria-invalid={wrong(key)}
        value={fields[key]}
        onChange={(event) => {
          set(key, event.target.value)
        }}
        {...extra}
      />
      {wrong(key) ? (
        <p className="text-[13px] text-destructive">{t(`company.invalid.${key}`)}</p>
      ) : null}
    </div>
  )
  const submit = () => {
    if (invalid) {
      return
    }
    setFailure(null)
    const { tckn, ...rest } = fields
    const input: CompanyInput = {
      ...rest,
      tax_number: sole ? "" : compact(rest.tax_number),
      ...(sole && tckn.trim() !== "" ? { tckn: compact(tckn) } : {}),
    }
    save.mutate(input, {
      onSuccess: () => {
        toast.success(t("company.saved"))
        onClose()
      },
      onError: (error) => {
        setFailure(errorText(t, error))
      },
    })
  }
  return (
    <CardForm
      title={t("company.title")}
      description={t("company.dialogText")}
      dirty={dirty}
      saving={save.isPending}
      onSubmit={submit}
      onReset={() => {
        setFields(fieldsOf(company))
        setFailure(null)
      }}
      action={
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          {t("company.close")}
        </Button>
      }
    >
      <fieldset className="flex flex-col gap-2">
        <legend id="company-kind-label" className="mb-2 text-[13px] font-medium">
          {t("company.kind")}
        </legend>
        <RadioGroup
          aria-labelledby="company-kind-label"
          value={fields.kind}
          onValueChange={(next) => {
            set("kind", next)
          }}
          className="flex flex-wrap gap-6"
        >
          {(["company", "sole_proprietor"] as const).map((kind) => (
            <div key={kind} className="flex items-center gap-2">
              <RadioGroupItem id={`company-kind-${kind}`} value={kind} />
              <Label htmlFor={`company-kind-${kind}`} className="font-normal">
                {t(`company.kinds.${kind}`)}
              </Label>
            </div>
          ))}
        </RadioGroup>
      </fieldset>
      <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
        <section aria-labelledby="company-invoice-edit" className="flex flex-col gap-4">
          <h3 id="company-invoice-edit" className="text-[13px] font-medium">
            {t("company.invoice")}
          </h3>
          {field("legal_name")}
          {field("tax_office")}
          {sole
            ? field("tckn", {
                placeholder: company?.tckn_masked
                  ? t("company.tcknKeep", { masked: company.tckn_masked })
                  : t(COMPANY_PLACEHOLDERS.tckn),
              })
            : field("tax_number")}
        </section>
        <section aria-labelledby="company-address-edit" className="flex flex-col gap-4">
          <h3 id="company-address-edit" className="text-[13px] font-medium">
            {t("company.address")}
          </h3>
          {field("address_line")}
          <div className="grid gap-4 sm:grid-cols-3">
            {field("district")}
            {field("city")}
            {field("postal_code")}
          </div>
        </section>
      </div>
      {failure ? (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      ) : null}
    </CardForm>
  )
}
