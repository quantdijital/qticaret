import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { hideJobResultFiles } from "../upload-routes"

function call(id: string) {
  const listAsyncJobs = jest.fn().mockResolvedValue([])
  const req = {
    params: { id },
    headers: {},
    method: "GET",
    originalUrl: `/admin/uploads/${encodeURIComponent(id)}`,
    scope: { resolve: () => ({ listAsyncJobs }) },
  } as unknown as MedusaRequest
  const state = { statusCode: 200 }
  const res = {
    status: (code: number) => {
      state.statusCode = code
      return res
    },
    setHeader: jest.fn(),
    getHeader: jest.fn(),
    end: jest.fn(),
  }
  const next = jest.fn()
  return { req, res: res as unknown as MedusaResponse, state, next, listAsyncJobs }
}

describe("Medusa's generic upload routes (F16 private bucket)", () => {
  it("never serves or deletes a file of the private bucket", async () => {
    const { req, res, state, next, listAsyncJobs } = call("qt-private/fatura-01J.pdf")
    await hideJobResultFiles(req, res, next)
    expect(state.statusCode).toBe(404)
    expect(next).not.toHaveBeenCalled()
    expect(listAsyncJobs).not.toHaveBeenCalled()
  })

  it("lets a public file that is no job's result through", async () => {
    const { req, res, next } = call("kupa-01J.jpg")
    await hideJobResultFiles(req, res, next)
    expect(next).toHaveBeenCalledWith()
  })
})
