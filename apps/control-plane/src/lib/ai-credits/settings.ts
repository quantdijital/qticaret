/**
 * The AI credits' platform values (adr/0085). Constants for now: P6 moves
 * the daily cap and the bought credits' life into the control plane's
 * settings (Ayarlar › Yapay zekâ), where the owner changes them.
 */

/** K7: credits a shop may spend in one Istanbul day, unless its wallet has its own cap. */
export const AI_DAILY_CAP_DEFAULT = 300

/** K6: bought credits last this many months from the last top-up (P6: a setting). */
export const AI_PURCHASED_LIFETIME_MONTHS = 12

/** §1: an operation still `open` this long after it began is released, in the shop's favour. */
export const AI_STALE_OPERATION_MINUTES = 15

/** Stale operations are read this many at a time in one reconcile run. */
export const AI_STALE_RELEASE_BATCH = 500

/** At most this many batches in one run: a run ends, the next one goes on. */
export const AI_STALE_RELEASE_PAGES = 10

/**
 * The most credits one top-up or one staff correction moves: a typo of a
 * few zeros is refused, not booked (a real need larger than this is two
 * moves, each in the ledger).
 */
export const AI_CREDIT_MOVE_MAX = 1_000_000

/** What one credit sells for until the owner sets it: 0.01 USD, in millionths of a dollar. */
export const AI_CREDIT_VALUE_MICROS_DEFAULT = 10_000

/** The most a credit's value may be set to: 10 USD (a typo of zeros is refused). */
export const AI_CREDIT_VALUE_MICROS_MAX = 10_000_000

/**
 * The month's grant a package without its own would give (the setting's
 * first value). Not applied yet: a package's stored 0 reads the same as
 * one never set, so the platform cannot tell which packages it would fill.
 */
export const AI_DEFAULT_MONTHLY_ALLOWANCE = 500

/** A usage statement reaches back at most this many months before the current one. */
export const AI_USAGE_MONTHS_BACK = 24
