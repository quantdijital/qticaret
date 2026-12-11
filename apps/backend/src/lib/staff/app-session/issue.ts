import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ACCESS_TOKEN_SECONDS, signAccessToken } from "./tokens"
import type { AccessClaims, JwtSettings } from "./tokens"

type Container = Pick<MedusaContainer, "resolve">

/** The shop's JWT settings, as Medusa signs its own tokens with them. */
export function jwtSettingsOf(container: Container): JwtSettings {
  const { http } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE).projectConfig
  if (!http.jwtSecret) {
    throw new Error("staff_app: jwtSecret is not configured")
  }
  return {
    secret: http.jwtSecret,
    ...(http.jwtOptions ? { options: http.jwtOptions } : {}),
  }
}

/** The answer to an opened or refreshed session: never logged, never stored (`no-store`). */
export interface AppTokens {
  access_token: string
  refresh_token: string
  token_type: "Bearer"
  expires_in: number
  session_id: string
}

export function appTokens(
  container: Container,
  claims: AccessClaims,
  refreshToken: string
): AppTokens {
  return {
    access_token: signAccessToken(claims, jwtSettingsOf(container)),
    refresh_token: refreshToken,
    token_type: "Bearer",
    expires_in: ACCESS_TOKEN_SECONDS,
    session_id: claims.sessionId,
  }
}
