import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { PresetCard as Preset } from "./api"
import { presetFamilies } from "./families"
import { preset } from "./gallery.fixtures"
import { PresetCard } from "./preset-card"

const TEZGAH = [
  preset("tezgah", {
    family: "tezgah",
    swatch: "Lacivert ve çelik",
    name: "Tezgâh",
    description: "Lacivert zemin",
    live: 1,
  }),
  preset("tezgah-gece", {
    family: "tezgah",
    swatch: "Gece",
    name: "Tezgâh · Gece",
    description: "Koyu zemin",
    tone: "dark",
    version: 2,
    in_draft: 1,
  }),
]

function card(members: Preset[]) {
  const [family] = presetFamilies(members)
  if (!family) {
    throw new Error("no family")
  }
  const onPreview = vi.fn()
  render(<PresetCard family={family} onPreview={onPreview} />)
  return { onPreview, article: screen.getByRole("article", { name: "Tezgâh" }) }
}

describe("PresetCard", () => {
  it("shows a family once, as its own look: no colour sets to pick (owner, 2026-12-12)", () => {
    const { article } = card(TEZGAH)

    expect(within(article).queryByRole("radiogroup")).toBeNull()
    expect(within(article).getByText("Lacivert zemin")).toBeVisible()
    expect(within(article).queryByText("Koyu zemin")).toBeNull()
    // One state for the family: live wins; a colour set behind a newer version says so
    expect(within(article).getByText("Yayında")).toBeVisible()
    expect(within(article).queryByText("Taslakta")).toBeNull()
    expect(within(article).getByText("Yeni sürüm var")).toBeVisible()
  })

  it("opens its own look up close from the picture: apply is there", async () => {
    const user = userEvent.setup()
    const { article, onPreview } = card(TEZGAH)

    await user.click(within(article).getByRole("button", { name: "‘Tezgâh’ görünümünü önizle" }))
    expect(onPreview).toHaveBeenCalledWith(expect.objectContaining({ code: "tezgah" }))
    expect(within(article).getAllByRole("button")).toHaveLength(1)
  })

  it("draws a look with no state quietly", () => {
    render(
      <PresetCard
        family={{ key: "general/sade", name: "Sade", members: [preset("sade")] }}
        onPreview={vi.fn()}
      />
    )

    const article = screen.getByRole("article", { name: "Sade" })
    expect(within(article).queryByText("Yayında")).toBeNull()
    expect(within(article).queryByText("Taslakta")).toBeNull()
  })
})
