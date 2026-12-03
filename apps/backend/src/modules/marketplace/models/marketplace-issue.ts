import { model } from "@medusajs/framework/utils"
import { ISSUE_SUBJECTS } from "../../../lib/marketplaces/issues"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"

/**
 * One open trouble on a channel (docs/entegrasyonlar/pazaryeri-standardi.md
 * §3, §4): a listing, an order, a package, the account or a job, with the
 * marketplace's own sentence as it came. The Issues tab, "try again" and
 * the grouped alerts read it. The same subject and code seen again is the
 * same row (`attempts`, `last_seen_at`); resolved rows are history.
 */
export const MarketplaceIssue = model
  .define("marketplace_issue", {
    id: model.id({ prefix: "mpiss" }).primaryKey(),
    channel: model.text(),
    market: model.text().default(DEFAULT_MARKET),
    subject_type: model.enum([...ISSUE_SUBJECTS]),
    /** Ours where there is one (a variant, an order), else the marketplace's (a package). */
    subject_id: model.text(),
    /** `IssueCode` (lib/marketplaces/issues.ts). */
    code: model.text(),
    /** The alert's kind (`IssueTrigger`); the bell's `marketplaces.<trigger>`. */
    trigger_type: model.text(),
    remote_code: model.text().nullable(),
    /** The marketplace's sentence as it came, made safe by the client; never translated. */
    text: model.text(),
    field: model.text().nullable(),
    transient: model.boolean().default(false),
    attempts: model.number().default(1),
    first_seen_at: model.dateTime(),
    last_seen_at: model.dateTime(),
    resolved_at: model.dateTime().nullable(),
    /** The alert group it was told in (`issueGroupKey`); null until told. */
    notified_group_key: model.text().nullable(),
    /** The daily summary that carried it; null until then (`daily` e-mail mode). */
    digested_at: model.dateTime().nullable(),
  })
  .indexes([
    {
      on: ["channel", "market", "subject_type", "subject_id", "code"],
      unique: true,
      where: "resolved_at IS NULL AND deleted_at IS NULL",
    },
    { on: ["channel", "market", "last_seen_at"], where: "deleted_at IS NULL" },
  ])
