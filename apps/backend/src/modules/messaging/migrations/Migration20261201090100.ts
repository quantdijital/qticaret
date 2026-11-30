import { Migration } from "@medusajs/framework/mikro-orm/migrations"

const TABLES = ["message_consent", "message_consent_event"] as const

const check = (table: string, channels: string) =>
  `alter table if exists "${table}" add constraint "${table}_channel_check" check("channel" in (${channels}));`

const drop = (table: string) =>
  `alter table if exists "${table}" drop constraint if exists "${table}_channel_check";`

/**
 * docs/27 M5: a recipient's consent to person-level e-mail measurement
 * (opens and clicks by person), kept as its own consent channel with the
 * same history and proof. İYS never hears of it (`not_required`).
 *
 * `down` DELETES every `email_tracking` consent and its events (the old
 * check refuses them): export them before a rollback.
 */
export class Migration20261201090100 extends Migration {
  override async up(): Promise<void> {
    for (const table of TABLES) {
      this.addSql(drop(table))
      this.addSql(check(table, `'email', 'sms', 'call', 'email_tracking'`))
    }
  }

  override async down(): Promise<void> {
    for (const table of TABLES) {
      this.addSql(`delete from "${table}" where "channel" = 'email_tracking';`)
      this.addSql(drop(table))
      this.addSql(check(table, `'email', 'sms', 'call'`))
    }
  }
}
