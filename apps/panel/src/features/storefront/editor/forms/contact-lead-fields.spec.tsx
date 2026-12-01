import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { ContactSection } from "@/features/storefront/api/layout"
import { servicesOf } from "./contact-lead"
import { ContactLeadFields } from "./contact-lead-fields"

const section = (more: Partial<ContactSection> = {}): ContactSection =>
  ({
    id: "iletisim01",
    type: "contact",
    body: { type: "doc", content: [] },
    form: "on",
    imprint: "on",
    ...more,
  }) as ContactSection

/** The contact section's form type (lead forms, 2026-12-01). */
describe("ContactLeadFields", () => {
  it("reads a quote's services one a line, blanks and extras left out", () => {
    expect(servicesOf(" Kurulum \n\n  Tema   tasarımı\n")).toEqual(["Kurulum", "Tema tasarımı"])
    expect(
      servicesOf(Array.from({ length: 14 }, (_, at) => `H${String(at)}`).join("\n"))
    ).toHaveLength(12)
  })

  it("shows the message form's type, and no services, for a section saved before", () => {
    render(<ContactLeadFields section={section()} onChange={vi.fn()} />)
    expect(screen.getByText("Form türü")).toBeInTheDocument()
    expect(screen.getByText("Mesaj (iletişim formu)")).toBeInTheDocument()
    expect(screen.queryByLabelText(/Hizmet seçenekleri/)).not.toBeInTheDocument()
  })

  it("writes a quote's services as typed, none when emptied", () => {
    const onChange = vi.fn()
    render(<ContactLeadFields section={section({ purpose: "quote" })} onChange={onChange} />)
    const box = screen.getByLabelText(/Hizmet seçenekleri/)
    fireEvent.change(box, { target: { value: "Kurulum\nTasarım" } })
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ purpose: "quote", services: ["Kurulum", "Tasarım"] }),
      "services"
    )
    fireEvent.change(box, { target: { value: "" } })
    expect(onChange.mock.calls.at(-1)?.[0]).not.toHaveProperty("services")
  })
})
