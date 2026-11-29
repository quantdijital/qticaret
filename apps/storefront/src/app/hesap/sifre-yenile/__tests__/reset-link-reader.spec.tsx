// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const refresh = vi.fn()
const holdResetLink = vi.fn<(token: unknown, email: unknown) => Promise<boolean>>()

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }))
vi.mock("@/app/actions/reset-link", () => ({
  holdResetLink: (token: unknown, email: unknown) => holdResetLink(token, email),
}))

const { ResetLinkReader } = await import("../ResetLinkReader")

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const JWT = "aaa.bbb.ccc"
let host: HTMLDivElement
let root: Root

beforeEach(() => {
  refresh.mockReset()
  holdResetLink.mockReset().mockResolvedValue(true)
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => {
    root.unmount()
  })
  host.remove()
  window.history.replaceState(null, "", "/")
})

async function draw(address: string, held: boolean) {
  window.history.replaceState(null, "", address)
  await act(async () => {
    root.render(
      <ResetLinkReader held={held}>
        <p>form</p>
      </ResetLinkReader>
    )
    // The action's answer comes a microtask later
    await Promise.resolve()
  })
  const box = host.querySelector("div")
  if (!box) {
    throw new Error("not drawn")
  }
  return box
}

describe("ResetLinkReader", () => {
  it("hands the fragment's key to the page's cookie, strips it and draws again", async () => {
    const box = await draw(`/hesap/sifre-yenile#token=${JWT}&email=a%40example.com`, false)
    expect(holdResetLink).toHaveBeenCalledWith(JWT, "a@example.com")
    expect(window.location.hash).toBe("")
    expect(window.location.pathname).toBe("/hesap/sifre-yenile")
    expect(refresh).toHaveBeenCalled()
    expect(box.hidden).toBe(false)
  })

  it("strips an old link's query and keeps its key without drawing again", async () => {
    const box = await draw(`/hesap/sifre-yenile?token=${JWT}&email=a%40example.com`, true)
    expect(window.location.search).toBe("")
    expect(holdResetLink).toHaveBeenCalledWith(JWT, "a@example.com")
    expect(refresh).not.toHaveBeenCalled()
    expect(box.hidden).toBe(false)
  })

  it("shows the page as it is without a key", async () => {
    const box = await draw("/hesap/sifre-yenile", false)
    expect(holdResetLink).not.toHaveBeenCalled()
    expect(refresh).not.toHaveBeenCalled()
    expect(box.hidden).toBe(false)
  })

  it("stays hidden until the fragment is read", async () => {
    // Never answers: the page is still reading
    holdResetLink.mockReturnValue(new Promise<boolean>(() => undefined))
    const box = await draw(`/hesap/sifre-yenile#token=${JWT}`, false)
    expect(box.hidden).toBe(true)
    expect(window.location.hash).toBe("")
  })
})
