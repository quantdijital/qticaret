import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * docs/27 relay hardening. (1) A send whose fate SES left unknown (a
 * timeout, a 5xx, a retried call) is marked `uncertain_at`: the claim is
 * never let go as stale, so the shop's retry hears the final `uncertain`
 * and never sends a second e-mail; an SES event for it (its
 * `relay_message` tag) settles it with SES's id. (2) A new shop's
 * marketing warm-up (M1): when its first message went
 * (`warmup_started_at`), when its bounce or complaint rate held the
 * ramp (`warmup_held_at`) and the staff's own day limit (`warmup_override`).
 */
export class Migration20261201170000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "email_relay_message" add column if not exists "uncertain_at" timestamptz null;`
    )
    this.addSql(
      `alter table if exists "email_sender" add column if not exists "warmup_started_at" timestamptz null, add column if not exists "warmup_held_at" timestamptz null, add column if not exists "warmup_override" integer null check ("warmup_override" >= 0);`
    )
  }

  override async down(): Promise<void> {
    this.addSql(
      `alter table if exists "email_sender" drop column if exists "warmup_started_at", drop column if exists "warmup_held_at", drop column if exists "warmup_override";`
    )
    this.addSql(`alter table if exists "email_relay_message" drop column if exists "uncertain_at";`)
  }
}
