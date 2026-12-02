import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"
import { DEFAULT_STORE_NAME } from "@/features/dashboard/setup-steps"
import { storeQuery, useStoreName } from "./store"

vi.mock("@/lib/sdk", () => ({ sdk: { admin: { store: { list: vi.fn() } } } }))

function nameOf(name: string): string | undefined {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  // Only the fields the hook reads
  client.setQueryData(storeQuery().queryKey, { id: "store_1", name } as never)
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  return renderHook(() => useStoreName(), { wrapper }).result.current
}

describe("useStoreName", () => {
  it("gives the shop's own name, trimmed", () => {
    expect(nameOf("  Örnek Bıçak ")).toBe("Örnek Bıçak")
  })

  it("gives none for an empty name or the engine's placeholder, so the panel's own name shows", () => {
    expect(nameOf("  ")).toBeUndefined()
    expect(nameOf(DEFAULT_STORE_NAME)).toBeUndefined()
  })
})
