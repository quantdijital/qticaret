import { medusaTlsDefault } from "../database-tls"

const off = { connection: { ssl: false } }
const medusaRemote = { connection: { ssl: { rejectUnauthorized: false } } }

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
})
