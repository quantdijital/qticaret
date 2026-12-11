import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { PUSHED_KEYS, isPanelPath, usePushMessages } from "./use-push-messages"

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

/** The overview, the shop count, the payments and the support desk read again. */
function expectRefreshed(invalidate: unknown) {
  for (const queryKey of PUSHED_KEYS) {
    expect(invalidate).toHaveBeenCalledWith({ queryKey })
  }
}

const send = (data: unknown, origin = window.location.origin) => {
  act(() => {
    worker.dispatchEvent(new MessageEvent("message", { data, origin }))
  })
}

describe("usePushMessages (adr/0094 Ek 2026-12-11)", () => {
  beforeEach(() => {
    worker = new WorkerContainer()
    Object.defineProperty(navigator, "serviceWorker", { value: worker, configurable: true })
    navigate.mockReset()
  })

  afterEach(() => {
    Reflect.deleteProperty(navigator, "serviceWorker")
  })

  it("reads what a push is about again when the service worker says a push came", () => {
    const { invalidate } = renderWithClient()
    expect(worker.startMessages).toHaveBeenCalled()
    send({ type: "qt-push:alert" })
    expectRefreshed(invalidate)
    expect(navigate).not.toHaveBeenCalled()
  })

  it("moves to a tapped notification's page inside the panel", () => {
    const { invalidate } = renderWithClient()
    send({ type: "qt-push:open", url: "/tenants/tnt_01" })
    expectRefreshed(invalidate)
    expect(navigate).toHaveBeenCalledWith({ href: "/tenants/tnt_01" })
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

  it("stops listening when the panel leaves", () => {
    const { invalidate, view } = renderWithClient()
    view.unmount()
    send({ type: "qt-push:alert" })
    expect(invalidate).not.toHaveBeenCalled()
  })
})

describe("isPanelPath", () => {
  it("takes a panel path only", () => {
    expect(isPanelPath("/tenants?x=1")).toBe(true)
    expect(isPanelPath("/")).toBe(true)
    for (const value of ["//x.com", "/\\x.com", "https://x.com", "orders", "", null, 3]) {
      expect(isPanelPath(value)).toBe(false)
    }
  })
})
