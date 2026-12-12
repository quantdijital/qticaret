import {
  Bell,
  Calculator,
  FileWarning,
  Mail,
  Scale,
  ShieldAlert,
  Unlink,
  Webhook,
} from "lucide-react"
import { useTranslation } from "react-i18next"
import { serviceName } from "@/features/ai/failure-text"
import { isAiService } from "@/features/ai/services"
import { isContactSubject } from "@/features/customers/api/contact-messages"
import {
  CHANNEL_NAMES,
  CHANNEL_PATHS,
  isMarketplaceChannel,
} from "@/features/marketplaces/channels"
import { aiActionAlert } from "@/features/notifications/ai-action-alert"
import { marketplaceIssueAlert } from "@/features/notifications/marketplace-alert"
import { paymentIssueAlert } from "@/features/notifications/payment-issue-alert"
import { returnRefundAlert } from "@/features/notifications/return-alert"
import { stockShortAlert } from "@/features/notifications/stock-short-alert"
import { lowStockAlert } from "@/features/notifications/low-stock-alert"
import { orderAlert } from "@/features/notifications/order-alert"
import { orderChangeAlert } from "@/features/notifications/order-change-alert"
import { paymentLinkAlert } from "@/features/payment-links/components/link-alert"
import { EXTENSIONS } from "@/features/extensions/registry"
import { supportReplyAlert } from "@/features/support-desk/support-alert"
import { aiCreditsAlert } from "@/features/ai/credits-alert"
import { formatDate } from "@qticaret/admin-ui/lib/format"

const text = (value: unknown): string => (typeof value === "string" ? value : "")
const amount = (value: unknown): number => (typeof value === "number" ? value : 0)

// An alert the panel does not word shows the server's text; a record id in it ("order_01…") never
const withoutRecordIds = (value: string) => value.replace(/\b[a-z]+_[0-9A-Z]{20,}\b/g, "—")

