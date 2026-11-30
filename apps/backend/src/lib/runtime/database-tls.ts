/**
 * Medusa's own database TLS default, as it applies when the project leaves
 * `databaseDriverOptions` unset (Medusa 2.22.7, utils
 * `load-module-database-config.ts` `getDefaultDriverOptions`): a URL that
 * names localhost or 127.0.0.1, or carries `ssl_mode=disable|false` or
 * `sslmode=disable`, connects without TLS; any other URL with TLS that does
 * not verify the server's certificate (`rejectUnauthorized: false`).
 *
 * Medusa uses that default where a module opens its own connection, which
 * is how `db:migrate` runs each module's migrations (`options ?? default`).
 * The app's shared connection (framework `pg-connection-loader`) has no
 * default: unset, it is `ssl: false` unless the URL's own `sslmode` asks for
 * TLS. Setting `databaseDriverOptions` for a pool size replaced the default
 * in the first place and so silently took TLS off the migrations; carrying
 * it along keeps it there, and the shared connection then follows the same
 * rule (TLS never goes away; a server without TLS on a non-local name fails
 * loudly, as `db:migrate` already does). The rule is copied as Medusa writes
 * it, the loose match against the whole URL included: Medusa's policy, not a
 * new one. Verifying the server's certificate is a separate decision (F16).
 */
const MEDUSA_LOCAL_OR_TLS_OFF = /localhost|127\.0\.0\.1|ssl_mode=(disable|false)|sslmode=(disable)/i

// A type, not an interface: Medusa's `databaseDriverOptions` is a Record,
// which only a type alias satisfies (an interface has no index signature)
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions
export type MedusaTlsDefault = {
  connection: { ssl: false | { rejectUnauthorized: false } }
}

export function medusaTlsDefault(databaseUrl: string): MedusaTlsDefault {
  return MEDUSA_LOCAL_OR_TLS_OFF.test(databaseUrl)
    ? { connection: { ssl: false } }
    : // Medusa's own default for remote hosts, copied on purpose; strict verification is a separate F16 decision.
      { connection: { ssl: { rejectUnauthorized: false } } } // nosemgrep
}
