import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { SidebarProvider } from "@qticaret/admin-ui/ui/sidebar"
import { NavUser } from "./nav-user"

const staff = vi.hoisted(() => ({ current: { role: "owner", can: { settings: true } } }))

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  Link: ({ to, children, ...rest }: { to: string; children: ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}))
vi.mock("@/features/auth/api/me", () => ({
  useCurrentUser: () => ({ first_name: "Deniz", last_name: "Yılmaz", email: "deniz@example.com" }),
  useLogout: () => ({ mutate: vi.fn() }),
}))
vi.mock("@/features/auth/api/staff", () => ({ useStaff: () => staff.current }))

function renderUser() {
  render(
    <SidebarProvider>
      <NavUser />
    </SidebarProvider>
  )
}

describe("the account at the menu's foot", () => {
  beforeEach(() => {
    staff.current = { role: "owner", can: { settings: true } }
  })

  it("shows who is signed in and their role", () => {
    renderUser()
    const card = screen.getByRole("button", { name: "Hesap" })
    expect(card).toHaveTextContent("Deniz Yılmaz")
    expect(card).toHaveTextContent("DY")
    expect(card).toHaveTextContent("Sahip")
  })

  it("offers the store settings, opening the page that lists every setting", async () => {
    renderUser()
    await userEvent.click(screen.getByRole("button", { name: "Hesap" }))

    expect(await screen.findByRole("menuitem", { name: "Mağaza ayarları" })).toHaveAttribute(
      "href",
      "/settings"
    )
    expect(screen.getByRole("menuitem", { name: "Güvenlik" })).toHaveAttribute(
      "href",
      "/settings/security"
    )
    expect(screen.getByRole("menuitem", { name: "Çıkış yap" })).toBeInTheDocument()
  })

  it("leaves the store settings out for a role that may not change them", async () => {
    staff.current = { role: "readonly", can: { settings: false } }
    renderUser()
    await userEvent.click(screen.getByRole("button", { name: "Hesap" }))

    expect(await screen.findByRole("menuitem", { name: "Güvenlik" })).toBeInTheDocument()
    expect(screen.queryByRole("menuitem", { name: "Mağaza ayarları" })).toBeNull()
  })
})
