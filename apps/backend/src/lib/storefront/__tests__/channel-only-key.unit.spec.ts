import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  createApiKeysWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
} from "@medusajs/medusa/core-flows"
import { ensureChannelOnlyKey } from "../publishable-key"

jest.mock("@medusajs/medusa/core-flows", () => ({
  createApiKeysWorkflow: jest.fn(),
  linkSalesChannelsToApiKeyWorkflow: jest.fn(),
}))

const create = createApiKeysWorkflow as unknown as jest.Mock
const link = linkSalesChannelsToApiKeyWorkflow as unknown as jest.Mock

function setup(rows: unknown[]) {
  const graph = jest.fn().mockResolvedValue({ data: rows })
  const createRun = jest
    .fn()
    .mockResolvedValue({ result: [{ id: "apk_new", token: "pk_new000000001" }] })
  const linkRun = jest.fn().mockResolvedValue({})
  create.mockReturnValue({ run: createRun })
  link.mockReturnValue({ run: linkRun })
  const container = {
    resolve: (key: string) => {
      expect(key).toBe(ContainerRegistrationKeys.QUERY)
      return { graph }
    },
  }
  return { graph, createRun, linkRun, container: container as never }
}

describe("the deployed storefront's key (F16, security review M1)", () => {
  beforeEach(() => {
    create.mockReset()
    link.mockReset()
  })

  it("reuses the oldest live key on the default channel alone", async () => {
    const { graph, createRun, linkRun, container } = setup([
      { id: "apk_1", token: "pk_old000000001", sales_channels: [{ id: "sc_default" }] },
      { id: "apk_2", token: "pk_old000000002", sales_channels: [{ id: "sc_default" }] },
    ])
    expect(await ensureChannelOnlyKey(container, "Vitrin", "sc_default")).toEqual({
      id: "apk_1",
      token: "pk_old000000001",
    })
    expect(graph).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: { title: "Vitrin", type: "publishable", revoked_at: null },
        pagination: { order: { created_at: "ASC" } },
      })
    )
    expect(createRun).not.toHaveBeenCalled()
    expect(linkRun).not.toHaveBeenCalled()
  })

  it("never widens nor hands out a same-titled key on another channel: makes its own", async () => {
    const { createRun, linkRun, container } = setup([
      { id: "apk_staff", token: "pk_staff0000001", sales_channels: [{ id: "sc_wholesale" }] },
      {
        id: "apk_both",
        token: "pk_both00000001",
        sales_channels: [{ id: "sc_default" }, { id: "sc_wholesale" }],
      },
    ])
    expect(await ensureChannelOnlyKey(container, "Vitrin", "sc_default")).toEqual({
      id: "apk_new",
      token: "pk_new000000001",
    })
    expect(createRun).toHaveBeenCalledWith({
      input: { api_keys: [{ title: "Vitrin", type: "publishable", created_by: "" }] },
    })
    expect(linkRun).toHaveBeenCalledTimes(1)
    expect(linkRun).toHaveBeenCalledWith({ input: { id: "apk_new", add: ["sc_default"] } })
  })

  it("makes and links one when there is none", async () => {
    const { linkRun, container } = setup([])
    expect((await ensureChannelOnlyKey(container, "Vitrin", "sc_default")).id).toBe("apk_new")
    expect(linkRun).toHaveBeenCalledWith({ input: { id: "apk_new", add: ["sc_default"] } })
  })
})
