import { act, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import {
  CP_APPEARANCE_DEFAULTS,
  CP_SIDEBAR_MODES,
  CP_THEME_DENSITIES,
  CP_THEME_MODES,
  CP_THEME_RADII,
  CP_THEME_SIDEBARS,
  CP_THEME_SURFACES,
} from "@qticaret/types/control-plane"
import {
  SIDEBAR_MODES,
  THEME_DENSITIES,
  THEME_MODES,
  THEME_RADII,
  THEME_SIDEBARS,
  THEME_SURFACES,
} from "@qticaret/types"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { AuthShell } from "@/features/auth/components/auth-shell"
import { ColorModeCard } from "@/features/account/components/color-mode-card"
import { setPersonalMode, setPlatformAppearance } from "@/lib/theme"
import { stubApi } from "@/test/api"
import type { Answer, Sent } from "@/test/api"
import { memberAs, renderAs } from "@/test/member"
import { AppearanceSync } from "./components/appearance-sync"
import { BrandMark } from "./components/brand-mark"
import { AppearanceForm } from "./components/appearance-form"
import { logoFor } from "./shown"

// jsdom has no `matchMedia`; the system is light here
Object.defineProperty(window, "matchMedia", {
  configurable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }),
})

const LOGO = "cpimg_01LOGO"
const ICON = "cpimg_01ICON"

const saved = (fields: Partial<typeof CP_APPEARANCE_DEFAULTS> = {}) => ({
  appearance: { ...CP_APPEARANCE_DEFAULTS, ...fields },
  updated_at: null,
  updated_by: null,
})

afterEach(() => {
  vi.unstubAllGlobals()
  act(() => {
    setPersonalMode(null)
    setPlatformAppearance(CP_APPEARANCE_DEFAULTS)
  })
})

describe("the control plane's look (adr/0061 Ek 2026-12-10)", () => {
  it("offers the shop panel's choices, no more and no fewer", () => {
    expect(CP_THEME_RADII).toEqual(THEME_RADII)
    expect(CP_THEME_DENSITIES).toEqual(THEME_DENSITIES)
    expect(CP_THEME_MODES).toEqual(THEME_MODES)
    expect(CP_THEME_SIDEBARS).toEqual(THEME_SIDEBARS)
    expect(CP_SIDEBAR_MODES).toEqual(SIDEBAR_MODES)
    expect(CP_THEME_SURFACES).toEqual(THEME_SURFACES)
  })

  it("lets the owner change a colour and save every field, repainting the panel as they go", async () => {
    const sent = stubApi((call: Sent): Answer => {
      const body = call.body as Record<string, unknown>
      return { status: 200, body: saved(body) }
    })
    renderAs(<AppearanceForm saved={CP_APPEARANCE_DEFAULTS} canEdit />, "owner")

    await userEvent.click(screen.getByRole("button", { name: "Deniz yeşili" }))
    // The preview: the whole document follows before it is saved
    expect(document.documentElement.style.getPropertyValue("--primary")).not.toBe("")
    const menuGround = screen.getByRole("radiogroup", { name: "Menü zemini" })
    await userEvent.click(within(menuGround).getByRole("radio", { name: "Marka" }))
    await userEvent.click(screen.getByRole("button", { name: "Kaydet" }))

    await waitFor(() => {
      expect(sent.find((call) => call.method === "POST")).toBeDefined()
    })
    expect(sent.find((call) => call.method === "POST")).toMatchObject({
      path: "/admin/cp/appearance",
      body: { ...CP_APPEARANCE_DEFAULTS, brand_color: "#0f766e", sidebar: "brand" },
    })
  })

  it("shows everyone else the look without letting them change it", () => {
    renderAs(<AppearanceForm saved={CP_APPEARANCE_DEFAULTS} canEdit={false} />, "readonly")
    expect(screen.getByText("Görünümü yalnız sahip değiştirebilir.")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Kaydet" })).toBeNull()
    expect(screen.getByLabelText("Marka rengi", { selector: "input#brand-color" })).toBeDisabled()
    expect(screen.getAllByRole("button", { name: "Yükle" })[0]).toBeDisabled()
  })

  it("uploads a logo as its bytes and names it in the form", async () => {
    const sent = stubApi((call: Sent): Answer => {
      if (call.path === "/admin/cp/appearance/uploads/logo_light") {
        return {
          status: 201,
          body: {
            image: { id: LOGO, kind: "logo_light", mime_type: "image/png", width: 300, height: 80 },
          },
        }
      }
      return { status: 200, body: saved(call.body as Record<string, unknown>) }
    })
    renderAs(<AppearanceForm saved={CP_APPEARANCE_DEFAULTS} canEdit />, "owner")

    const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "logo.png", {
      type: "image/png",
    })
    await userEvent.upload(screen.getByLabelText("Açık zemin logosu"), file)

    expect(await screen.findByRole("img", { name: "Açık zemin logosu" })).toHaveAttribute(
      "src",
      `/admin/cp/appearance/images/${LOGO}`
    )
    await userEvent.click(screen.getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(
        sent.find((call) => call.method === "POST" && call.path === "/admin/cp/appearance")?.body
      ).toMatchObject({
        logo_light_id: LOGO,
      })
    })
  })
})

