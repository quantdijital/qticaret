import { screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { SidebarProvider } from "@qticaret/admin-ui/ui/sidebar"
import "@/lib/i18n"
import { SupportUnreadBadge } from "@/features/support/components/unread-badge"
import { stubApi } from "@/test/api"
import { renderWithQuery } from "@/test/api"

const badge = () =>
  renderWithQuery(
    <SidebarProvider>
      <SupportUnreadBadge />
    </SidebarProvider>
  )

describe("the menu's support count", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("shows the unread requests from the summary", async () => {
    const sent = stubApi(() => ({ status: 200, body: { unread: 3, waiting: 5 } }))
    badge()
    expect(await screen.findByText("3")).toBeInTheDocument()
    expect(screen.getByText("3 okunmamış talep")).toBeInTheDocument()
    expect(sent[0]?.path).toBe("/admin/cp/support-requests/summary")
  })

  it("caps a long count and shows nothing at zero", async () => {
    stubApi(() => ({ status: 200, body: { unread: 140, waiting: 140 } }))
    const { unmount } = badge()
    expect(await screen.findByText("99+")).toBeInTheDocument()
    unmount()
    stubApi(() => ({ status: 200, body: { unread: 0, waiting: 2 } }))
    const { container } = badge()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(container.querySelector("[data-sidebar='menu-badge']")).toBeNull()
  })
})
