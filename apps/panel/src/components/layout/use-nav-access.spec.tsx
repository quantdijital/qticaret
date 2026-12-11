import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"
import { staff } from "@/features/bulk-messages/bulk-messages.fixtures"
import { STAFF_KEY } from "@/features/auth/api/staff"
import { featuresQuery } from "@/features/settings/api/features"
import { navItem } from "./navigation"
import { useNavAccess } from "./use-nav-access"

vi.mock("@/lib/sdk", () => ({
  sdk: { client: { fetch: vi.fn(() => new Promise(() => undefined)) } },
}))

function accessFor({ role, flag }: { role?: "owner" | "operations"; flag?: boolean }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  if (role) {
    client.setQueryData(STAFF_KEY, staff(role))
  }
  if (flag !== undefined) {
    client.setQueryData(featuresQuery().queryKey, [
      { key: "marketing.campaigns", default: false, owner: "tenant", enabled: flag },
    ])
  }
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  return renderHook(() => useNavAccess(), { wrapper }).result.current
}

describe("the menu's items behind a flag and a capability", () => {
  it("offers Sohbet to the owner with the AI chat off, to anyone else only once it is on", () => {
    const chat = navItem("chat")
    const client = (role: "owner" | "operations", flag: boolean | undefined) => {
      const query = new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: Infinity } },
      })
      query.setQueryData(STAFF_KEY, staff(role))
      if (flag !== undefined) {
        query.setQueryData(featuresQuery().queryKey, [
          { key: "ai.assistant", default: false, owner: "tenant", enabled: flag },
        ])
      }
      const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={query}>{children}</QueryClientProvider>
      )
      return renderHook(() => useNavAccess(), { wrapper }).result.current
    }
    expect(client("owner", false)(chat)).toBe(true)
    expect(client("operations", false)(chat)).toBe(false)
    expect(client("operations", true)(chat)).toBe(true)
    // The flags unread: nothing offered on a guess
    expect(client("owner", undefined)(chat)).toBe(false)
  })

  const bulk = navItem("bulkMessages")

  it("offers Toplu mesaj to the owner while the shop has it on", () => {
    expect(accessFor({ role: "owner", flag: true })(bulk)).toBe(true)
  })

  it("hides it while off, from a role without the capability, and while unknown", () => {
    expect(accessFor({ role: "owner", flag: false })(bulk)).toBe(false)
    expect(accessFor({ role: "operations", flag: true })(bulk)).toBe(false)
    expect(accessFor({})(bulk)).toBe(false)
  })

  it("offers Ödeme bağlantıları while its flag is on, to the roles that make links", () => {
    const links = navItem("paymentLinks")
    const client = (role: "owner" | "operations", flag: boolean) => {
      const query = new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: Infinity } },
      })
      query.setQueryData(STAFF_KEY, staff(role))
      query.setQueryData(featuresQuery().queryKey, [
        { key: "orders.payment_links", default: false, owner: "tenant", enabled: flag },
      ])
      const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={query}>{children}</QueryClientProvider>
      )
      return renderHook(() => useNavAccess(), { wrapper }).result.current
    }
    expect(client("owner", true)(links)).toBe(true)
    // Operations make links too, without a discount (adr/0051 soru 1)
    expect(client("operations", true)(links)).toBe(true)
    expect(client("owner", false)(links)).toBe(false)
  })

  it("offers Koleksiyonlar to every role while collections are on, none while off", () => {
    const collections = navItem("collections")
    const client = (role: "owner" | "operations", flag: boolean) => {
      const query = new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: Infinity } },
      })
      query.setQueryData(STAFF_KEY, staff(role))
      query.setQueryData(featuresQuery().queryKey, [
        { key: "catalog.collections", default: true, owner: "tenant", enabled: flag },
      ])
      const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={query}>{children}</QueryClientProvider>
      )
      return renderHook(() => useNavAccess(), { wrapper }).result.current
    }
    expect(collections).toMatchObject({ to: "/collections", feature: "catalog.collections" })
    expect(client("owner", true)(collections)).toBe(true)
    expect(client("operations", true)(collections)).toBe(true)
    expect(client("owner", false)(collections)).toBe(false)
  })

  it("offers Toptancılar to owner and admin only while the shop sells wholesale", () => {
    const wholesale = navItem("wholesale")
    const client = (role: "owner" | "operations", flag: boolean) => {
      const query = new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: Infinity } },
      })
      query.setQueryData(STAFF_KEY, staff(role))
      query.setQueryData(featuresQuery().queryKey, [
        { key: "customers.wholesale", default: false, owner: "tenant", enabled: flag },
      ])
      const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={query}>{children}</QueryClientProvider>
      )
      return renderHook(() => useNavAccess(), { wrapper }).result.current
    }
    expect(client("owner", true)(wholesale)).toBe(true)
    expect(client("owner", false)(wholesale)).toBe(false)
    expect(client("operations", true)(wholesale)).toBe(false)
    expect(accessFor({})(wholesale)).toBe(false)
  })

  it("offers Görünümler to the owner alone (2026-11-23)", () => {
    const looks = navItem("looks")
    expect(looks).toMatchObject({ to: "/storefront/looks", needs: "looks" })
    const as = (role: "owner" | "admin" | "operations") => {
      const query = new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: Infinity } },
      })
      // An admin: everything the owner has but the owner's own, the looks among them
      const me = staff(role === "admin" ? "owner" : role)
      query.setQueryData(
        STAFF_KEY,
        role === "admin" ? { ...me, role, can: { ...me.can, looks: false } } : me
      )
      const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={query}>{children}</QueryClientProvider>
      )
      return renderHook(() => useNavAccess(), { wrapper }).result.current
    }
    expect(as("owner")(looks)).toBe(true)
    expect(as("admin")(looks)).toBe(false)
    expect(as("operations")(looks)).toBe(false)
    expect(accessFor({})(looks)).toBe(false)
    // The theme editor stays every role's
    expect(as("admin")(navItem("themeEditor"))).toBe(true)
  })

  it("leaves items with neither alone", () => {
    expect(accessFor({})(navItem("promotions"))).toBe(true)
  })
})

describe("the pages under an item (the owner, 2026-12-11)", () => {
  it("keep the gates their section's own tabs have", () => {
    expect(navItem("paymentLinks")).toMatchObject({
      feature: "orders.payment_links",
      needs: "paymentLinks",
    })
    expect(navItem("customers.abandonedCarts")).toMatchObject({ needs: "abandonedCarts" })
    expect(navItem("customers.travelers")).toMatchObject({ needs: "travelerRequests" })
    expect(navItem("customers.marketplaceBuyers")).toMatchObject({ needs: "travelerRequests" })
    expect(navItem("promotions.giftCards")).toMatchObject({ feature: "promotions.gift_cards" })
  })

  it("offers a gated page only to a role that may", () => {
    const carts = navItem("customers.abandonedCarts")
    const query = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    })
    const me = staff("owner")
    query.setQueryData(STAFF_KEY, { ...me, can: { ...me.can, abandonedCarts: false } })
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={query}>{children}</QueryClientProvider>
    )
    const refused = renderHook(() => useNavAccess(), { wrapper }).result.current
    expect(refused(carts)).toBe(false)
    expect(accessFor({ role: "owner" })(carts)).toBe(true)
    // The list of the customers itself is every role's
    expect(refused(navItem("customers.all"))).toBe(true)
  })
})
