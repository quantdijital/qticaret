import { startFakeN11 } from "../n11/fake-server"

/**
 * The local N11 for a developer's machine: `pnpm --filter backend dev:n11`,
 * with the backend started as `N11_BASE_URL=http://127.0.0.1:9114` and the
 * package flag `marketplaces.n11` on. The category tree with attributes and
 * an empty order list (S1, the read half).
 *
 * The account is fixed so the panel keeps it between runs, and readable on
 * purpose (docs/04): no scanner takes it for a real one.
 */
const account = {
  appKey: "gelistirme-sahte-n11-anahtari",
  appSecret: "gelistirme-sahte-n11-gizli-anahtari",
}

const port = Number(process.env["FAKE_N11_PORT"] ?? 9114)

void startFakeN11(account, { port }).then((fake) => {
  process.stdout.write(
    [
      `Yerel N11 ${fake.url} adresinde.`,
      `Backend .env: N11_BASE_URL=${fake.url}`,
      "Panel > Ayarlar > Pazaryerleri > N11 (paket özelliği marketplaces.n11 açık olmalı):",
      `  Uygulama anahtarı: ${account.appKey}`,
      `  Gizli anahtar: ${account.appSecret}`,
      "",
    ].join("\n")
  )
})
