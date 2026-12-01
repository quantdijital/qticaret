import { useState } from "react"
import { useTranslation } from "react-i18next"
import { CONTACT_PURPOSES, contactPurposeOf } from "@qticaret/types"
import type { ContactPurpose } from "@qticaret/types"
import { Field } from "@qticaret/admin-ui/patterns/form-section"
import { Textarea } from "@qticaret/admin-ui/ui/textarea"
import type { ContactSection } from "@/features/storefront/api/layout"
import { ChoiceSelect } from "../theme-fields"
import { servicesOf, withoutLead } from "./contact-lead"
import { FIELD_IDS } from "./field-registry"
import type { SectionFormProps } from "./form-props"

const P = "storefront.editor.pageText"

/**
 * What the contact form asks for (lead forms, 2026-12-01): a message as
 * always, a demo or a quote; a quote's services one a line. `contact`
 * writes no purpose, so the section stays as it was saved before.
 */
export function ContactLeadFields({
  section,
  onChange,
}: Pick<SectionFormProps<ContactSection>, "section" | "onChange">) {
  const { t } = useTranslation()
  const purpose = contactPurposeOf(section.purpose)
  // The text as typed (a line being written stays), the list sent without blanks
  const [typed, setTyped] = useState((section.services ?? []).join("\n"))
  const choose = (next: ContactPurpose) => {
    const rest = withoutLead(section)
    onChange(
      next === "contact"
        ? rest
        : {
            ...rest,
            purpose: next,
            ...(next === "quote" && section.services?.length ? { services: section.services } : {}),
          },
      "purpose"
    )
  }
  const servicesId = FIELD_IDS.content(section.id, "services")
  return (
    <>
      <ChoiceSelect
        id={FIELD_IDS.content(section.id, "purpose")}
        label={t(`${P}.purpose`)}
        term={t(`${P}.purposeTerm`)}
        hint={t(`${P}.purposeHint`)}
        value={purpose}
        options={CONTACT_PURPOSES}
        render={(option) => t(`${P}.purposes.${option}`)}
        onChange={choose}
      />
      {purpose === "quote" ? (
        <Field label={t(`${P}.services`)} htmlFor={servicesId} hint={t(`${P}.servicesHint`)}>
          <Textarea
            id={servicesId}
            rows={4}
            value={typed}
            placeholder={t(`${P}.servicesPlaceholder`)}
            onChange={(event) => {
              setTyped(event.target.value)
              const services = servicesOf(event.target.value)
              const rest: ContactSection = { ...section }
              delete rest.services
              onChange(services.length ? { ...rest, services } : rest, "services")
            }}
          />
        </Field>
      ) : null}
    </>
  )
}
