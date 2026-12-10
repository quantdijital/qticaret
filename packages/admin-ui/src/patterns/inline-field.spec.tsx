import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { describe, expect, it, vi } from "vitest"
import { Input } from "../ui/input"
import { InlineConfirm } from "./inline-confirm"
import { InlineField } from "./inline-field"
import { ReasonedInlineField } from "./reason-fields"

function Days({ onSave }: { onSave: (days: string) => void }) {
  const [value, setValue] = useState("7")
  const [draft, setDraft] = useState(value)
  return (
    <InlineField
      label="Ek süre"
      value={`${value} gün`}
      saveLabel="Ek süreyi kaydet"
      canSave={draft !== value}
      saving={false}
      onOpen={() => {
        setDraft(value)
      }}
      onSave={(close) => {
        onSave(draft)
        setValue(draft)
        close()
      }}
    >
      <Input
        aria-label="Gün"
        placeholder="14"
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value)
        }}
      />
    </InlineField>
  )
}

describe("InlineField", () => {
  it("opens in place with the focus in its field, saves with a named button, gives the focus back", async () => {
    const saved = vi.fn()
    render(<Days onSave={saved} />)

    expect(screen.getByText("7 gün")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Ek süre değiştir" }))
    const field = screen.getByLabelText("Gün")
    expect(field).toHaveFocus()
    // Nothing changed yet: nothing to save
    expect(screen.getByRole("button", { name: "Ek süreyi kaydet" })).toBeDisabled()
    await userEvent.clear(field)
    await userEvent.type(field, "21")
    await userEvent.click(screen.getByRole("button", { name: "Ek süreyi kaydet" }))

    expect(saved).toHaveBeenCalledWith("21")
    expect(screen.getByText("21 gün")).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Ek süre değiştir" })).toHaveFocus()
    })
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("puts the value back on Escape", async () => {
    const saved = vi.fn()
    render(<Days onSave={saved} />)

    await userEvent.click(screen.getByRole("button", { name: "Ek süre değiştir" }))
    await userEvent.type(screen.getByLabelText("Gün"), "9")
    await userEvent.keyboard("{Escape}")

    expect(screen.queryByLabelText("Gün")).toBeNull()
    expect(screen.getByText("7 gün")).toBeInTheDocument()
    expect(saved).not.toHaveBeenCalled()
  })

  it("shows no button to a reader", () => {
    render(
      <InlineField
        label="Paket"
        value="Profesyonel"
        editable={false}
        saveLabel="Paketi değiştir"
        canSave={false}
        saving={false}
        onSave={vi.fn()}
      >
        <span />
      </InlineField>
    )
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("waits for a reason long enough when the change goes on the record", async () => {
    function Reasoned() {
      const [reason, setReason] = useState({ reason: "", until: "" })
      return (
        <ReasonedInlineField
          label="Ürün sayısı"
          value="500"
          saveLabel="İstisnayı kaydet"
          saving={false}
          ready
          today="2026-12-10"
          withUntil
          reason={reason}
          onReason={setReason}
          reasonPlaceholder="Kampanya dönemi için"
          onSave={vi.fn()}
        >
          <span />
        </ReasonedInlineField>
      )
    }
    render(<Reasoned />)

    await userEvent.click(screen.getByRole("button", { name: "Ürün sayısı değiştir" }))
    const save = screen.getByRole("button", { name: "İstisnayı kaydet" })
    expect(save).toBeDisabled()
    await userEvent.type(screen.getByLabelText("Gerekçe"), "Kampanya")
    expect(save).toBeEnabled()
    expect(screen.getByLabelText("Bitiş günü")).toHaveAttribute("min", "2026-12-10")
  })
})

describe("InlineConfirm", () => {
  it("asks for the reason in place, names the act and leaves on Escape", async () => {
    const confirm = vi.fn()
    const cancel = vi.fn()
    render(
      <InlineConfirm
        title="My L'arte askıya alınıyor"
        text="Vitrin ve panel kapanır."
        reasonPlaceholder="Ödeme 30 gün gecikti"
        confirmLabel="Askıya al"
        onConfirm={confirm}
        onCancel={cancel}
      />
    )

    const region = screen.getByRole("region", { name: "My L'arte askıya alınıyor" })
    expect(region).toBeInTheDocument()
    const reason = screen.getByLabelText("Gerekçe")
    await waitFor(() => {
      expect(reason).toHaveFocus()
    })
    expect(screen.getByRole("button", { name: "Askıya al" })).toBeDisabled()
    await userEvent.type(reason, "Ödeme gecikti")
    await userEvent.click(screen.getByRole("button", { name: "Askıya al" }))
    expect(confirm).toHaveBeenCalledWith("Ödeme gecikti")

    await userEvent.keyboard("{Escape}")
    expect(cancel).toHaveBeenCalled()
  })
})
