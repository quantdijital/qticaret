/**
 * A WooCommerce shop's records as its REST API v3 answers them (the fields
 * a move reads; WooCommerce sends more). A tidy shop: Turkish names,
 * lira prices, addresses in Türkiye.
 */

const FIRST = ["Ayşe", "Mehmet", "Elif", "Mustafa", "Zeynep", "Ahmet", "Fatma", "Emre", "Selin"]
const LAST = ["Yılmaz", "Kaya", "Demir", "Şahin", "Çelik", "Arslan", "Doğan", "Koç", "Aydın"]
// WooCommerce keeps a Turkish address's province as its state code and the district as its city
const CITIES = [
  ["İstanbul", "TR34", "Kadıköy"],
  ["Ankara", "TR06", "Çankaya"],
  ["İzmir", "TR35", "Karşıyaka"],
  ["Bursa", "TR16", "Nilüfer"],
] as const

const ascii = (value: string) =>
  value
    .toLocaleLowerCase("tr")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ş/g, "s")
    .replace(/ü/g, "u")

const at = (day: number) =>
  new Date(Date.UTC(2024, 0, 1, 9, 30) + day * 86_400_000).toISOString().slice(0, 19)

/** The `n`th customer (1-based) as `GET /customers` lists it. */
export function wooCustomer(n: number): Record<string, unknown> {
  const first = FIRST[n % FIRST.length] ?? "Ayşe"
  const last = LAST[(n * 7) % LAST.length] ?? "Yılmaz"
  const [, state, district] = CITIES[n % CITIES.length] ?? CITIES[0]
  const email = `${ascii(first)}.${ascii(last)}${String(n)}@example.com`
  const address = {
    first_name: first,
    last_name: last,
    company: "",
    address_1: `${district} Mah. ${String((n % 90) + 1)}. Sok. No: ${String((n % 40) + 1)}`,
    address_2: "",
    city: district,
    state,
    postcode: "34710",
    country: "TR",
  }
  return {
    id: n,
    date_created_gmt: at(n),
    date_modified_gmt: at(n + 30),
    email,
    first_name: first,
    last_name: last,
    role: "customer",
    username: ascii(`${first}${last}${String(n)}`),
    billing: {
      ...address,
      email,
      phone: `0532 ${String(100 + (n % 900))} ${String(10 + (n % 90))} ${String(10 + ((n * 3) % 90))}`,
    },
    shipping: { ...address, phone: "" },
    is_paying_customer: n % 3 !== 0,
    meta_data: [],
  }
}

/** The `n`th order (1-based), placed by customer `customer` (0: a guest). */
export function wooOrder(n: number, customer: number): Record<string, unknown> {
  const buyer = wooCustomer(customer === 0 ? 1000 + n : customer)
  return {
    id: 1000 + n,
    number: String(1000 + n),
    status: n % 5 === 0 ? "cancelled" : "completed",
    currency: "TRY",
    prices_include_tax: true,
    date_created_gmt: at(60 + n),
    date_modified_gmt: at(65 + n),
    date_paid_gmt: at(60 + n),
    date_completed_gmt: at(63 + n),
    customer_id: customer,
    billing: buyer["billing"],
    shipping: buyer["shipping"],
    payment_method: "paytr",
    payment_method_title: "Kredi / Banka Kartı",
    total: "1249.90",
    total_tax: "208.32",
    shipping_total: "0.00",
    discount_total: "0.00",
    line_items: [
      {
        id: 5000 + n,
        name: "Şam Çeliği Şef Bıçağı 20 cm",
        product_id: 10,
        variation_id: 0,
        quantity: 1,
        sku: "SEF-20",
        subtotal: "1041.58",
        total: "1041.58",
        total_tax: "208.32",
        price: 1041.58,
      },
    ],
  }
}

export const WOOCOMMERCE_STORE = {
  name: "Bıçak Atölyesi",
  currency: "TRY",
  lists: {
    customers: [1, 2, 3].map(wooCustomer),
    orders: [wooOrder(1, 1), wooOrder(2, 2), wooOrder(3, 0)],
  } as Record<string, Record<string, unknown>[]>,
}
