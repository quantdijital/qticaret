import { routePathOf } from "@qticaret/server-kit"
import { isAllowedRoute } from "../route-allowlist"

const allowed = (target: string) => isAllowedRoute(routePathOf(target))

describe("isAllowedRoute", () => {
  it.each([
    "/health",
    "/auth/user/emailpass",
    "/auth/user/emailpass/register",
    "/auth/session",
    "/auth/mfa/challenges/authmfachal_01/verify",
    "/admin/cp",
    "/admin/cp/tenants/ten_01",
    "/tenant-api/v1/plan",
    "/hooks/ses",
    "/hooks/ses-inbound",
    "/hooks/resend",
    "/public/shop-entry/atolye",
    "/public/app-entry/code",
    "/public/app-entry/shops",
    "/ADMIN/CP/Tenants/",
    "/health?probe=1",
  ])("lets %s through", (target) => {
    expect(allowed(target)).toBe(true)
  })

  it.each([
    "/",
    "/app",
    "/admin",
    "/admin/products",
    "/ADMIN/Products/",
    "/admin/users",
    "/admin/api-keys",
    "/admin/cpx",
    "/admin/cp-tenants",
    "/store/products",
    "/store/carts",
    "/auth/customer/emailpass",
    "/auth/customer/emailpass/register",
    "/auth/userx/emailpass",
    "/auth/token",
    "/auth/token/refresh",
    "/auth/user/emailpass/reset-password",
    "/auth/user/emailpass/update",
    "/auth/user/emailpass/callback",
    "/auth/user/google",
    "/auth/mfa/factors",
    "/auth/mfa/factors/authmfa_01/verify",
    "/auth/mfa/recovery-codes",
    "/auth/mfa/challengesx",
    "/hooks/paytr",
    "/hooks/ses/x",
    "/hooks/sesx",
    "/hooks/ses-inbound/x",
    "/hooks/ses-inboundx",
    "/hooks/resend/x",
    "/hooks/resendx",
    "/public",
    "/public/other",
    "/public/shop-entryx/atolye",
    "/public/app-entryx/code",
    "/static/file.png",
    "/healthz",
    "/tenant-apix",
    "http://evil.example/admin/products",
  ])("refuses %s", (target) => {
    expect(allowed(target)).toBe(false)
  })
})
