import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { bootstrapTenant } from "../../src/scripts/bootstrap"
import { DEFAULT_SALES_CHANNEL_NAME } from "../../src/scripts/bootstrap/constants"

jest.setTimeout(120 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ getContainer }) => {
    describe("bootstrapTenant: the default sales channel", () => {
      it("names the channel Medusa made on first start, and keeps it on a rerun", async () => {
        const container = getContainer()
        const query = container.resolve(ContainerRegistrationKeys.QUERY)

        await bootstrapTenant(container)
        await bootstrapTenant(container)

        const { data: stores } = await query.graph({
          entity: "store",
          fields: ["default_sales_channel_id"],
        })
        const channelId = stores[0]?.default_sales_channel_id
        if (!channelId) {
          throw new Error("the store has no default sales channel")
        }
        const { data: channels } = await query.graph({
          entity: "sales_channel",
          fields: ["id", "name", "description"],
          filters: { id: channelId },
        })
        expect(channels[0]).toMatchObject({ name: DEFAULT_SALES_CHANNEL_NAME, description: null })
        const { data: all } = await query.graph({ entity: "sales_channel", fields: ["name"] })
        expect(JSON.stringify(all)).not.toMatch(/medusa/i)
      })
    })
  },
})
