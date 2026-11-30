import {
  CreateTenantCommand,
  PutTenantSuppressionAttributesCommand,
  SESv2Client,
  SendEmailCommand,
} from "@aws-sdk/client-sesv2"
import { createSesClient } from "../ses-client"

/**
 * The real client's requests, the network replaced (PR #582 security
 * review O-1, D-1): the forwarding tenant keeps no address SES would add
 * on a bounce or complaint, and a forward names its From for SES to check.
 */

const sent: unknown[] = []
let answer: (command: unknown) => unknown = () => ({})

beforeEach(() => {
  sent.length = 0
  answer = () => ({})
  // An async stand-in: what `answer` throws is the call's rejection
  const stand = async (command: unknown): Promise<unknown> => {
    await Promise.resolve()
    sent.push(command)
    return answer(command)
  }
  jest.spyOn(SESv2Client.prototype, "send").mockImplementation(stand as never)
})

afterEach(() => {
  jest.restoreAllMocks()
})

const client = () =>
  createSesClient({ region: "eu-central-1", accessKeyId: "test", secretAccessKey: "test" })

describe("the forwarding tenant's suppression (review O-1)", () => {
  it("is made with its own list and no reason SES adds an address for", async () => {
    await client().ensureTenant("qt-forwarding")
    expect(sent).toHaveLength(1)
    const made = sent[0] as CreateTenantCommand
    expect(made).toBeInstanceOf(CreateTenantCommand)
    expect(made.input.SuppressionAttributes).toEqual({
      SuppressionScope: "TENANT",
      SuppressedReasons: [],
    })
  })

  it("one made before is set so again", async () => {
    answer = (command) => {
      if (command instanceof CreateTenantCommand) {
        const error = new Error("exists")
        error.name = "AlreadyExistsException"
        throw error
      }
      return {}
    }
    await client().ensureTenant("qt-forwarding")
    const put = sent[1] as PutTenantSuppressionAttributesCommand
    expect(put).toBeInstanceOf(PutTenantSuppressionAttributesCommand)
    expect(put.input).toEqual({
      TenantName: "qt-forwarding",
      SuppressionScope: "TENANT",
      SuppressedReasons: [],
    })
  })

  it("a shop's own tenant still suppresses on bounce and complaint", async () => {
    await client().createTenant("qt-ten_01shop")
    const made = sent[0] as CreateTenantCommand
    expect(made.input.SuppressionAttributes?.SuppressedReasons).toEqual(["BOUNCE", "COMPLAINT"])
  })
})

describe("a forward's From (review D-1)", () => {
  it("is sent as FromEmailAddress next to the raw message", async () => {
    answer = () => ({ MessageId: "m-1" })
    await client().sendRaw({
      tenantName: "qt-forwarding",
      configurationSet: "forwarding",
      from: "yonlendirme@shop.example",
      to: "owner@mail.example",
      raw: Buffer.from("From: x <yonlendirme@shop.example>\r\n\r\nhi"),
      tags: { shop_id: "ten_shop", stream: "forwarding" },
    })
    const send = sent[0] as SendEmailCommand
    expect(send).toBeInstanceOf(SendEmailCommand)
    expect(send.input.FromEmailAddress).toBe("yonlendirme@shop.example")
    expect(send.input.TenantName).toBe("qt-forwarding")
  })
})
