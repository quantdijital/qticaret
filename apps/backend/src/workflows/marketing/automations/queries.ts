/**
 * The automations' reads (docs/27 M4): each leaves out in SQL the reasons
 * already claimed (`automation_send`, any outcome) and reads in a stable
 * order, so the run's batch is always the oldest reasons not yet tried and
 * those once tried cannot crowd out the new (docs/27 M4 review). Bindings:
 * the window's start and end, then the batch size.
 */

/** A consent row the welcome reads (`message_consent`). */
export interface ConsentRow {
  id: string
  customer_id: string | null
  recipient_hash: string
  recipient_encrypted: string | null
}

/**
 * Welcome: e-mail consents granted from the newsletter box or the account
 * form in the window, whose address has had no welcome.
 */
export const WELCOME_SQL = `SELECT c.id, c.customer_id, c.recipient_hash, c.recipient_encrypted
  FROM message_consent c
 WHERE c.deleted_at IS NULL AND c.channel = 'email' AND c.status = 'granted'
   AND c.source IN ('newsletter', 'account')
   AND c.changed_at >= ? AND c.changed_at < ?
   AND NOT EXISTS (
         SELECT 1 FROM automation_send s
          WHERE s.deleted_at IS NULL AND s.automation = 'welcome'
            AND s.subject_key = c.recipient_hash AND s.period_key = 'once')
 ORDER BY c.changed_at ASC, c.id ASC
 LIMIT ?`

/** An order the review request reads, once however many of its parcels came. */
export interface DeliveredRow {
  id: string
  email: string | null
  customer_id: string | null
}

/**
 * Review request: orders (not cancelled) whose first parcel delivered in
 * the window was delivered then, not asked yet; Medusa links an order to
 * its fulfillments in `order_fulfillment`.
 */
export const REVIEW_SQL = `SELECT d.id, d.email, d.customer_id
  FROM (SELECT DISTINCT ON (o.id) o.id, o.email, o.customer_id, f.delivered_at
          FROM fulfillment f
          JOIN order_fulfillment link
            ON link.fulfillment_id = f.id AND link.deleted_at IS NULL
          JOIN "order" o ON o.id = link.order_id AND o.deleted_at IS NULL
         WHERE f.deleted_at IS NULL AND f.delivered_at >= ? AND f.delivered_at < ?
           AND o.email IS NOT NULL AND o.status <> 'canceled'
           AND NOT EXISTS (
                 SELECT 1 FROM automation_send s
                  WHERE s.deleted_at IS NULL AND s.automation = 'review_request'
                    AND s.subject_key = o.id AND s.period_key = 'once')
         ORDER BY o.id, f.delivered_at ASC) d
 ORDER BY d.delivered_at ASC, d.id ASC
 LIMIT ?`
