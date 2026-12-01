import { useTranslation } from "react-i18next"
import { isLeadSubject } from "@/features/customers/api/contact-messages"
import type { ContactMessage, LeadDetails } from "@/features/customers/api/contact-messages"
import { Fact } from "./contact-booking-facts"

const M = "customers.contactMessages"

// A website is shown as a link only when it is an http(s) address (the server keeps no other)
const safeHref = (website: string): string | null =>
  /^https?:\/\//i.test(website) ? website : null

/**
 * A demo or quote request's own facts in the message dialog (lead forms,
 * 2026-12-01): the company and its website, its orders a month, the
 * platform it sells on, a quote's service. Nothing for any other message.
 */
export function ContactLeadFacts({ message }: { message: ContactMessage }) {
  const { t } = useTranslation()
  if (!isLeadSubject(message.subject)) {
    return null
  }
  const details = (message.details ?? null) as LeadDetails | null
  const href = message.website ? safeHref(message.website) : null
  return (
    <>
      <Fact label={t(`${M}.detail.company`)}>{message.company ?? "—"}</Fact>
      <Fact label={t(`${M}.detail.website`)}>
        {message.website && href ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary-text hover:underline"
          >
            {message.website}
          </a>
        ) : (
          "—"
        )}
      </Fact>
      <Fact label={t(`${M}.detail.monthlyOrders`)}>
        {details?.monthly_orders ? t(`${M}.orders.${details.monthly_orders}`) : "—"}
      </Fact>
      <Fact label={t(`${M}.detail.platform`)}>
        {details?.current_platform ? t(`${M}.platforms.${details.current_platform}`) : "—"}
      </Fact>
      {message.subject === "quote" ? (
        <Fact label={t(`${M}.detail.service`)}>{details?.service ?? "—"}</Fact>
      ) : null}
    </>
  )
}
