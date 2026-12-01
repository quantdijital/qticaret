import { QueryClientProvider } from "@tanstack/react-query"
import { act, render, screen, waitFor } from "@testing-library/react"
import { useEffect } from "react"
import { useForm } from "react-hook-form"
import type { UseFormReturn } from "react-hook-form"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { campaign, clientWith } from "@/features/bulk-messages/bulk-messages.fixtures"
import { valuesOf } from "@/features/bulk-messages/form"
import type { EditorValues } from "@/features/bulk-messages/form"
import type { EmailDesign } from "./model"
import { LIVE_RENDER_DELAY_MS, useLiveRender } from "./use-live-render"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))

const RENDER_URL = "/admin/bulk-messages/bm_1/render"

const design = (heading: string): EmailDesign => ({
  type: "email",
  version: 1,
  blocks: [
    { kind: "heading", id: "ttl1", text: heading, level: 1, align: "left" },
    { kind: "footer", id: "footer" },
  ],
})

const held: { form: UseFormReturn<EditorValues> | null } = { form: null }

function Harness() {
  const stored = campaign({ id: "bm_1", subject: "Kış", body: design("Merhaba") })
  const own = useForm<EditorValues>({ defaultValues: valuesOf(stored) })
  useEffect(() => {
    held.form = own
  }, [own])
  const live = useLiveRender(stored.id, own)
  return <p>{live.query.data?.clipped ? "kırpılır" : "bekleniyor"}</p>
}

const renderCalls = () => fetchMock.mock.calls.filter(([url]) => url === RENDER_URL)

const heading = (text: string) => {
  act(() => {
    held.form?.setValue("body", design(text))
  })
}

describe("useLiveRender (docs/27 M3)", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockImplementation((url: string) =>
      url === RENDER_URL
        ? Promise.resolve({
            subject: "Kış",
            preheader: "",
            html: "<!doctype html><html><body><p>Merhaba</p></body></html>",
            text: "Merhaba",
            bytes: 120_000,
            clipped: true,
          })
        : Promise.reject(new Error(`unexpected ${url}`))
    )
  })

  it("renders the draft through the render route, then once per pause in typing", async () => {
    render(
      <QueryClientProvider client={clientWith()}>
        <Harness />
      </QueryClientProvider>
    )
    await waitFor(() => {
      expect(renderCalls()).toHaveLength(1)
    })
    const [, first] = renderCalls()[0] as [string, { method: string; body: { body: EmailDesign } }]
    expect(first.method).toBe("POST")
    expect(first.body.body.blocks[0]).toMatchObject({ text: "Merhaba" })
    expect(await screen.findByText("kırpılır")).toBeInTheDocument()

    heading("Y")
    heading("Ya")
    heading("Yaz")
    await new Promise((resolve) => setTimeout(resolve, LIVE_RENDER_DELAY_MS - 300))
    expect(renderCalls()).toHaveLength(1)
    await waitFor(
      () => {
        expect(renderCalls()).toHaveLength(2)
      },
      { timeout: LIVE_RENDER_DELAY_MS * 3 }
    )
    const [, second] = renderCalls()[1] as [string, { body: { body: EmailDesign } }]
    expect(second.body.body.blocks[0]).toMatchObject({ text: "Yaz" })
  })

  it("draws an unfinished block as a gap under its own id", async () => {
    render(
      <QueryClientProvider client={clientWith()}>
        <Harness />
      </QueryClientProvider>
    )
    await waitFor(() => {
      expect(renderCalls()).toHaveLength(1)
    })
    heading(" ")
    await waitFor(
      () => {
        expect(renderCalls()).toHaveLength(2)
      },
      { timeout: LIVE_RENDER_DELAY_MS * 3 }
    )
    const [, gap] = renderCalls()[1] as [string, { body: { body: EmailDesign } }]
    expect(gap.body.body.blocks[0]).toEqual({ kind: "spacer", id: "ttl1", size: "l" })
  })
})
