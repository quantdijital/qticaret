import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ALERTS_KEY } from "@/features/notifications/api"
import { usePushMessages } from "./use-push-messages"

const navigate = vi.hoisted(() => vi.fn())

vi.mock("@tanstack/react-router", () => ({ useRouter: () => ({ navigate }) }))

class WorkerContainer extends EventTarget {
  startMessages = vi.fn()
}

let worker: WorkerContainer

function renderWithClient() {
  const client = new QueryClient()
  const invalidate = vi.spyOn(client, "invalidateQueries")
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  const view = renderHook(
    () => {
      usePushMessages()
    },
    { wrapper }
  )
  return { invalidate, view }
}

const send = (data: unknown, origin = window.location.origin) => {
  act(() => {
    worker.dispatchEvent(new MessageEvent("message", { data, origin }))
  })
}

describe("usePushMessages (adr/0094 §2)", () => {
  beforeEach(() => {
    worker = new WorkerContainer()
    Object.defineProperty(navigator, "serviceWorker", { value: worker, configurable: true })
    navigate.mockReset()
  })

  afterEach(() => {
    Reflect.deleteProperty(navigator, "serviceWorker")
  })

  it("reads the bell again when the service worker says a push came", () => {
    const { invalidate } = renderWithClient()
    expect(worker.startMessages).toHaveBeenCalled()
    send({ type: "qt-push:alert" })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ALERTS_KEY })
    expect(navigate).not.toHaveBeenCalled()
  })

  it("moves to a tapped notification's page inside the panel", () => {
    const { invalidate } = renderWithClient()
    send({ type: "qt-push:open", url: "/orders/order_01" })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ALERTS_KEY })
    expect(navigate).toHaveBeenCalledWith({ href: "/orders/order_01" })
  })

  it("never follows another site's address, nor another origin's message", () => {
    const { invalidate } = renderWithClient()
    send({ type: "qt-push:open", url: "//evil.example/x" })
    send({ type: "qt-push:open", url: "https://evil.example/" })
    expect(navigate).not.toHaveBeenCalled()
    invalidate.mockClear()
    send({ type: "qt-push:alert" }, "https://evil.example")
    send({ type: "something-else" })
    expect(invalidate).not.toHaveBeenCalled()
  })

  it("refuses what a URL parser would turn into another host, and an over-long path", () => {
    const { invalidate } = renderWithClient()
    for (const url of [
      "/\\evil.example",
      "/\t/evil.example",
      "/\n/evil.example",
      "/ /evil.example",
      "/.//evil.example",
      "/%2e%2e//evil.example",
      "/%2F%2Fevil.example",
      "javascript:alert(1)",
      `/${"a".repeat(2048)}`,
      42,
    ]) {
      send({ type: "qt-push:open", url })
    }
    expect(navigate).not.toHaveBeenCalled()
    // The bell still reads again: a push came
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ALERTS_KEY })
  })

  it("keeps a panel path with its search and hash", () => {
    renderWithClient()
    send({ type: "qt-push:open", url: "/orders?payment=paid,refunded#top" })
    expect(navigate).toHaveBeenCalledWith({ href: "/orders?payment=paid,refunded#top" })
  })

  it("stops listening when the panel leaves", () => {
    const { invalidate, view } = renderWithClient()
    view.unmount()
    send({ type: "qt-push:alert" })
    expect(invalidate).not.toHaveBeenCalled()
  })
})
