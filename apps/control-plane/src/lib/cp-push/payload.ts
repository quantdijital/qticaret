import { CLEAN } from "../clean-text"
import type { CpPushGroup } from "./groups"

/**
 * What platform staff are pushed about (adr/0094 Ek 2026-12-11): the
 * control plane's own critical events, raised where they already happen
 * (a probe's standing, a run's end, billing's day, a shop's support
 * message). No new monitoring: each kind is a moment the control plane
 * already logged or recorded.
 */
export const CP_ALERT_KINDS = {
  "shop.unhealthy": "health",
  "run.failed": "operations",
  "billing.past_due": "billing",
  "billing.restricted": "billing",
  "support.request_opened": "support",
  "support.shop_reply": "support",
} as const satisfies Record<string, CpPushGroup>

export type CpAlertKind = keyof typeof CP_ALERT_KINDS

/** One event for the staff: its kind, the shop and the record the panel opens. */
export interface CpStaffAlert {
  kind: CpAlertKind
  tenant_id: string
  /** A support request's id (`support.*`). */
  request_id?: string
  /** `shop.unhealthy`: which probe; `run.failed`: the run's kind. */
  detail?: string
}

/** A shop as a push names it: its name and Mağaza No only, never a person's data. */
export interface ShopLabel {
  name: string
  shop_no: string
}

/** A push's content: title, a short line, the panel page it opens, a tag (a newer push on the same record replaces the older). */
export interface CpPushPayload {
  title: string
  body: string
  url: string
  tag: string
}

const TITLE_MAX = 120
const BODY_MAX = 200
const NAME_MAX = 40

const clip = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text

// A record id as Medusa makes them, before it goes into a path
const RECORD_ID = /^[a-z]+_[0-9A-Za-z]{10,40}$/
const idOf = (value: string | undefined): string | null =>
  value !== undefined && RECORD_ID.test(value) ? value : null

const RUN_TITLES: Readonly<Record<string, string>> = {
  setup: "Mağaza kurulumu başarısız",
  backup: "Yedekleme başarısız",
  upgrade: "Sürüm güncellemesi başarısız",
  rollback: "Sürüm geri alma başarısız",
}

/** The shop's words: "Atölye Bıçak (Mağaza No 123456)"; a name not clean is left out. */
export function shopText(shop: ShopLabel | null): string {
  if (!shop) {
    return "Bir mağaza"
  }
  const name = shop.name.trim()
  const no = /^\d{6,7}$/.test(shop.shop_no) ? shop.shop_no : ""
  const named = name !== "" && CLEAN.test(name) ? clip(name, NAME_MAX) : ""
  if (named && no) {
    return `${named} (Mağaza No ${no})`
  }
  return named || (no ? `Mağaza No ${no}` : "Bir mağaza")
}

function textOf(alert: CpStaffAlert, shop: string): { title: string; body: string } {
  switch (alert.kind) {
    case "shop.unhealthy":
      return {
        title: alert.detail === "storefront" ? "Vitrin yanıt vermiyor" : "Mağaza yanıt vermiyor",
        body: `${shop}: üç yoklama üst üste başarısız.`,
      }
    case "run.failed":
      return {
        title: RUN_TITLES[alert.detail ?? ""] ?? "Mağaza işlemi başarısız",
        body: `${shop}: ayrıntı mağazanın sayfasında.`,
      }
    case "billing.past_due":
      return { title: "Ödeme gecikti", body: `${shop}: ödemesi vadesini geçti.` }
    case "billing.restricted":
      return {
        title: "Mağaza ödeme nedeniyle kısıtlandı",
        body: `${shop}: ek süre doldu, panel kısıtlandı.`,
      }
    case "support.request_opened":
      return { title: "Yeni destek talebi", body: `${shop} yeni bir talep açtı.` }
    case "support.shop_reply":
      return { title: "Destek talebinde yeni yanıt", body: `${shop} yanıt yazdı.` }
  }
}

/** The panel page an alert opens. */
export function pushUrlOf(alert: CpStaffAlert): string {
  if (alert.kind.startsWith("support.")) {
    const request = idOf(alert.request_id)
    return request ? `/support/${request}` : "/support"
  }
  if (alert.kind.startsWith("billing.")) {
    return "/payments"
  }
  const tenant = idOf(alert.tenant_id)
  return tenant ? `/tenants/${tenant}` : "/tenants"
}

/** The push an alert sends. */
export function pushPayloadOf(alert: CpStaffAlert, shop: ShopLabel | null): CpPushPayload {
  const { title, body } = textOf(alert, shopText(shop))
  const record = alert.request_id ?? alert.tenant_id
  return {
    title: clip(title, TITLE_MAX),
    body: clip(body, BODY_MAX),
    url: pushUrlOf(alert),
    tag: clip(`${alert.kind}:${record}${alert.detail ? `:${alert.detail}` : ""}`, 64),
  }
}

/** The test push from one's own account page. */
export const testPushPayload = (): CpPushPayload => ({
  title: "Deneme bildirimi",
  body: "Üst panel bildirimleri bu cihazda çalışıyor.",
  url: "/account",
  tag: "cp-push-test",
})