/** What an alert says and where it leads, worded here from its data (adr/0020). */
export function useAlertText(data: Record<string, unknown>) {
  const { t } = useTranslation()
  const alert =
    paymentLinkAlert(t, data) ??
    returnRefundAlert(t, data) ??
    stockShortAlert(t, data) ??
    paymentIssueAlert(t, data) ??
    orderAlert(t, data) ??
    orderChangeAlert(t, data) ??
    lowStockAlert(t, data) ??
    supportReplyAlert(t, data) ??
    aiCreditsAlert(t, data) ??
    marketplaceIssueAlert(t, data) ??
    aiActionAlert(t, data)
  if (alert) {
    return alert
  }
  if (data["kind"] === "provider_account") {
    const changes = Array.isArray(data["changes"]) ? data["changes"].map(text) : []
    // Only an owner changes an account (adr/0040): one without a name is "the owner"
    const who =
      text(data["actor"]) || (data["actor_id"] ? t("notifications.providerAccount.owner") : "")
    const provider = text(data["provider"])
    // An AI service's account is one too (adr/0071 §3); its name and page are the AI settings'
    const ai = isAiService(provider)
    // A marketplace's account too: its own name and channel page
    const market = isMarketplaceChannel(provider) ? provider : null
    return {
      title: t("notifications.providerAccount.title", {
        provider: ai
          ? serviceName(t, provider)
          : market
            ? CHANNEL_NAMES[market]
            : t(`settings.payments.methods.${provider}.name`, { defaultValue: provider }),
      }),
      description: [
        changes.map((change) => t(`notifications.providerAccount.changes.${change}`)).join(", "),
        who ? t("notifications.providerAccount.by", { who }) : "",
      ]
        .filter(Boolean)
        .join(" · "),
      Icon: ShieldAlert,
      tone: "bg-info-soft text-info-text",
      // Straight to the provider's Kurulum; one the panel does not know opens the list
      link: ai
        ? {
            to: "/extensions/$id" as const,
            search: { part: "setup" },
            params: { id: "ai_own_keys" },
          }
        : market
          ? { to: CHANNEL_PATHS[market], search: {}, params: {} }
          : EXTENSIONS.some((entry) => entry.id === provider)
            ? {
                to: "/extensions/$id" as const,
                search: { part: "setup" },
                params: { id: provider },
              }
            : { to: "/extensions" as const, search: {}, params: {} },
    }
  }
  if (data["kind"] === "webhook_disabled") {
    return {
      title: t("notifications.webhookDisabled.title", { host: text(data["host"]) }),
      description: t("notifications.webhookDisabled.description"),
      Icon: Webhook,
      tone: "bg-destructive-soft text-destructive-text",
      link: { to: "/settings/api" as const, search: {}, params: {} },
    }
  }
  if (data["kind"] === "einvoice_return_needed") {
    return {
      title: t("notifications.einvoiceReturnNeeded.title", { order: text(data["display_id"]) }),
      description: t("notifications.einvoiceReturnNeeded.description"),
      Icon: FileWarning,
      tone: "bg-destructive-soft text-destructive-text",
      link: { to: "/orders/$id" as const, search: {}, params: { id: text(data["order_id"]) } },
    }
  }
  if (data["kind"] === "einvoice_return_document") {
    const document = data["document"] === "return_invoice" ? "returnInvoice" : "expenseVoucher"
    return {
      title: t(`notifications.einvoiceReturnDocument.${document}.title`, {
        order: text(data["display_id"]),
      }),
      description: t(`notifications.einvoiceReturnDocument.${document}.description`),
      Icon: FileWarning,
      tone: "bg-warning-soft text-warning-text",
      link: { to: "/orders/$id" as const, search: {}, params: { id: text(data["order_id"]) } },
    }
  }
  if (data["kind"] === "fraud_review") {
    return {
      title: t("notifications.fraudReview.title", {
        number: text(data["number"]),
        score: text(data["score"]),
      }),
      description: t("notifications.fraudReview.description"),
      Icon: ShieldAlert,
      tone: "bg-warning-soft text-warning-text",
      link: { to: "/orders/review" as const, search: {}, params: {} },
    }
  }
  if (data["kind"] === "migration_not_found") {
    return {
      title: t("notifications.migrationNotFound.title", { count: amount(data["count"]) }),
      description: t("notifications.migrationNotFound.description"),
      Icon: Unlink,
      tone: "bg-warning-soft text-warning-text",
      link: { to: "/settings/migration" as const, search: {}, params: {} },
    }
  }
  if (data["kind"] === "contact_message") {
    // The server's own wording carries the sender's name in Turkish; the panel words it from the subject
    const subject = isContactSubject(data["subject"]) ? data["subject"] : "other"
    // A KVKK request carries the law's last day for the answer (adr/0047)
    const due = text(data["due_at"])
    const dueDay = due && !Number.isNaN(Date.parse(due)) ? formatDate(due) : null
    // A booking request names its product, dates and people (adr/0076 Ek 2026-11-23): no
    // person's data, worded by the server from its own records
    const request = subject === "booking" ? text(data["description"]) : ""
    if (request) {
      return {
        title: text(data["title"]) || t("customers.contactMessages.subjects.booking"),
        description: request,
        Icon: Mail,
        tone: "bg-info-soft text-info-text",
        link: {
          to: "/customers/contact-messages" as const,
          search: { subject: "booking" as const },
          params: {},
        },
      }
    }
    return {
      title: t("notifications.contactMessage.title", {
        subject: t(`customers.contactMessages.subjects.${subject}`),
      }),
      description: [
        t("notifications.contactMessage.description"),
        dueDay ? t("notifications.contactMessage.due", { date: dueDay }) : "",
      ]
        .filter(Boolean)
        .join(" "),
      Icon: Mail,
      tone: "bg-info-soft text-info-text",
      // A demo or quote request opens the list on its own subject (lead forms, 2026-12-01)
      link: {
        to: "/customers/contact-messages" as const,
        search: subject === "demo" || subject === "quote" ? { subject } : {},
        params: {},
      },
    }
  }
  if (data["kind"] === "einvoice_stopped") {
    const order = text(data["order_id"])
    return {
      title: t("notifications.einvoiceStopped.title", { order: text(data["display_id"]) }),
      description: t("notifications.einvoiceStopped.description"),
      Icon: FileWarning,
      tone: "bg-destructive-soft text-destructive-text",
      link: { to: "/orders/$id" as const, search: {}, params: { id: order } },
    }
  }
  if (data["kind"] === "accounting_sync") {
    return {
      title: t("notifications.accountingSync.title"),
      description: t("notifications.accountingSync.description"),
      Icon: Calculator,
      tone: "bg-destructive-soft text-destructive-text",
      link: {
        to: "/extensions/$id" as const,
        search: { part: "setup" },
        params: { id: "accounting_package" },
      },
    }
  }
  if (data["kind"] === "statement_check") {
    const provider = text(data["provider"])
    const day = text(data["day"])
    return {
      title: t("notifications.statementCheck.title", {
        provider: t(`settings.payments.methods.${provider}.name`, { defaultValue: provider }),
        day: day.split("-").reverse().join("."),
      }),
      description: t("notifications.statementCheck.description", {
        count: amount(data["issues"]),
      }),
      Icon: Scale,
      tone: "bg-warning-soft text-warning-text",
      // The day itself on the finance report, where its differences are listed
      link: { to: "/reports/finance" as const, search: { from: day, to: day }, params: {} },
    }
  }
  return {
    title: withoutRecordIds(text(data["title"])),
    description: withoutRecordIds(text(data["description"])),
    Icon: Bell,
    tone: "bg-muted text-muted-foreground",
    link: null,
  }
}
