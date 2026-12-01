import { QueryClientProvider } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { TooltipProvider } from "@qticaret/admin-ui/ui/tooltip"
import { useEffect } from "react"
import { useForm } from "react-hook-form"
import type { UseFormReturn } from "react-hook-form"
import { describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { campaign, clientWith } from "@/features/bulk-messages/bulk-messages.fixtures"
import { EmailContent } from "@/features/bulk-messages/editor/email-content"
import { valuesOf } from "@/features/bulk-messages/form"
import type { EditorValues } from "@/features/bulk-messages/form"
import { isDesign } from "./model"

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: vi.fn() } } }))

const held: { form: UseFormReturn<EditorValues> | null } = { form: null }

function Harness() {
  const own = useForm<EditorValues>({ defaultValues: valuesOf(campaign()) })
  useEffect(() => {
    held.form = own
  }, [own])
  return <EmailContent form={own} />
}

describe("the starter layouts (docs/27 M3)", () => {
  it("replaces a written body with the picked layout, warning first", async () => {
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={clientWith()}>
        <TooltipProvider>
          <Harness />
        </TooltipProvider>
      </QueryClientProvider>
    )
    await user.click(screen.getByRole("button", { name: "Hazır düzenle başla" }))
    const dialog = await screen.findByRole("dialog", { name: "Hazır düzenler" })
    expect(within(dialog).getByRole("alert")).toHaveTextContent("mevcut içeriğin yerini alır")
    await user.click(within(dialog).getByRole("button", { name: /İndirim kuponu/ }))

    const body = held.form?.getValues("body")
    expect(isDesign(body)).toBe(true)
    if (!isDesign(body)) {
      return
    }
    expect(body.blocks.map((block) => block.kind)).toEqual([
      "header",
      "heading",
      "text",
      "coupon",
      "button",
      "footer",
    ])
    expect(body.blocks[3]).toMatchObject({ promotion_id: null, title: "İndirim kodunuz" })
    expect(held.form?.getFieldState("body").isDirty).toBe(true)

    // The block editor takes the body's place; the button now offers another layout
    expect(await screen.findByRole("group", { name: "E-posta tuvali" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Başka düzen seç" })).toBeInTheDocument()
  })

  it("closes without a change on Vazgeç", async () => {
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={clientWith()}>
        <TooltipProvider>
          <Harness />
        </TooltipProvider>
      </QueryClientProvider>
    )
    await user.click(screen.getByRole("button", { name: "Hazır düzenle başla" }))
    const dialog = await screen.findByRole("dialog")
    await user.click(within(dialog).getByRole("button", { name: "Vazgeç" }))
    expect(isDesign(held.form?.getValues("body"))).toBe(false)
  })
})
