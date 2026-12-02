/**
 * The fake Trendyol's shipment packages (T-P5, docs/entegrasyonlar/
 * pazaryeri.md §11): `GET /order/sellers/{id}/orders` filtered by the
 * package's last change (`startDate`/`endDate` in ms), paged, or one order
 * by `orderNumber`. Scenario knobs: a new order (optionally `Awaiting`),
 * a package split (the old one `UnPacked`, its lines moved to a new
 * package id under the same order number), a cancel, any status. Every
 * change moves the package's `lastModifiedDate` on. The buyer is made up.
 */

export interface FakeTrendyolLine {
  id: number
  barcode: string
  merchantSku: string
  productName: string
  quantity: number
  /** Lira: a unit's price before discounts, and a unit's discounts. */
  amount: number
  discount: number
  tyDiscount: number
  commission: number
  vatBaseAmount: number
  orderLineItemStatusName: string
}

export interface FakeTrendyolPackage {
  id: number
  orderNumber: string
  status: string
  shipmentPackageStatus: string
  currencyCode: string
  totalPrice: number
  orderDate: number
  lastModifiedDate: number
  agreedDeliveryDate: number
  cargoTrackingNumber: number | string | null
  cargoProviderName: string
  commercial: boolean
  shipmentAddress: Record<string, string>
  invoiceAddress: Record<string, string>
  customerEmail: string
  tcIdentityNumber: string
  lines: FakeTrendyolLine[]
}

export interface FakeOrderLineInput {
  barcode: string
  quantity?: number
  amount: number
  discount?: number
  tyDiscount?: number
}

export interface FakeTrendyolOrders {
  packages: FakeTrendyolPackage[]
  /** A new order of one package; its number and package id are returned. */
  add: (
    lines: FakeOrderLineInput[],
    options?: { status?: string; orderNumber?: string }
  ) => FakeTrendyolPackage
  /** Moves `lineIds` to a new package of the same order; the old one is `UnPacked` if emptied. */
  split: (packageId: number, lineIds: number[]) => FakeTrendyolPackage
  setStatus: (packageId: number, status: string) => void
  cancel: (packageId: number) => void
  /** Some lines cancelled while the rest still ships (a part cancel, T-P7b O6). */
  cancelLines: (packageId: number, lineIds: number[]) => void
  /** The agreed carrier's tracking number given to the package (Trendyol makes it). */
  assignTracking: (packageId: number, trackingNumber: number) => void
  /** Moves the package's last change on (a write the fake took). */
  touch: (packageId: number) => void
}

let nextId = 3_000_000

const BUYER = {
  firstName: "Deneme",
  lastName: "Alıcı",
  address1: "Örnek Mah. Test Sk. No: 5",
  city: "İstanbul",
  district: "Kadıköy",
  postalCode: "34710",
  countryCode: "TR",
  phone: "05551112233",
}

const totalOf = (lines: FakeTrendyolLine[]) =>
  Math.round(
    lines
      .filter((line) => !/cancelled|unsupplied/i.test(line.orderLineItemStatusName))
      .reduce(
        (sum, line) => sum + (line.amount - line.discount - line.tyDiscount) * line.quantity,
        0
      ) * 100
  ) / 100

