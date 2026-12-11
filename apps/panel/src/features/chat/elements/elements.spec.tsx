import { act, render, renderHook, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { useHistoryOpen } from "../use-history-open"
import { ChainOfThought, ChainOfThoughtLive } from "./chain-of-thought"
import { Message, MessageAction, MessageBubble } from "./message"
import {
  PromptInput,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
} from "./prompt-input"
import { Suggestion, Suggestions } from "./suggestion"

describe("the steps of a turn", () => {
  it("while it runs: the steps done listed, the current one said as status", () => {
    render(<ChainOfThoughtLive steps={["Satış raporu okundu"]} current="Stok okunuyor…" />)
    expect(screen.getByRole("list", { name: "Tamamlanan adımlar" })).toHaveTextContent(
      "Satış raporu okundu"
    )
    expect(screen.getByRole("status")).toHaveTextContent("Stok okunuyor…")
  })

  it("once landed: folded to one line that opens and closes the list", async () => {
    render(<ChainOfThought steps={["Satış raporu okundu", "Stok raporu okundu"]} />)
    const line = screen.getByRole("button", { name: "2 adımda hazırlandı" })
    expect(line).toHaveAttribute("aria-expanded", "false")
    expect(screen.queryByRole("list")).toBeNull()
    await userEvent.click(line)
    expect(line).toHaveAttribute("aria-expanded", "true")
    expect(screen.getAllByRole("listitem")).toHaveLength(2)
    await userEvent.click(line)
    expect(screen.queryByRole("list")).toBeNull()
  })

  it("draws nothing for a reply without steps", () => {
    const { container } = render(<ChainOfThought steps={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})

function Box({ onSubmit, waiting = false }: { onSubmit: () => void; waiting?: boolean }) {
  const [text, setText] = useState("")
  return (
    <PromptInput onSubmit={onSubmit}>
      <PromptInputTextarea
        aria-label="Soru"
        value={text}
        onSend={onSubmit}
        onChange={(event) => {
          setText(event.target.value)
        }}
      />
      <PromptInputFooter>
        <PromptInputSubmit waiting={waiting} label="Gönder" />
      </PromptInputFooter>
    </PromptInput>
  )
}

describe("the prompt input", () => {
  it("sends on Enter and on its button, breaks the line on Shift+Enter", async () => {
    const onSubmit = vi.fn()
    render(<Box onSubmit={onSubmit} />)
    const box = screen.getByRole("textbox", { name: "Soru" })
    await userEvent.type(box, "Satışlar{Shift>}{Enter}{/Shift}nasıl")
    expect(onSubmit).not.toHaveBeenCalled()
    expect(box).toHaveValue("Satışlar\nnasıl")
    await userEvent.type(box, "{Enter}")
    expect(onSubmit).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByRole("button", { name: "Gönder" }))
    expect(onSubmit).toHaveBeenCalledTimes(2)
  })

  it("turns its button's mark while a turn is on its way", () => {
    render(<Box onSubmit={vi.fn()} waiting />)
    expect(screen.getByRole("button", { name: "Gönder" }).querySelector(".animate-spin")).not.toBe(
      null
    )
  })
})

describe("messages and suggestions", () => {
  it("puts the person's words on the right and names a toolbar button by its label", async () => {
    const onClick = vi.fn()
    render(
      <>
        <Message from="user">
          <MessageBubble>Merhaba</MessageBubble>
        </Message>
        <MessageAction label="Kopyala" onClick={onClick}>
          <svg />
        </MessageAction>
      </>
    )
    expect(screen.getByText("Merhaba").parentElement).toHaveAttribute("data-from", "user")
    await userEvent.click(screen.getByRole("button", { name: "Kopyala" }))
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it("offers a suggestion as a button named by its words", async () => {
    const onClick = vi.fn()
    render(
      <Suggestions role="group" aria-label="Örnek sorular">
        <Suggestion onClick={onClick}>İade oranım nedir?</Suggestion>
      </Suggestions>
    )
    await userEvent.click(screen.getByRole("button", { name: "İade oranım nedir?" }))
    expect(onClick).toHaveBeenCalledTimes(1)
  })
})

describe("the history column", () => {
  afterEach(() => {
    window.localStorage.clear()
  })

  it("is docked and shown by default on a wide screen, and remembers being folded", () => {
    const { result, unmount } = renderHook(() => useHistoryOpen())
    expect(result.current.docked).toBe(true)
    expect(result.current.open).toBe(true)
    act(() => {
      result.current.setOpen(false)
    })
    expect(result.current.open).toBe(false)
    unmount()
    expect(renderHook(() => useHistoryOpen()).result.current.open).toBe(false)
  })

  it("is a drawer, not a column, below 1280 px", () => {
    vi.stubGlobal(
      "matchMedia",
      (query: string) =>
        ({
          matches: query === "(max-width: 1279px)",
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        }) as unknown as MediaQueryList
    )
    try {
      expect(renderHook(() => useHistoryOpen()).result.current.docked).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
