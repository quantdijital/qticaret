import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import "@/lib/i18n"
import { ShopIdentity } from "./shop-identity"

describe("ShopIdentity", () => {
  it("shows the shop's name, code and panel host, never the full address", () => {
    render(
      <ShopIdentity
        shop={{
          code: "kesk1n",
          name: "Keskin Bıçak",
          panel_url: "https://panel.keskin.example/app",
        }}
      />
    )

    expect(screen.getByText("Keskin Bıçak")).toBeInTheDocument()
    expect(screen.getByText("kesk1n")).toHaveClass("font-mono")
    expect(screen.getByText(/Mağaza kodu/)).toBeInTheDocument()
    expect(screen.getByText("panel.keskin.example")).toHaveClass("font-mono")
    expect(screen.queryByText(/\/app/)).not.toBeInTheDocument()
  })
})
