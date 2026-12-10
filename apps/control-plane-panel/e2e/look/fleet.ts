/**
 * The look harness's fleet (docs/18 "Üst panel: yönetim merkezi dili",
 * fixture harness): about forty shops in the states a busy control plane
 * holds at once, built deterministically around the moment the run starts,
 * so ages ("2 sa önce") read the same on any day. Test tooling only: the
 * panel's bundle never imports it.
 */

export const NOW = Date.now()
const HOUR = 3_600_000
const DAY = 24 * HOUR
export const iso = (offsetMs: number) => new Date(NOW + offsetMs).toISOString()
/** An Istanbul day `YYYY-MM-DD`, `days` from today. */
export const dayOf = (days: number) =>
  new Date(NOW + days * DAY + 3 * HOUR).toISOString().slice(0, 10)

export type Status = "provisioning" | "active" | "restricted" | "suspended" | "closing" | "closed"
type Health = "healthy" | "failing" | "unhealthy" | null

export const TARGET = { version: "1.6.0", commit: "4f9c2a1d7e3b" }
export const RELEASES = [
  { version: "1.6.0", commit: "4f9c2a1d7e3b" },
  { version: "1.5.2", commit: "b81e07c94a12" },
  { version: "1.5.0", commit: "0c3d8a128bbe" },
] as const

const PLANS = {
  start: { id: "pkg_start", code: "baslangic", name: "Başlangıç", price: 49_000 },
  pro: { id: "pkg_pro", code: "profesyonel", name: "Profesyonel", price: 149_000 },
  plus: { id: "pkg_plus", code: "kurumsal", name: "Kurumsal", price: 399_000 },
} as const

const NAMES = [
  "My L'arte",
  "Kuzey Bıçakçılık",
  "Kahve Durağı",
  "Ege Zeytin Evi",
  "Atölye Demir",
  "Bursa Havlu",
  "Pera Seramik",
  "Mavi Kumaş",
  "Toprak Çömlek",
  "Ladin Mobilya",
  "Nar Baharat",
  "Defne Sabun",
  "Çınar Kitabevi",
  "Kardelen Çiçek",
  "Yörük Halı",
  "Sahil Balıkçılık",
  "Orman Bal",
  "Kapadokya Taş",
  "Anadolu Bakır",
  "İzmir Lavanta",
  "Trabzon Fındık",
  "Safran Mutfak",
  "Kayra Deri",
  "Lale Tekstil",
  "Göl Ahşap",
  "Pamukkale Spa",
  "Rize Çay Evi",
  "Sedir Parfüm",
  "Ada Seramik",
  "Ilgaz Doğa",
  "Fırat Kuruyemiş",
  "Toros Kamp",
  "Akdeniz Bahçe",
  "Bozcaada Bağ",
  "Mardin Taş Evi",
  "Hatay Künefe",
  "Uludağ Kayak",
  "Efes Antika",
  "Sapanca Göl",
  "Datça Badem",
]

const slugOf = (name: string) =>
  name
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]+/g, "")

const COMPLETE = {
  store_named: true,
  currency: true,
  region: true,
  stock_location: true,
  shipping: true,
  payment: true,
  product_published: true,
  look_published: true,
  legal_published: true,
  mail_sender: true,
}

export interface Shop {
  id: string
  slug: string
  shop_no: string
  name: string
  status: Status
  status_changed_at: string
  created_at: string
  primary_hostname: string | null
  package: { id: string; code: string; name: string } | null
  next_payment_on: string | null
  health: { backend: Health; storefront: Health }
  version: {
    reported: { version: string; commit: string } | null
    target: { version: string } | null
    drift: boolean
  }
  setup: Record<string, boolean> | null
  backup: {
    status: "succeeded" | "failed"
    at: string
    bytes: number | null
    files: boolean | null
    error_code: string | null
    run_id: string
  } | null
  /** New in stage one: the run under way, if any (`GET /admin/cp/tenants`). */
  operation: { run_id: string; kind: string; step: string | null; started_at: string } | null
  overdue: boolean
  /** Not sent by the API: what the fixture knows, for the mock's filters. */
  price: number
}

function statusAt(index: number): Status {
  if (index >= 38) return index === 38 ? "closing" : "closed"
  if (index >= 35) return "provisioning"
  if (index >= 33) return "suspended"
  if (index >= 30) return "restricted"
  return "active"
}

// Kuzey Bıçakçılık, Mavi Kumaş (unhealthy too: the shop page's bad day), Orman Bal, Fırat Kuruyemiş
const OVERDUE = [1, 7, 16, 30]

/** The fleet's shops, newest first (the list's default order). */
export function buildFleet(): Shop[] {
  return NAMES.map((name, index) => {
    const status = statusAt(index)
    const live = status !== "closing" && status !== "closed"
    const setUp = live && status !== "provisioning"
    const plan = index % 7 === 0 ? PLANS.plus : index % 3 === 0 ? PLANS.start : PLANS.pro
    const release = !setUp
      ? null
      : index % 9 === 4
        ? RELEASES[2]
        : index % 6 === 5
          ? RELEASES[1]
          : RELEASES[0]
    const health: Health = !setUp
      ? null
      : index === 7 || index === 19
        ? "unhealthy"
        : index === 12 || index === 31
          ? "failing"
          : "healthy"
    const backupState = !setUp
      ? null
      : index % 11 === 3
        ? "failed"
        : index % 13 === 8
          ? null
          : "succeeded"
    const created = -(index * 2.3 + 1) * DAY
    const setup = !setUp
      ? null
      : index % 8 === 2
        ? { ...COMPLETE, shipping: false, payment: false }
        : index % 10 === 6
          ? { ...COMPLETE, legal_published: false }
          : COMPLETE
    return {
      id: `ten_${slugOf(name)}`,
      slug: slugOf(name),
      shop_no: String(482913 + index * 7919).slice(0, 6),
      name,
      status,
      status_changed_at: iso(created + HOUR),
      created_at: iso(created),
      primary_hostname: live ? `${slugOf(name)}.quantticaret.com` : null,
      package: live ? { id: plan.id, code: plan.code, name: plan.name } : null,
      next_payment_on: setUp
        ? dayOf(OVERDUE.includes(index) ? -(index % 9) - 3 : ((index * 3) % 29) + 1)
        : null,
      health: { backend: health, storefront: health === "failing" ? "healthy" : health },
      version: {
        reported: release,
        target: setUp ? { version: TARGET.version } : null,
        drift: release !== null && release.version !== TARGET.version,
      },
      setup,
      backup:
        backupState === null
          ? null
          : {
              status: backupState,
              at: iso(-((index % 5) * 9 + 2) * HOUR - (index === 21 ? 9 * DAY : 0)),
              bytes: backupState === "succeeded" ? 8_400_000 + index * 1_310_720 : null,
              files: backupState === "succeeded" ? index % 2 === 0 : null,
              error_code: backupState === "failed" ? "provisioning.backup_disk_full" : null,
              run_id: `prun_bak_${String(index)}`,
            },
      operation: null,
      overdue: OVERDUE.includes(index),
      price: plan.price,
    }
  })
}
