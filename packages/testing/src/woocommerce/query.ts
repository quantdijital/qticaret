/**
 * The list filters a WooCommerce move asks for, as WooCommerce answers
 * them (REST v3): `orders` by `status` (`any` leaves out the trash),
 * `after` (placed after) and `modified_after` (changed after), read as
 * GMT; `customers` by `role` (WooCommerce's default is `customer`; `all`
 * takes every account); `products` by `include`; `orderby=id` with
 * `order=asc|desc`. Anything else keeps the stored order.
 */

type Item = Record<string, unknown>

// An order's notes and refunds: an empty list for an order that has none
export const SUB_LIST = /^orders\/\d+\/(notes|refunds)$/

const time = (value: unknown): number =>
  typeof value === "string" ? Date.parse(value.endsWith("Z") ? value : `${value}Z`) : Number.NaN

export function filtered(route: string, list: readonly Item[], query: Record<string, string>) {
  let items = [...list]
  if (route === "orders") {
    const status = query["status"] ?? "any"
    items = items.filter((item) =>
      status === "any"
        ? item["status"] !== "trash"
        : status.split(",").includes(String(item["status"]))
    )
    const after = query["after"] ? time(query["after"]) : null
    const modified = query["modified_after"] ? time(query["modified_after"]) : null
    if (after !== null) {
      items = items.filter((item) => time(item["date_created_gmt"]) > after)
    }
    if (modified !== null) {
      items = items.filter((item) => time(item["date_modified_gmt"]) > modified)
    }
  }
  if (route === "customers") {
    const role = query["role"] ?? "customer"
    items = role === "all" ? items : items.filter((item) => item["role"] === role)
  }
  if (query["include"]) {
    const ids = new Set(query["include"].split(",").map(Number))
    items = items.filter((item) => ids.has(Number(item["id"])))
  }
  if (query["orderby"] === "id") {
    const sign = query["order"] === "desc" ? -1 : 1
    items.sort((a, b) => sign * (Number(a["id"]) - Number(b["id"])))
  }
  return items
}
