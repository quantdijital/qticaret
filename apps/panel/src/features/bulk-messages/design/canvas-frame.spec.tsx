import { render } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { CanvasFrame } from "./canvas-frame"

describe("CanvasFrame (docs/27 M3 canvas)", () => {
  it("keeps the shop's HTML scriptless: the sandbox is exactly allow-same-origin", () => {
    const { container } = render(
      <CanvasFrame
        html='<!doctype html><html><head></head><body><img src="https://img.example/a.png"></body></html>'
        width={600}
        scale={0.5}
        height={400}
        title="E-posta"
        onLayout={vi.fn()}
      />
    )
    const frames = container.querySelectorAll("iframe")
    expect(frames).toHaveLength(1)
    for (const frame of frames) {
      expect(frame.getAttribute("sandbox")).toBe("allow-same-origin")
      // Its pictures load with no referrer: the panel URL never reaches the image host
      expect(frame.getAttribute("srcdoc")).toContain(
        '<head><meta name="referrer" content="no-referrer">'
      )
    }
  })
})
