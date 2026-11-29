import type { MedusaContainer } from "@medusajs/framework/types"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import { ValidationError, isProviderError } from "../../lib/errors"
import { googleApi } from "../../lib/google/client"
import { merchantSourceOf } from "../../lib/google/merchant"
import { merchantSourceGate } from "../../lib/google/merchant-gate"
import { googleClientOf } from "../../lib/google/oauth"
import { checkAccount } from "../../lib/integrations/account-check"
import { errorSummary, logger } from "../../lib/logging"
import { STOREFRONT_LOCALES } from "../../lib/seo/locales"
import { GOOGLE_MERCHANT_MODULE } from "../../modules/google-merchant"
import type GoogleMerchantModuleService from "../../modules/google-merchant/service"
import { INTEGRATION_CREDENTIALS_MODULE } from "../../modules/integration-credentials"
import type IntegrationCredentialsModuleService from "../../modules/integration-credentials/service"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import type { MarketingSettings } from "../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../modules/platform-settings/service"
import { feedShopOf } from "../marketing/feed-catalog"
import { foreignSalesLive } from "../../lib/markets"
import { internationalMarket } from "../international/market"
import { brandOf } from "../messaging/brand"
import { syncMerchantSource } from "./merchant-source-sync"

/** Calls to Merchant API in one run at most; the rest go in the next. */
const MAX_CALLS = 1000

const credentialsOf = (container: Pick<MedusaContainer, "resolve">) =>
  container.resolve<IntegrationCredentialsModuleService>(INTEGRATION_CREDENTIALS_MODULE)

/**
 * Names the shop's Merchant Center account (F10 M13): checked first with
 * Google, the connected account must reach it; a new account gets a new
 * data source. Undone by putting the connection back as it was.
 */
const saveMerchantAccountStep = createStep(
  "google-save-merchant-account",
  async (input: { merchant_id: string; user_id: string }, { container }) => {
    const credentials = credentialsOf(container)
    const current = await credentials.read("google")
    if (!current) {
      throw new ValidationError("google.not_connected")
    }
    const same = current.settings["merchant_id"] === input.merchant_id
    const settings: Record<string, unknown> = {
      // Every market's data source was the old account's
      ...Object.fromEntries(
        Object.entries(current.settings).filter(([key]) => same || !key.startsWith("data_source"))
      ),
      merchant_id: input.merchant_id,
    }
    const draft = await credentials.draft("google", { settings })
    const check = await checkAccount("google", await credentials.openDraft(draft))
    if (check !== "valid") {
      throw new ValidationError(
        check === "unreachable"
          ? "integration_credentials.provider_unreachable"
          : `google.${check === "merchant_invalid" ? "merchant_invalid" : "secret_invalid"}`,
        { field: "merchant_id" }
      )
    }
    const previous = await credentials.store(draft, "verified", input.user_id)
    return new StepResponse({ merchant_id: input.merchant_id }, { previous })
  },
  async (undo, { container }) => {
    if (undo) {
      await credentialsOf(container).restore("google", undo.previous)
    }
  }
)

export const saveMerchantAccountWorkflow = createWorkflow(
  "google-save-merchant-account",
  (input: { merchant_id: string; user_id: string }) =>
    new WorkflowResponse(saveMerchantAccountStep(input))
)

/** What started a sync: the schedule, the panel, or the rate job closing the foreign market. */
export type MerchantSyncTrigger = "schedule" | "panel" | "exchange_rates"

export interface MerchantSyncResult {
  sent: number
  removed: number
  failed: number
  error: string | null
  ran: boolean
}

/**
 * Sends the shop's products to its Merchant Center through Merchant API
 * (F10 M13, adr/0038 §3): one data source per market (docs/24 C9), each
 * with the Google feed's own items in its language, each only when it
 * changed since it was last sent, and removes those no longer sold. The
 * Turkish source always; another only while its gate is open
 * (`merchantSourceGate`), else what it sent is removed. An item Google
 * refuses is counted and left; a refusal of the account or Google out of
 * reach stops the run. Nothing to undo: an insert replaces the same offer,
 * and an offer is recorded only after Google took it.
 */
