import { render, renderHook, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { AiAura, useAiAuraState } from "./ai-aura"
import { AiSparkle } from "./ai-sparkle"
import { AiWorking } from "./ai-working"

describe("AiAura", () => {
  it("draws its state, its fill and its lift as data the theme reads", () => {
    render(
      <>
        <AiAura data-testid="idle" />
        <AiAura data-testid="active" state="active" fill="popover" lift="card" />
        <AiAura data-testid="done" state="done" lift="none" />
      </>
    )
    expect(screen.getByTestId("idle")).toHaveAttribute("data-ai-aura", "idle")
    expect(screen.getByTestId("idle")).not.toHaveAttribute("data-ai-fill")
    expect(screen.getByTestId("active")).toHaveAttribute("data-ai-aura", "active")
    expect(screen.getByTestId("active")).toHaveAttribute("data-ai-fill", "popover")
    expect(screen.getByTestId("active")).toHaveAttribute("data-ai-lift", "card")
    expect(screen.getByTestId("done")).toHaveAttribute("data-ai-aura", "done")
    expect(screen.getByTestId("done")).toHaveAttribute("data-ai-lift", "none")
  })

  it("adds no element of its own with asChild: the child wears the ring", () => {
    render(
      <AiAura asChild state="active">
        <section aria-label="kutu" className="rounded-lg" />
      </AiAura>
    )
    const box = screen.getByRole("region", { name: "kutu" })
    expect(box).toHaveAttribute("data-ai-aura", "active")
    expect(box).toHaveClass("rounded-lg")
    // jsdom has no IntersectionObserver: on screen, nothing paused
    expect(box).not.toHaveAttribute("data-ai-paused")
  })
})

describe("useAiAuraState", () => {
  it("turns while AI works, sweeps once when it answers, rests after a failure", () => {
    const { result, rerender } = renderHook(({ busy, ok }) => useAiAuraState(busy, ok), {
      initialProps: { busy: false, ok: true },
    })
    expect(result.current).toBe("idle")
    rerender({ busy: true, ok: false })
    expect(result.current).toBe("active")
    rerender({ busy: false, ok: true })
    expect(result.current).toBe("done")
    rerender({ busy: true, ok: false })
    expect(result.current).toBe("active")
    rerender({ busy: false, ok: false })
    expect(result.current).toBe("idle")
  })
})

describe("the AI mark", () => {
  it("is decorative, breathes only while AI works, and its gradient id is its own", () => {
    const { container } = render(
      <>
        <AiSparkle />
        <AiSparkle twinkle />
      </>
    )
    const [still, working] = container.querySelectorAll("svg")
    expect(still).toHaveAttribute("aria-hidden", "true")
    expect(still).not.toHaveAttribute("data-twinkle")
    expect(working).toHaveAttribute("data-twinkle")
    const ids = [...container.querySelectorAll("linearGradient")].map((each) => each.id)
    expect(new Set(ids).size).toBe(2)
    expect(ids.every((id) => /^[\w-]+$/.test(id))).toBe(true)
    expect(still?.querySelector("path")).toHaveAttribute("fill", `url(#${ids[0] ?? ""})`)
  })

  it("says what AI is doing in words, with the mark beside them", () => {
    render(<AiWorking>Düşünüyor…</AiWorking>)
    expect(screen.getByText("Düşünüyor…")).toHaveClass("ai-shimmer-text")
  })
})
