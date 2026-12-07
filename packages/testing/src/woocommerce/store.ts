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
    parent_id: 0,
    number: String(1000 + n),
    order_key: `wc_order_${(n * 7919).toString(36).padStart(13, "k")}`,
    created_via: "checkout",
    status: n % 5 === 0 ? "cancelled" : "completed",
    currency: "TRY",
    prices_include_tax: true,
    date_created_gmt: at(60 + n),
    date_modified_gmt: at(65 + n),
    date_paid_gmt: at(60 + n),
    date_completed_gmt: at(63 + n),
    customer_id: customer,
    // What WooCommerce records of the buyer's visit: a move never keeps it
    customer_ip_address: `88.230.${String(10 + n)}.${String(40 + n)}`,
    customer_user_agent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
    customer_note: n % 2 === 0 ? "Lütfen hediye paketi yapın." : "",
    billing: buyer["billing"],
    shipping: buyer["shipping"],
    payment_method: "paytr",
    payment_method_title: "Kredi / Banka Kartı",
    transaction_id: `PTR${String(918_273_645 + n)}`,
    cart_hash: "4f6d1c2b9a8e7d6c5b4a39281706f5e4",
    total: "1249.90",
    total_tax: "208.32",
    shipping_total: "0.00",
    shipping_tax: "0.00",
    discount_total: "0.00",
    discount_tax: "0.00",
    line_items: [
      {
        id: 5000 + n,
        name: "Şam Çeliği Şef Bıçağı 20 cm",
        product_id: 10,
        variation_id: 0,
        quantity: 1,
        tax_class: "",
        sku: "SEF-20",
        subtotal: "1041.58",
        subtotal_tax: "208.32",
        total: "1041.58",
        total_tax: "208.32",
        taxes: [{ id: 1, total: "208.32", subtotal: "208.32" }],
        meta_data: [],
        price: 1041.58,
      },
    ],
    tax_lines: [
      {
        id: 7000 + n,
        rate_code: "TR-KDV-1",
        rate_id: 1,
        label: "KDV",
        compound: false,
        tax_total: "208.32",
        shipping_tax_total: "0.00",
        rate_percent: 20,
        meta_data: [],
      },
    ],
    shipping_lines: [
      {
        id: 6000 + n,
        method_title: "Ücretsiz Kargo",
        method_id: "free_shipping",
        total: "0.00",
        total_tax: "0.00",
        taxes: [],
        meta_data: [],
      },
    ],
    fee_lines: [],
    coupon_lines: [],
    refunds: [],
    meta_data: [
      { id: 9000 + n, key: "_order_stock_reduced", value: "yes" },
      { id: 9100 + n, key: "_paytr_token", value: "c2VjcmV0LXRva2VuLTQ4MjE5" },
    ],
  }
}

/** A product as `GET /products?_fields=id,type,virtual,downloadable` lists it. */
const product = (id: number, type: string, virtual = false, downloadable = false) => ({
  id,
  type,
  virtual,
  downloadable,
})

// The shop's manager: a WordPress account that runs the site, never a customer
const manager = {
  ...wooCustomer(4),
  role: "shop_manager",
  email: "magaza@bicakatolyesi.com.tr",
}

// The second order: a gift with an engraving, a coupon, a parcel tracked by the Shipment
// Tracking plugin, an invoice from PDF Invoices, half refunded
const gift = (() => {
  const order = wooOrder(2, 2)
  return {
    ...order,
    status: "refunded",
    total: "1149.90",
    discount_total: "100.00",
    coupon_lines: [{ id: 8002, code: "YENIYIL100", discount: "100.00", discount_tax: "0.00" }],
    line_items: [
      {
        ...(order["line_items"] as Record<string, unknown>[])[0],
        meta_data: [
          {
            id: 1,
            key: "Gravür",
            value: "Ayşe & Mehmet",
            display_key: "Gravür",
            display_value: "Ayşe & Mehmet",
          },
        ],
      },
    ],
    refunds: [{ id: 3002, reason: "Kutusu hasarlı geldi", total: "-574.95" }],
    meta_data: [
      ...(order["meta_data"] as unknown[]),
      {
        id: 9302,
        key: "_wc_shipment_tracking_items",
        value: [
          {
            tracking_provider: "yurtici-kargo",
            custom_tracking_provider: "Yurtiçi Kargo",
            custom_tracking_link:
              "https://www.yurticikargo.com/tr/online-servisler/gonderi-sorgula?code=312004567891",
            tracking_number: "312004567891",
            date_shipped: "1704963600",
          },
        ],
      },
      { id: 9303, key: "_wcpdf_invoice_number", value: "BA2024000062" },
      { id: 9304, key: "_wcpdf_invoice_date", value: "1704963600" },
      { id: 9305, key: "_kargo_takip_no", value: "998877665544" },
    ],
  }
})()

// The third customer lives abroad half the year: their shipping address is in Germany
const abroad = (() => {
  const customer = wooCustomer(3)
  return {
    ...customer,
    shipping: {
      ...(customer["shipping"] as Record<string, unknown>),
      address_1: "Kantstraße 21",
      city: "Berlin",
      state: "",
      postcode: "10623",
      country: "DE",
    },
  }
})()

export const WOOCOMMERCE_STORE = {
  name: "Bıçak Atölyesi",
  currency: "TRY",
  lists: {
    customers: [wooCustomer(1), wooCustomer(2), abroad, manager],
    orders: [wooOrder(1, 1), gift, wooOrder(3, 0)],
    "orders/1002/refunds": [
      {
        id: 3002,
        date_created_gmt: at(64),
        amount: "574.95",
        reason: "Kutusu hasarlı geldi",
        refunded_by: 1,
        refunded_payment: true,
        line_items: [],
      },
    ],
    "orders/1002/notes": [
      {
        id: 4001,
        author: "WooCommerce",
        date_created_gmt: at(62),
        note: "Sipariş durumu Hazırlanıyor iken Tamamlandı olarak değiştirildi.",
        customer_note: false,
      },
      {
        id: 4002,
        author: "Selin Koç",
        date_created_gmt: at(63),
        note: "Müşteri aradı, gravür yazısını teyit etti.",
        customer_note: false,
      },
      {
        id: 4003,
        author: "Selin Koç",
        date_created_gmt: at(63),
        note: "Siparişiniz kargoya verildi, iyi günlerde kullanın.",
        customer_note: true,
      },
    ],
    products: [
      product(10, "simple"),
      product(11, "simple", true, true),
      product(12, "subscription", true),
    ],
    coupons: [{ id: 21 }, { id: 22 }],
  } as Record<string, Record<string, unknown>[]>,
}
