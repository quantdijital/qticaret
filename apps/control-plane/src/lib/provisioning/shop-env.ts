import type { RuntimeSecrets } from "../vault/tenant-secrets"
import type { ProvisionTarget } from "./provisioner"

/**
 * What every managed shop's environment holds whichever provisioner runs
 * it (adr/0061 §4.3, Ek C9): its runtime secrets and what makes it
 * managed by this control plane. The local and Docker stores add their
 * own database, origins and settings around it.
 */
export function managedShopEnv(
  t: ProvisionTarget,
  secrets: RuntimeSecrets["values"],
  controlPlaneUrl: string
): Record<string, string> {
  return {
    JWT_SECRET: secrets.JWT_SECRET,
    COOKIE_SECRET: secrets.COOKIE_SECRET,
    PII_ENCRYPTION_KEY: secrets.PII_ENCRYPTION_KEY,
    PII_HASH_KEY: secrets.PII_HASH_KEY,
    CREDENTIALS_ENCRYPTION_KEYS: secrets.CREDENTIALS_ENCRYPTION_KEYS,
    AUTH_MFA_ENCRYPTION_KEY: secrets.AUTH_MFA_ENCRYPTION_KEY,
    STOREFRONT_IP_SECRET: secrets.STOREFRONT_IP_SECRET,
    // adr/0061 §3.2, Ek C9: managed by this control plane
    CONTROL_PLANE_URL: controlPlaneUrl,
    CONTROL_PLANE_PUBLIC_KEYS: t.public_keys,
    TENANT_ID: t.tenant_id,
    TENANT_SIGNING_KEY: secrets.TENANT_SIGNING_KEY,
  }
}
