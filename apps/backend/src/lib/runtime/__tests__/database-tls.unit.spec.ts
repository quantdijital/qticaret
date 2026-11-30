import { medusaTlsDefault } from "../database-tls"

const off = { connection: { ssl: false } }
// Medusa's own default for remote hosts, copied on purpose; strict verification is a separate F16 decision.
const medusaRemote = { connection: { ssl: { rejectUnauthorized: false } } } // nosemgrep

describe("Medusa's database TLS default (2.22.7 getDefaultDriverOptions)", () => {
  it.each([
    "postgres://postgres:pw@localhost:55432/qticaret",
    "postgres://postgres:pw@127.0.0.1:5432/qticaret",
    "postgres://LOCALHOST/qticaret",
  ])("connects without TLS to a local database: %s", (url) => {
    expect(medusaTlsDefault(url)).toEqual(off)
  })

  it.each([
    "postgres://shop:pw@db.internal:5432/shop_a",
    "postgres://shop:pw@10.0.0.5:6432/shop_a",
    "postgres://shop:pw@db.example.com/shop_a?sslmode=require",
  ])("uses TLS without certificate verification elsewhere, as Medusa does: %s", (url) => {
    expect(medusaTlsDefault(url)).toEqual(medusaRemote)
  })

  it.each([
    "postgres://shop:pw@db.internal:5432/shop_a?sslmode=disable",
    "postgres://shop:pw@db.internal:5432/shop_a?ssl_mode=disable",
    "postgres://shop:pw@db.internal:5432/shop_a?ssl_mode=false",
    "postgres://shop:pw@db.internal:5432/shop_a?foo=1&SSLMODE=DISABLE",
  ])("respects an explicit TLS off in the URL: %s", (url) => {
    expect(medusaTlsDefault(url)).toEqual(off)
  })

  it("matches the whole URL as Medusa does, not only the host", () => {
    // A remote database whose password names localhost counts as local (Medusa's rule, kept)
    expect(medusaTlsDefault("postgres://u:localhost@db.example.com/x")).toEqual(off)
  })

  it.each([
    "postgres://u:pw@[::1]:5432/x",
    "postgres://u:pw@db.example.com/x?sslmode=verify-full",
    "postgres://u:pw@db.example.com/x?sslmode=prefer",
  ])("gives Medusa's remote default to anything else: %s", (url) => {
    expect(medusaTlsDefault(url)).toEqual(medusaRemote)
  })
})