describe("the sign-in pages and the tab", () => {
  it('show the platform\'s logo and icon, read without a session, and keep "Üst panel"', async () => {
    stubApi((call: Sent): Answer => {
      if (call.path === "/admin/cp/appearance/public") {
        return {
          status: 200,
          body: { appearance: { ...CP_APPEARANCE_DEFAULTS, logo_dark_id: LOGO, favicon_id: ICON } },
        }
      }
      return { status: 401, body: { type: "unauthorized", message: "cp.session_required" } }
    })
    renderAs(
      <>
        <AppearanceSync />
        <AuthShell>
          <p>form</p>
        </AuthShell>
      </>,
      "owner"
    )

    // The sign-in page's ground is the menu's (dark by default): the dark logo
    expect(await screen.findByRole("img", { name: "Quant Ticaret" })).toHaveAttribute(
      "src",
      `/admin/cp/appearance/images/${LOGO}`
    )
    expect(screen.getAllByText("Üst panel").length).toBeGreaterThan(0)
    expect(document.getElementById("cp-favicon")).toHaveAttribute(
      "href",
      `/admin/cp/appearance/images/${ICON}`
    )
  })

  it("paints nothing from an answer that does not parse (an outside address, a bad colour)", async () => {
    const sent = stubApi(() => ({
      status: 200,
      body: {
        appearance: {
          ...CP_APPEARANCE_DEFAULTS,
          brand_color: "red;}",
          favicon_id: "https://elsewhere.example/icon.png",
        },
      },
    }))
    renderAs(<AppearanceSync />, "owner")
    await waitFor(() => {
      expect(sent.length).toBeGreaterThan(0)
    })
    expect(document.getElementById("cp-favicon")).toBeNull()
  })

  it("chooses the logo for the menu's ground, either standing in for the other", () => {
    const look = { ...CP_APPEARANCE_DEFAULTS, mode: "light" as const }
    const urls = (fields: Partial<typeof CP_APPEARANCE_DEFAULTS>) => {
      const all = { ...look, ...fields }
      return logoFor({
        ...all,
        logo_light_url: all.logo_light_id ? `L:${all.logo_light_id}` : null,
        logo_dark_url: all.logo_dark_id ? `D:${all.logo_dark_id}` : null,
        favicon_url: null,
        button: "ink",
      })
    }
    expect(urls({ sidebar: "dark", logo_light_id: "a", logo_dark_id: "b" })).toBe("D:b")
    expect(urls({ sidebar: "light", logo_light_id: "a", logo_dark_id: "b" })).toBe("L:a")
    expect(urls({ sidebar: "light", logo_dark_id: "b" })).toBe("D:b")
    expect(urls({ sidebar: "brand" })).toBeNull()
  })

  it("folds the menu's mark to the tab icon, else to the letter", () => {
    const icon = (root: HTMLElement) => root.querySelector('[data-brand="icon"]')
    const letter = (root: HTMLElement) => root.querySelector('[data-brand="letter"]')
    act(() => {
      setPlatformAppearance({
        ...CP_APPEARANCE_DEFAULTS,
        logo_dark_id: "cpimg_01LOGO",
        favicon_id: "cpimg_01ICON",
      })
    })
    const { container, unmount } = renderAs(<BrandMark folds />, "owner")
    expect(icon(container)).toHaveAttribute("src", "/admin/cp/appearance/images/cpimg_01ICON")
    expect(icon(container)).toHaveClass("hidden", "group-data-[collapsible=icon]:block")
    expect(letter(container)).toHaveClass("hidden")
    expect(letter(container)).not.toHaveClass("group-data-[collapsible=icon]:flex")
    unmount()

    act(() => {
      setPlatformAppearance({ ...CP_APPEARANCE_DEFAULTS, logo_dark_id: "cpimg_01LOGO" })
    })
    const folded = renderAs(<BrandMark folds />, "owner").container
    expect(icon(folded)).toBeNull()
    expect(letter(folded)).toHaveClass("hidden", "group-data-[collapsible=icon]:flex")
  })
})

describe("a member's own light or dark", () => {
  it("is saved with their account and painted over the platform's", async () => {
    const sent = stubApi(() => ({ status: 200, body: { color_mode: "dark" } }))
    renderAs(<ColorModeCard me={memberAs("readonly")} />, "readonly")

    expect(screen.getByRole("radio", { name: "Varsayılan" })).toHaveAttribute(
      "aria-checked",
      "true"
    )
    await userEvent.click(screen.getByRole("radio", { name: "Koyu" }))

    await waitFor(() => {
      expect(document.documentElement.classList.contains("dark")).toBe(true)
    })
    expect(sent[0]).toMatchObject({
      method: "POST",
      path: "/admin/cp/me/preferences",
      body: { color_mode: "dark" },
    })
  })

  it("follows the platform's default until they pick one", () => {
    act(() => {
      setPlatformAppearance({ ...CP_APPEARANCE_DEFAULTS, mode: "dark" })
    })
    expect(document.documentElement.classList.contains("dark")).toBe(true)
    act(() => {
      setPersonalMode("light")
    })
    expect(document.documentElement.classList.contains("dark")).toBe(false)
  })
})
