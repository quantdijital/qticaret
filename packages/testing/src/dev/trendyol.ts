import { startFakeTrendyol } from "../trendyol/fake-server"

/**
 * The local Trendyol for a developer's machine (adr/0092): `pnpm dev:trendyol`,
 * with the backend started as `TRENDYOL_BASE_URL=http://127.0.0.1:9113/integration`
 * and the package flag `marketplaces.trendyol` on. The seller's addresses (the
 * connection check) and a small category tree with attributes (P2); the later PRs add products,
 * stock and orders.
 *
 * The account is fixed so the panel keeps it between runs, and readable on
 * purpose (docs/04): no scanner takes it for a real one.
 */
const account = {
  sellerId: "100000",
  apiKey: "gelistirme-sahte-trendyol-anahtari",
  apiSecret: "gelistirme-sahte-trendyol-gizli-anahtari",
}

const port = Number(process.env["FAKE_TRENDYOL_PORT"] ?? 9113)

void startFakeTrendyol(account, { port }).then((fake) => {
  process.stdout.write(
    [
      `Yerel Trendyol ${fake.url} adresinde.`,
      `Backend .env: TRENDYOL_BASE_URL=${fake.url}`,
      "Panel > Ayarlar > Trendyol (paket özelliği marketplaces.trendyol açık olmalı):",
      `  Satıcı no: ${account.sellerId}`,
      `  API anahtarı: ${account.apiKey}`,
      `  Gizli anahtar: ${account.apiSecret}`,
      "",
    ].join("\n")
  )
})
