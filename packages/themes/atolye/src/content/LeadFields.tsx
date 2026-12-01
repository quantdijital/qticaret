import type { LeadFormView, Translate } from "@qticaret/ui"
import { CheckField, SelectField, TextField } from "../checkout/fields"

type Purpose = LeadFormView["purpose"]

/** A lead form's words (2026-12-01): its title, button and thanks by purpose. */
export interface LeadWords {
  title: Record<Purpose, string>
  submit: Record<Purpose, string>
  sent: Record<Purpose, string>
  company: string
  website: string
  monthlyOrders: string
  platform: string
  service: string
  body: string
  choose: string
  privacy: string
  consent: string
  examples: { company: string; website: string; service: string; body: string }
}

export const leadWords = (t: Translate): LeadWords => ({
  title: { demo: t("contact.lead.title.demo"), quote: t("contact.lead.title.quote") },
  submit: { demo: t("contact.lead.submit.demo"), quote: t("contact.lead.submit.quote") },
  sent: { demo: t("contact.lead.sent.demo"), quote: t("contact.lead.sent.quote") },
  company: t("contact.lead.company"),
  website: t("contact.lead.website"),
  monthlyOrders: t("contact.lead.monthly_orders"),
  platform: t("contact.lead.platform"),
  service: t("contact.lead.service"),
  body: t("contact.lead.body"),
  choose: t("contact.lead.choose"),
  privacy: t("contact.lead.privacy"),
  consent: t("contact.lead.consent"),
  examples: {
    company: t("contact.lead.company_example"),
    website: t("contact.lead.website_example"),
    service: t("contact.lead.service_example"),
    body: t("contact.lead.body_example"),
  },
})

/**
 * A lead form's own fields, in the contact form's grid: the company and
 * its website side by side, its orders a month and platform (native
 * selects), a quote's service (the shop's list, or typed). The subject is
 * the purpose, sent hidden.
 */
export function LeadFields({
  lead,
  words,
  optional,
  suffix,
}: {
  lead: LeadFormView
  words: LeadWords
  optional: (label: string) => string
  suffix: string
}) {
  const ex = words.examples
  return (
    <>
      <input type="hidden" name="subject" value={lead.purpose} />
      <TextField
        id={`iletisim-sirket${suffix}`}
        name="company"
        label={words.company}
        placeholder={ex.company}
        required
        minLength={2}
        maxLength={120}
        autoComplete="organization"
      />
      <TextField
        id={`iletisim-site${suffix}`}
        name="website"
        label={optional(words.website)}
        placeholder={ex.website}
        maxLength={200}
        autoComplete="url"
        inputMode="url"
      />
      <SelectField
        id={`iletisim-siparis-hacmi${suffix}`}
        name="monthly_orders"
        label={words.monthlyOrders}
        required
        defaultValue=""
      >
        <option value="" disabled>
          {words.choose}
        </option>
        {lead.monthlyOrders.map((band) => (
          <option key={band.value} value={band.value}>
            {band.label}
          </option>
        ))}
      </SelectField>
      <SelectField
        id={`iletisim-altyapi${suffix}`}
        name="current_platform"
        label={optional(words.platform)}
        defaultValue=""
      >
        <option value="">{words.choose}</option>
        {lead.platforms.map((platform) => (
          <option key={platform.value} value={platform.value}>
            {platform.label}
          </option>
        ))}
      </SelectField>
      {lead.purpose === "quote" &&
        (lead.services.length > 0 ? (
          <SelectField
            id={`iletisim-hizmet${suffix}`}
            name="service"
            label={words.service}
            required
            defaultValue=""
            className="sm:col-span-2"
          >
            <option value="" disabled>
              {words.choose}
            </option>
            {lead.services.map((service) => (
              <option key={service} value={service}>
                {service}
              </option>
            ))}
          </SelectField>
        ) : (
          <TextField
            id={`iletisim-hizmet${suffix}`}
            name="service"
            label={optional(words.service)}
            placeholder={ex.service}
            maxLength={120}
            className="sm:col-span-2"
          />
        ))}
    </>
  )
}

/** The privacy box a lead ticks, the notice linked beside it when the shop published one. */
export function LeadConsent({
  words,
  privacyLink,
  privacyPath,
}: {
  words: LeadWords
  privacyLink: string
  privacyPath: string | null
}) {
  return (
    <div className="flex flex-col gap-1 sm:col-span-2">
      <p className="text-sm text-text-2">{words.privacy}</p>
      <CheckField name="consent" required>
        {words.consent}{" "}
        {privacyPath && (
          <a
            href={privacyPath}
            target="_blank"
            rel="noopener"
            className="font-semibold underline underline-offset-4"
          >
            {privacyLink}
          </a>
        )}
      </CheckField>
    </div>
  )
}
