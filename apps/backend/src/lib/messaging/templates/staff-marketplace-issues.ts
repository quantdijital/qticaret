import { messageText } from "../texts"
import { renderEmail } from "./layout"
import type { MessageTemplate } from "./types"

/**
 * The marketplace trouble e-mail (docs/entegrasyonlar/pazaryeri-
 * standardi.md §3, §7 decision 4): one per channel, kind and hour at once
 * (the default), or one summary a day; the shop chooses, or turns it off.
 */
export interface StaffMarketplaceIssuesVars {
  digest: boolean
  /** The channel's name ("Trendyol"); the digest's covers every channel. */
  channel: string
  /** A row per channel and kind: our summary and how many. */
  lines: { channel: string; trigger: string; count: number }[]
  /** The marketplace's sentence of the first issue, as it came (instant only). */
  remote_text: string | null
}

const label = (trigger: string) => messageText(`staff_marketplace.trigger.${trigger}`)

export const staffMarketplaceIssues: MessageTemplate<StaffMarketplaceIssuesVars> = {
  name: "staff.marketplace_issues",
  kind: "transactional",
  channels: ["email"],
  retry: true,
  email: (vars, brand) =>
    renderEmail(brand, {
      subject: vars.digest
        ? messageText("staff_marketplace.digest_subject")
        : messageText("staff_marketplace.subject", {
            channel: vars.channel,
            label: label(vars.lines[0]?.trigger ?? "sync_stalled"),
          }),
      preheader: messageText("staff_marketplace.preheader"),
      heading: messageText(
        vars.digest ? "staff_marketplace.digest_heading" : "staff_marketplace.heading"
      ),
      blocks: [
        {
          kind: "paragraph",
          text: messageText(
            vars.digest ? "staff_marketplace.digest_intro" : "staff_marketplace.intro"
          ),
        },
        {
          kind: "summary",
          rows: vars.lines.map((line) => ({
            label: `${line.channel}: ${label(line.trigger)}`,
            value: messageText("staff_marketplace.count", { count: line.count }),
          })),
        },
        ...(vars.remote_text
          ? [
              {
                kind: "paragraph" as const,
                text: messageText("staff_marketplace.remote_text", { text: vars.remote_text }),
              },
            ]
          : []),
      ],
      footer: messageText("footer.staff", { shop: brand.shopName }),
    }),
  sample: {
    digest: false,
    channel: "Trendyol",
    lines: [{ channel: "Trendyol", trigger: "listing_rejected", count: 3 }],
    remote_text: "Ürün görseli en az 1200x1800 piksel olmalıdır.",
  },
}
