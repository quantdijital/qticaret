import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { ChatComposer } from "../components/chat-composer"

/** Words put in the box from elsewhere ("Yeniden iste", a card's edit), unsent. */

describe("words handed to the box", () => {
  it("fill it without sending, and the same words handed again fill it again", async () => {
    const onSend = vi.fn()
    const { rerender } = render(
      <ChatComposer waiting={false} onSend={onSend} focusKey="c1" prefill={{ text: "Zam yap" }} />
    )
    const box = screen.getByRole("textbox")
    expect(box).toHaveValue("Zam yap")
    expect(box).toHaveFocus()
    await userEvent.clear(box)
    rerender(
      <ChatComposer waiting={false} onSend={onSend} focusKey="c1" prefill={{ text: "Zam yap" }} />
    )
    expect(box).toHaveValue("Zam yap")
    expect(onSend).not.toHaveBeenCalled()
  })
})