export function fakeTrendyolOrders(): FakeTrendyolOrders {
  const packages: FakeTrendyolPackage[] = []
  let clock = Date.now()
  const tick = () => {
    clock = Math.max(clock + 1, Date.now())
    return clock
  }
  const find = (id: number) => {
    const pkg = packages.find((each) => each.id === id)
    if (!pkg) {
      throw new Error(`fake trendyol: no package ${String(id)}`)
    }
    return pkg
  }
  const touch = (pkg: FakeTrendyolPackage) => {
    pkg.totalPrice = totalOf(pkg.lines)
    pkg.lastModifiedDate = tick()
  }
  return {
    packages,
    add: (inputs, options = {}) => {
      const status = options.status ?? "Created"
      const lines = inputs.map((input) => ({
        id: nextId++,
        barcode: input.barcode,
        merchantSku: input.barcode,
        productName: `Ürün ${input.barcode}`,
        quantity: input.quantity ?? 1,
        amount: input.amount,
        discount: input.discount ?? 0,
        tyDiscount: input.tyDiscount ?? 0,
        commission: 15,
        vatBaseAmount: 20,
        orderLineItemStatusName: status,
      }))
      const at = tick()
      const pkg: FakeTrendyolPackage = {
        id: nextId++,
        orderNumber: options.orderNumber ?? String(nextId++),
        status,
        shipmentPackageStatus: status,
        currencyCode: "TRY",
        totalPrice: totalOf(lines),
        orderDate: at,
        lastModifiedDate: at,
        agreedDeliveryDate: at + 2 * 24 * 60 * 60 * 1000,
        cargoTrackingNumber: null,
        cargoProviderName: "Trendyol Express Marketplace",
        commercial: false,
        shipmentAddress: { ...BUYER },
        invoiceAddress: { ...BUYER },
        customerEmail: "pf+deneme@trendyolmail.com",
        tcIdentityNumber: "11111111111",
        lines,
      }
      packages.push(pkg)
      return pkg
    },
    split: (packageId, lineIds) => {
      const old = find(packageId)
      const moved = old.lines.filter((line) => lineIds.includes(line.id))
      old.lines = old.lines.filter((line) => !lineIds.includes(line.id))
      const pkg: FakeTrendyolPackage = { ...old, id: nextId++, lines: moved }
      packages.push(pkg)
      if (old.lines.length === 0) {
        old.status = "UnPacked"
        old.shipmentPackageStatus = "UnPacked"
      }
      touch(old)
      // The new package changed last: it holds the lines now
      touch(pkg)
      return pkg
    },
    setStatus: (packageId, status) => {
      const pkg = find(packageId)
      pkg.status = status
      pkg.shipmentPackageStatus = status
      for (const line of pkg.lines) {
        line.orderLineItemStatusName = status
      }
      touch(pkg)
    },
    cancel: (packageId) => {
      const pkg = find(packageId)
      pkg.status = "Cancelled"
      pkg.shipmentPackageStatus = "Cancelled"
      for (const line of pkg.lines) {
        line.orderLineItemStatusName = "Cancelled"
      }
      pkg.lastModifiedDate = tick()
    },
    cancelLines: (packageId, lineIds) => {
      const pkg = find(packageId)
      for (const line of pkg.lines) {
        if (lineIds.includes(line.id)) {
          line.orderLineItemStatusName = "Cancelled"
        }
      }
      touch(pkg)
    },
    assignTracking: (packageId, trackingNumber) => {
      const pkg = find(packageId)
      pkg.cargoTrackingNumber = trackingNumber
      pkg.lastModifiedDate = tick()
    },
    touch: (packageId) => {
      find(packageId).lastModifiedDate = tick()
    },
  }
}

/** The packages' answer, or undefined when the request is not theirs. */
export function ordersAnswer(
  orders: FakeTrendyolOrders,
  method: string,
  url: URL,
  sellerId: string
): { status: number; body: unknown } | undefined {
  if (method !== "GET" || url.pathname !== `/integration/order/sellers/${sellerId}/orders`) {
    return undefined
  }
  const query = url.searchParams
  const number = query.get("orderNumber")
  const start = Number(query.get("startDate") ?? 0)
  const end = Number(query.get("endDate") ?? Number.MAX_SAFE_INTEGER)
  const size = Math.min(200, Number(query.get("size") ?? 50))
  const page = Number(query.get("page") ?? 0)
  const matching = orders.packages
    .filter((pkg) =>
      number !== null
        ? pkg.orderNumber === number
        : pkg.lastModifiedDate >= start && pkg.lastModifiedDate <= end
    )
    .sort((a, b) => a.lastModifiedDate - b.lastModifiedDate)
  return {
    status: 200,
    body: {
      page,
      size,
      totalElements: matching.length,
      totalPages: Math.ceil(matching.length / size),
      content: matching.slice(page * size, (page + 1) * size),
    },
  }
}
