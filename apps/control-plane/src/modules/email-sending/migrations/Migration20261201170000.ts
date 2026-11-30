import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * docs/27 relay hardening. (1) A send whose fate SES left unknown (a
 * timeout, a 5xx, a retried call) is marked `uncertain_at`: the claim is
 * never let go as stale, so the shop's retry hears the final `uncertain`
 * and never sends a second e-mail; an SES event for it (its
 * `relay_message` tag) settles it with SES's id. A claim handed to SES is
 * marked `sending_at` before the call, so it is never let go as stale even
 * when the uncertain mark fails. (2) A new shop's marketing warm-up (M1):
 * when its first marketing message went (`warmup_started_at`), how many
 * went on its ramp (`warmup_sent`), when its bounce or complaint rate held
 * the ramp (`warmup_held_at`) and the staff's own day limit
 * (`warmup_override`).
 *
 * Shops that sent before this (security review ORTA-1) do not start their
 * ramp again: a sender older than the relay's 35-day record (verified or
 * paused) counts as warmed (`warmup_sent` = `WARMUP_DONE_SENT`, 8000); a
 * newer one starts at its first marketing message SES took, with those
 * counted. Each fill touches only senders not started yet: run twice, it
 * changes nothing more.
 */
export class Migration20261201170000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "email_relay_message" add column if not exists "uncertain_at" timestamptz null, add column if not exists "sending_at" timestamptz null;`
    )
    this.addSql(
      `alter table if exists "email_sender" add column if not exists "warmup_started_at" timestamptz null, add column if not exists "warmup_held_at" timestamptz null, add column if not exists "warmup_override" integer null check ("warmup_override" >= 0), add column if not exists "warmup_sent" integer not null default 0;`
    )
    this.addSql(
      `update "email_sender" set "warmup_started_at" = "created_at", "warmup_sent" = 8000
        where "warmup_started_at" is null and "deleted_at" is null
          and "status" in ('verified', 'paused') and "created_at" < now() - interval '35 days';`
    )
    this.addSql(
      `update "email_sender" as s set "warmup_started_at" = m.first_at, "warmup_sent" = m.sent
         from (select "tenant_id", min("created_at") as first_at, count(*)::int as sent
                 from "email_relay_message"
                where "stream" = 'marketing' and "ses_message_id" is not null and "deleted_at" is null
                group by "tenant_id") as m
        where s."tenant_id" = m."tenant_id" and s."warmup_started_at" is null and s."deleted_at" is null;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(
      `alter table if exists "email_sender" drop column if exists "warmup_started_at", drop column if exists "warmup_held_at", drop column if exists "warmup_override", drop column if exists "warmup_sent";`
    )
    this.addSql(
      `alter table if exists "email_relay_message" drop column if exists "uncertain_at", drop column if exists "sending_at";`
    )
  }
}
