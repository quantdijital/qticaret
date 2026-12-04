import { startFakeWooCommerce } from "../woocommerce/fake-server"

/**
 * A WooCommerce site on a developer's machine (adr/0042): `pnpm dev:woocommerce`,
 * with the backend started as `WOOCOMMERCE_BASE_URL=http://127.0.0.1:9115`. Requests
 * go there whatever site address the panel holds. The key is fixed so the panel
 * keeps the connection between runs, and readable on purpose (docs/04): no
 * scanner takes it for a real one.
 */
const key = {
  consumerKey: "ck_gelistirmeanahtari000000000000000000000",
  consumerSecret: "cs_gelistirmegizlianahtari0000000000000000",
}

const port = Number(process.env["FAKE_WOOCOMMERCE_PORT"] ?? 9115)

void startFakeWooCommerce(key, { port }).then((fake) => {
  process.stdout.write(
    [
      `Yerel WooCommerce sitesi ${fake.url} adresinde.`,
      `Backend .env: WOOCOMMERCE_BASE_URL=${fake.url}`,
      "Bağlantı bilgileri:",
      "  Site adresi: https://eski-magaza.example (istekler yine bu yerel siteye gider)",
      `  Tüketici anahtarı: ${key.consumerKey}`,
      `  Tüketici gizli anahtarı: ${key.consumerSecret}`,
      "",
    ].join("\n")
  )
})