const syncMerchantProductsStep = createStep(
  "google-sync-merchant-products",
  async (input: { trigger: MerchantSyncTrigger }, { container }) => {
    const idle: MerchantSyncResult = { sent: 0, removed: 0, failed: 0, error: null, ran: false }
    const client = googleClientOf()
    const credentials = credentialsOf(container)
    const account = await credentials.read("google")
    const refreshToken = account?.secrets["refresh_token"]
    const merchantId = account?.settings["merchant_id"]
    const brand = await brandOf(container)
    if (
      !client ||
      !account ||
      !refreshToken ||
      typeof merchantId !== "string" ||
      !brand.storefrontUrl
    ) {
      return new StepResponse(idle)
    }
    const merchant = container.resolve<GoogleMerchantModuleService>(GOOGLE_MERCHANT_MODULE)
    const api = googleApi()
    const result: MerchantSyncResult = { ...idle, ran: true }
    try {
      const token = await api.accessToken(client, refreshToken)
      const [{ shop, exclusions }, marketing, sent, market] = await Promise.all([
        feedShopOf(container, { shopName: brand.shopName, storefrontUrl: brand.storefrontUrl }),
        container
          .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
          .getSection("marketing") as Promise<unknown> as Promise<MarketingSettings>,
        merchant.sentOffers(),
        internationalMarket(container),
      ])
      let budget = MAX_CALLS
      for (const locale of STOREFRONT_LOCALES) {
        const source = merchantSourceOf(locale, market)
        const gate = merchantSourceGate(source, marketing, foreignSalesLive(market))
        const tally = await syncMerchantSource(
          {
            container,
            api,
            token,
            merchantId,
            storefrontUrl: brand.storefrontUrl,
            shop,
            exclusions,
            merchant,
            credentials,
            sent,
            budget,
          },
          source,
          gate.open
        )
        budget -= tally.calls
        result.sent += tally.sent
        result.removed += tally.removed
        result.failed += tally.failed
      }
    } catch (error) {
      result.error = isProviderError(error) ? error.providerCode : "failed"
      logger.warn({ event: "google.merchant_sync_stopped", err: errorSummary(error) })
    }
    await merchant.recordSync(result)
    logger.info({ event: "google.merchant_synced", trigger: input.trigger, ...result })
    return new StepResponse(result)
  }
)

/** The shop's products sent to its Merchant Center (F10 M13). */
export const syncMerchantProductsWorkflow = createWorkflow(
  "google-sync-merchant-products",
  (input: { trigger: MerchantSyncTrigger }) => new WorkflowResponse(syncMerchantProductsStep(input))
)

/**
 * Disconnects the shop's Google account: its access ends at Google, the
 * refresh token and what we sent are forgotten here. The products stay in
 * Merchant Center until Google lets them lapse or the shop removes them.
 * Undone by putting the account back; a revoked token stays revoked.
 */
const disconnectGoogleStep = createStep(
  "google-disconnect",
  async (_input: { user_id: string }, { container }) => {
    const credentials = credentialsOf(container)
    const refreshToken = (await credentials.read("google"))?.secrets["refresh_token"]
    if (refreshToken) {
      await googleApi()
        .revoke(refreshToken)
        .catch((error: unknown) => {
          logger.warn({ event: "google.revoke_failed", err: errorSummary(error) })
        })
    }
    const previous = await credentials.remove("google")
    await container.resolve<GoogleMerchantModuleService>(GOOGLE_MERCHANT_MODULE).forgetOffers("all")
    return new StepResponse({ disconnected: previous !== null }, { previous })
  },
  async (undo, { container }) => {
    if (undo?.previous) {
      await credentialsOf(container).restore("google", undo.previous)
    }
  }
)

export const disconnectGoogleWorkflow = createWorkflow(
  "google-disconnect",
  (input: { user_id: string }) => new WorkflowResponse(disconnectGoogleStep(input))
)
