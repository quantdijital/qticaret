import type { MedusaContainer } from "@medusajs/framework/types"
import type { AccountDetails } from "../account-check"
import type { CredentialProviderName } from "../../../modules/integration-credentials/providers"
import { createHealthMonitor } from "./health"
import type { IntegrationHealthCheck } from "./health"
import { arasHealthCheck } from "./aras-check"
import { iyzicoHealthCheck } from "./iyzico-check"
import { paytrHealthCheck } from "./paytr-check"
import { netgsmHealthCheck } from "./netgsm-check"
import { yurticiHealthCheck } from "./yurtici-check"
import { dhlEcomHealthCheck } from "./dhlecommerce-check"
import { suratHealthCheck } from "./surat-check"
import { pttHealthCheck } from "./ptt-check"
import { trendyolHealthCheck } from "./trendyol-check"
import { n11HealthCheck } from "./n11-check"
import { registerProcessCache } from "../../cache/process-caches"
import { isSuspended } from "../suspended"
import { INTEGRATION_CREDENTIALS_MODULE } from "../../../modules/integration-credentials"
import type IntegrationCredentialsModuleService from "../../../modules/integration-credentials/service"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import {
  MARKETPLACES_N11,
  MARKETPLACES_TRENDYOL,
} from "../../../modules/platform-settings/features"
import type PlatformSettingsModuleService from "../../../modules/platform-settings/service"

export { createHealthMonitor, runHealthChecks } from "./health"
export type {
  CheckOutcome,
  CheckResult,
  HealthOptions,
  HealthReport,
  HealthStatus,
  IntegrationHealthCheck,
} from "./health"
export { arasHealthCheck } from "./aras-check"
export { iyzicoHealthCheck } from "./iyzico-check"
export { paytrHealthCheck } from "./paytr-check"
export { netgsmHealthCheck } from "./netgsm-check"
export { yurticiHealthCheck } from "./yurtici-check"
export { dhlEcomHealthCheck } from "./dhlecommerce-check"
export { suratHealthCheck } from "./surat-check"
export { pttHealthCheck } from "./ptt-check"
export { trendyolHealthCheck } from "./trendyol-check"
export { n11HealthCheck } from "./n11-check"

/** The shop's stored provider accounts (adr/0027), as the checks read them. */
export interface AccountSource {
  read: (provider: CredentialProviderName) => Promise<AccountDetails | null>
  /**
   * Whether a package flag is on (adr/0092 §7): a check behind one asks
   * nobody while it is off. Without it such checks count as off.
   */
  isFeatureEnabled?: (key: string) => Promise<boolean>
}

/** The shop's accounts and its package flags, from the container, as the checks read them. */
export function healthSourceOf(container: MedusaContainer): AccountSource {
  const accounts = container.resolve<IntegrationCredentialsModuleService>(
    INTEGRATION_CREDENTIALS_MODULE
  )
  const settings = container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
  return {
    read: (provider) => accounts.read(provider),
    isFeatureEnabled: (key) => settings.isFeatureEnabled(key),
  }
}

/**
 * The checks the endpoint runs: the shop's providers, as the Integrations
 * page shows them. New integrations add theirs here. The platform's own
 * services (Redis, the database) are operations' to watch, not the shop's.
 */
export function defaultHealthChecks(accounts: AccountSource): IntegrationHealthCheck[] {
  // A suspended carrier is no shop's integration (`lib/integrations/suspended.ts`)
  return [
    paytrHealthCheck(() => accounts.read("paytr")),
    iyzicoHealthCheck(() => accounts.read("iyzico")),
    arasHealthCheck(() => accounts.read("aras")),
    yurticiHealthCheck(() => accounts.read("yurtici")),
    dhlEcomHealthCheck(() => accounts.read("dhlecommerce")),
    suratHealthCheck(() => accounts.read("surat")),
    pttHealthCheck(() => accounts.read("ptt")),
    netgsmHealthCheck(() => accounts.read("netgsm")),
    trendyolHealthCheck(
      () => accounts.read("trendyol"),
      () => accounts.isFeatureEnabled?.(MARKETPLACES_TRENDYOL) ?? Promise.resolve(false)
    ),
    n11HealthCheck(
      () => accounts.read("n11"),
      () => accounts.isFeatureEnabled?.(MARKETPLACES_N11) ?? Promise.resolve(false)
    ),
  ].filter((check) => !isSuspended(check.id))
}

let monitor: ReturnType<typeof createHealthMonitor> | undefined
// A new monitor (and its cached results) per spec file of a bundled test run
registerProcessCache(() => {
  monitor = undefined
})

/** One monitor per process, so its cache spans requests. */
export function integrationHealth(accounts: AccountSource): ReturnType<typeof createHealthMonitor> {
  monitor ??= createHealthMonitor(defaultHealthChecks(accounts))
  return monitor
}

/** Drops the cached monitor (tests that change a provider's health between calls). */
export function forgetIntegrationHealth(): void {
  monitor = undefined
}
